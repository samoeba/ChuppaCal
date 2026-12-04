"use server";

import { revalidatePath } from "next/cache";
import { requireFamilyContext } from "@/lib/family-context";
import { decodeReviewPhoto } from "@/lib/recipe-review-photo";
import { requireBoolean, requireId, requireText } from "@/lib/validation";

// Expected errors are returned so production clients can show actionable feedback.
function reviewError(error: { code: string; message: string }): { error: string } {
  if (error.code === "23505") return { error: "A recipe with this title is already in review or in the recipe library." };
  if (["P0001", "42501", "22023"].includes(error.code)) return { error: error.message };
  return { error: "Couldn’t save this review. Refresh and try again." };
}

export async function submitRecipeReview(id: string, title: string, description: string, photoBase64: string) {
  const { supabase } = await requireFamilyContext();
  let params;
  try {
    params = {
      p_id: requireId(id, "submission"),
      p_title: requireText(title, "Title", 200),
      p_description: requireText(description, "Description", 500),
      p_photo_base64: photoBase64,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Check the recipe details." };
  }
  if (!decodeReviewPhoto(photoBase64)) return { error: "Choose a photo that can be saved as a JPEG up to 384 KB." };
  const { error } = await supabase.rpc("cc_submit_recipe_review", params);
  if (error) return reviewError(error);
  revalidatePath("/meals");
}

export async function decideRecipeReview(id: string, approve: boolean) {
  const { supabase } = await requireFamilyContext();
  const { error } = await supabase.rpc("cc_decide_recipe_review", {
    p_id: requireId(id, "submission"), p_approve: requireBoolean(approve),
  });
  if (error) return reviewError(error);
  revalidatePath("/meals");
}
