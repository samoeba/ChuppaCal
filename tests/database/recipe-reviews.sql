-- Isolated fixtures with two signed-in family members and one unrelated family.
insert into auth.users(id) values ('10000000-0000-0000-0000-000000000004');
insert into public.family_members(family_id,user_id,name,role)
values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','Second parent','parent');

-- A 2px JPEG used by both the SQL assertions and the concurrent decision checks.
create function public.cc_test_recipe_photo() returns text language sql immutable as $$
  select '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAqADAAQAAAABAAAAAgAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAAgACAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A/dZiQSAaTJ9aVvvH602uM6D/2Q=='::text
$$;

begin;
select public.cc_test_assert(not has_table_privilege('anon','public.recipe_reviews','SELECT'),'reviews require sign-in');
select public.cc_test_assert(not has_function_privilege('anon','public.cc_submit_recipe_review(uuid,text,text,text)','execute') and
  not has_function_privilege('anon','public.cc_decide_recipe_review(uuid,boolean)','execute'),'review functions require sign-in');
select public.cc_test_assert(exists(select 1 from pg_trigger where tgrelid='public.recipe_reviews'::regclass and tgname='cc_family_changed'),
  'the review queue broadcasts family invalidations');

set local role authenticated;
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),'Meal','Test',public.cc_test_recipe_photo())$q$, 'Please sign in');
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(), E' \n\t','Test',public.cc_test_recipe_photo())$q$, 'Enter a title');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),'Title',repeat('x',501),public.cc_test_recipe_photo())$q$, 'description');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),'Title','Test',null)$q$, 'Choose a JPEG');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),'Title','Test','not an image')$q$, 'Choose a JPEG');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),'Title','Test','iVBORw0KGgo=')$q$, 'Choose a JPEG');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),'Title','Test',repeat('a',524289))$q$, 'Choose a JPEG');
-- The JPEG ends in 2Q==. 2R== decodes to the same bytes but sets an unused padding bit.
select public.cc_test_assert(right(public.cc_test_recipe_photo(),4)='2Q==','fixture exercises a partial base64 quartet');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),'Title','Test',
  regexp_replace(public.cc_test_recipe_photo(), '2Q==$','2R=='))$q$, 'Choose a JPEG');

select public.cc_submit_recipe_review('90000000-0000-0000-0000-000000000001',' Soup ',' Comfort food ',public.cc_test_recipe_photo());
select public.cc_submit_recipe_review('90000000-0000-0000-0000-000000000001','Soup','Comfort food',public.cc_test_recipe_photo());
select public.cc_test_assert((select count(*)=1 from public.recipe_reviews),'retry creates only one submission');
select public.cc_test_assert((select title='Soup' and description='Comfort food' and submitted_by=auth.uid() and
  submitted_name='Parent A' and status='pending' and reviewed_by is null and reviewed_at is null from public.recipe_reviews),
  'server binds household, author, display name, and status');
select public.cc_test_assert(not exists(select 1 from public.meal_recipes where name='Soup'),'pending recipe stays out of bank');
select public.cc_test_reject($q$select public.cc_plan_saved_recipe('90000000-0000-0000-0000-000000000001',current_date,'dinner')$q$,'unavailable in your family');
select public.cc_test_reject($q$select public.cc_submit_recipe_review('90000000-0000-0000-0000-000000000001','Soup','Changed',public.cc_test_recipe_photo())$q$,'ID is already in use');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),' SOUP ','Another',public.cc_test_recipe_photo())$q$,'already waiting');
select public.cc_test_reject($q$select public.cc_submit_recipe_review(gen_random_uuid(),' CHILI ','Another',public.cc_test_recipe_photo())$q$,'already exists');
select public.cc_test_reject($q$select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000001',true)$q$,'Another family member');
select public.cc_test_reject($q$select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000001',false)$q$,'Another family member');

select public.cc_test_reject($q$insert into public.recipe_reviews(id) values(gen_random_uuid())$q$,'permission denied');
select public.cc_test_reject($q$update public.recipe_reviews set status='approved'$q$,'permission denied');
select public.cc_test_reject($q$delete from public.recipe_reviews$q$,'permission denied');
select public.cc_test_reject($q$insert into public.meal_recipes(family_id,name) values(public.get_family_id(),'Bypass')$q$,'permission denied');
select public.cc_test_reject($q$update public.meal_recipes set family_id=public.get_family_id()$q$,'permission denied');
select public.cc_test_reject($q$update public.meal_recipes set id=gen_random_uuid()$q$,'permission denied');
select public.cc_test_reject($q$update public.meal_recipes set review_id=null, description='Forged'$q$,'permission denied');
select public.cc_test_reject($q$select public.cc_set_meal_and_recipe('2026-11-11','dinner','Not reviewed',null,null,'{}')$q$,'Submit this new recipe');
select public.cc_test_reject($q$select public.cc_set_meal_and_recipe('2026-11-11','dinner','Not reviewed',null,null,'{}','Notes')$q$,'Submit this new recipe');
select public.cc_test_assert(not exists(select 1 from public.meal_plans where date='2026-11-11'),'rejected legacy save makes no meal or recipe');

set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
select public.cc_test_assert(not exists(select photo_base64 from public.recipe_reviews),'outside family cannot see submissions or photos');
select public.cc_test_reject($q$select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000001',true)$q$,'unavailable in your family');
select public.cc_submit_recipe_review(gen_random_uuid(),'Soup','Different household',public.cc_test_recipe_photo());

set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000004';
-- Simulate the existing editor renaming a bank item to a pending title.
update public.meal_recipes set name='Soup' where name='CHILI';
select public.cc_test_reject($q$select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000001',true)$q$,'already exists');
select public.cc_test_assert((select status='pending' from public.recipe_reviews),'failed approval remains actionable');
select public.cc_test_assert((select ingredients=array['Beans'] and review_id is null from public.meal_recipes where name='Soup'),'approval collision preserves existing recipe');
update public.meal_recipes set name='CHILI' where name='Soup';
select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000001',true);
select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000001',true);
select public.cc_test_assert((select reviewed_by=auth.uid() and reviewed_at is not null and status='approved' from public.recipe_reviews),'approval records the reviewer and time');
select public.cc_test_assert((select count(*)=1 from public.meal_recipes m join public.recipe_reviews r on m.review_id=r.id
  where r.id=m.id and m.description=r.description and m.name=r.title and r.photo_base64=public.cc_test_recipe_photo()),'approval adds exactly one bank recipe with its photo and description');
select public.cc_test_reject($q$select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000001',false)$q$,'already been reviewed');
select public.cc_plan_saved_recipe('90000000-0000-0000-0000-000000000001','2026-11-12','dinner');

set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
select public.cc_submit_recipe_review('90000000-0000-0000-0000-000000000001','Soup','Comfort food',public.cc_test_recipe_photo());
select public.cc_submit_recipe_review('90000000-0000-0000-0000-000000000002','Stew','Try it',public.cc_test_recipe_photo());
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000004';
select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000002',false);
select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000002',false);
select public.cc_test_assert(not exists(select 1 from public.meal_recipes where name='Stew'),'declined recipe stays out of bank');
select public.cc_test_reject($q$select public.cc_decide_recipe_review('90000000-0000-0000-0000-000000000002',true)$q$,'already been reviewed');
select public.cc_submit_recipe_review(gen_random_uuid(),'Stew','A new submission',public.cc_test_recipe_photo());
rollback;
