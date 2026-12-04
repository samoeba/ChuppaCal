import { requireFamilyContext } from "@/lib/family-context";
import { decodeReviewPhoto } from "@/lib/recipe-review-photo";
import { requireId } from "@/lib/validation";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  try { requireId(id); } catch { return new Response(null, { status: 404, headers }); }
  const context = await requireFamilyContext().catch(() => null);
  if (!context) return new Response(null, { status: 401, headers });
  const { supabase, familyId } = context;
  const { data, error } = await supabase.from("recipe_reviews")
    .select("photo_base64").eq("id", id).eq("family_id", familyId).maybeSingle();
  if (error) return new Response(null, { status: 503, headers });
  const photo = decodeReviewPhoto(data?.photo_base64);
  if (!photo) return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(photo), { headers: { ...headers, "Content-Type": "image/jpeg" } });
}
