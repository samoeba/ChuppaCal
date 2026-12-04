begin;

create table public.recipe_reviews (
  id uuid primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null check (length(btrim(description)) between 1 and 500),
  photo_base64 text not null check (octet_length(photo_base64) between 8 and 524288),
  submitted_by uuid not null,
  submitted_name text not null,
  created_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  unique (id, family_id),
  check ((status = 'pending' and reviewed_by is null and reviewed_at is null) or
         (status <> 'pending' and reviewed_by is not null and reviewed_by <> submitted_by and reviewed_at is not null))
);
create unique index recipe_reviews_pending_title on public.recipe_reviews (family_id, lower(btrim(title)))
  where status = 'pending';
create index recipe_reviews_family_status_date on public.recipe_reviews (family_id, status, created_at desc, id);

alter table public.recipe_reviews enable row level security;
revoke all on public.recipe_reviews from public, anon, authenticated;
grant select on public.recipe_reviews to authenticated;
create policy "Read family recipe reviews" on public.recipe_reviews for select to authenticated
  using (family_id = (select public.get_family_id()));
create trigger cc_family_changed after insert or update or delete on public.recipe_reviews
  for each row execute function public.cc_broadcast_family_change();

alter table public.meal_recipes
  add column review_id uuid,
  add column description text check (description is null or length(btrim(description)) between 1 and 500),
  add constraint meal_recipes_review_identity check (review_id is null or (review_id = id and description is not null)),
  add constraint meal_recipes_family_review foreign key (review_id, family_id)
    references public.recipe_reviews(id, family_id);

-- Preserve existing recipe enrichment while reserving admission and provenance for the decision RPC.
revoke insert, update on public.meal_recipes from public, anon, authenticated;
grant update (name, emoji, recipe_url, ingredients, instructions, instructions_html, instructions_html_name)
  on public.meal_recipes to authenticated;

-- Only these two transactions may write reviews on behalf of a signed-in client.
-- The family lock serializes household submissions and decisions. The database unique indexes
-- also protect approval against concurrent name changes in the existing library editor.
create function public.cc_submit_recipe_review(p_id uuid, p_title text, p_description text, p_photo_base64 text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_family uuid := public.cc_lock_family();
  v_user uuid := auth.uid();
  v_name text;
  v_title text := btrim(p_title, E' \t\r\n');
  v_description text := btrim(p_description, E' \t\r\n');
  v_photo bytea;
  v_existing public.recipe_reviews;
begin
  if p_id is null or coalesce(length(v_title),0) not between 1 and 200 or
     coalesce(length(v_description),0) not between 1 and 500 then
    raise exception 'Enter a title (1–200 characters) and description (1–500 characters).';
  end if;
  if coalesce(octet_length(p_photo_base64),0) not between 8 and 524288 or
     p_photo_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'Choose a JPEG photo up to 384 KiB.';
  end if;
  begin
    v_photo := decode(p_photo_base64, 'base64');
  exception when invalid_parameter_value then
    raise exception 'Choose a JPEG photo up to 384 KiB.';
  end;
  if p_photo_base64 <> replace(encode(v_photo, 'base64'), E'\n', '') or
     octet_length(v_photo) not between 5 and 393216 or
     substring(v_photo from 1 for 3) <> decode('ffd8ff','hex') or
     substring(v_photo from octet_length(v_photo)-1 for 2) <> decode('ffd9','hex') then
    raise exception 'Choose a JPEG photo up to 384 KiB.';
  end if;

  select * into v_existing from public.recipe_reviews where id = p_id and family_id = v_family;
  if found then
    if v_existing.submitted_by = v_user and v_existing.title = v_title and
       v_existing.description = v_description and v_existing.photo_base64 = p_photo_base64 then return; end if;
    raise exception 'This submission ID is already in use.';
  end if;
  if exists(select 1 from public.meal_recipes where family_id = v_family and lower(btrim(name)) = lower(v_title)) then
    raise exception 'A recipe with this title already exists in the family library.';
  end if;
  select name into strict v_name from public.family_members where user_id = v_user and family_id = v_family;
  insert into public.recipe_reviews(id, family_id, title, description, photo_base64, submitted_by, submitted_name)
  values (p_id, v_family, v_title, v_description, p_photo_base64, v_user, v_name)
  on conflict (family_id, lower(btrim(title))) where status = 'pending' do nothing;
  if not found then raise exception 'A recipe with this title is already waiting for review.'; end if;
end $$;

create function public.cc_decide_recipe_review(p_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_family uuid := public.cc_lock_family();
  v_user uuid := auth.uid();
  v_review record;
  v_status text := case when p_approve then 'approved' else 'declined' end;
begin
  if p_approve is null then raise exception 'Choose whether to approve or decline.'; end if;
  select title, description, status, submitted_by into v_review from public.recipe_reviews
    where id = p_id and family_id = v_family for update;
  if not found then raise exception 'This submission is unavailable in your family.'; end if;
  if v_review.submitted_by = v_user then raise exception 'Another family member must review your recipe.'; end if;
  if v_review.status = v_status then return; end if;
  if v_review.status <> 'pending' then raise exception 'This recipe has already been reviewed.'; end if;

  if p_approve then
    insert into public.meal_recipes(id, family_id, name, description, review_id)
    values (p_id, v_family, v_review.title, v_review.description, p_id)
    on conflict (family_id, lower(btrim(name))) do nothing;
    if not found then raise exception 'A recipe with this title already exists in the family library.'; end if;
  end if;
  update public.recipe_reviews set status = v_status, reviewed_by = v_user, reviewed_at = now()
    where id = p_id;
end $$;

revoke all on function public.cc_submit_recipe_review(uuid,text,text,text), public.cc_decide_recipe_review(uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.cc_submit_recipe_review(uuid,text,text,text), public.cc_decide_recipe_review(uuid,boolean)
  to authenticated;

-- Older clients can still update a recipe that was already in the bank. Both overloads share
-- this implementation; attempts to save an unreviewed name leave the original meal slot intact.
create or replace function public.cc_set_meal_and_recipe(
  p_date date, p_slot text, p_name text, p_emoji text, p_recipe_url text, p_ingredients text[]
) returns public.meal_plans language plpgsql security invoker set search_path = '' as $$
declare
  v_family uuid := public.get_family_id();
  v_meal public.meal_plans;
begin
  if v_family is null then raise exception 'Family membership could not be verified'; end if;
  update public.meal_recipes set name = p_name, emoji = p_emoji, recipe_url = p_recipe_url, ingredients = p_ingredients
    where family_id = v_family and lower(btrim(name)) = lower(btrim(p_name));
  if not found then raise exception 'Submit this new recipe for review first.'; end if;

  insert into public.meal_plans(family_id, date, slot, name, emoji, recipe_url, ingredients)
  values (v_family, p_date, p_slot, p_name, p_emoji, p_recipe_url, p_ingredients)
  on conflict (family_id, date, slot) do update
    set name = excluded.name, emoji = excluded.emoji, recipe_url = excluded.recipe_url, ingredients = excluded.ingredients
  returning * into v_meal;
  return v_meal;
end $$;

commit;
