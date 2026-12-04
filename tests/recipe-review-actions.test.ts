import { beforeEach, expect, it, vi } from "vitest";
import { submitRecipeReview, decideRecipeReview } from "@/app/actions/recipe-reviews";
import { GET } from "@/app/api/recipes/reviews/[id]/photo/route";
import { query } from "./helpers/query";

const { context, revalidate, rpc } = vi.hoisted(() => ({
  context: vi.fn(), revalidate: vi.fn(), rpc: vi.fn(),
}));
vi.mock("@/lib/family-context", () => ({ requireFamilyContext: context }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

const id = "10000000-0000-0000-0000-000000000001";
// Only JPEG framing is checked here. Clients decode and re-encode picked images.
const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x10, 0xff, 0xd9]);
const jpeg = Buffer.from(bytes).toString("base64");
const getPhoto = () => GET(new Request("http://localhost"), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  context.mockResolvedValue({ supabase: { rpc }, familyId: "family" });
  rpc.mockResolvedValue({ error: null });
});

it("submits only review details and leaves family and approval identity to the authenticated RPC", async () => {
  await submitRecipeReview(id, "  Tacos ", " A weeknight dinner. ", jpeg);
  expect(rpc).toHaveBeenCalledWith("cc_submit_recipe_review", {
    p_id: id, p_title: "Tacos", p_description: "A weeknight dinner.", p_photo_base64: jpeg,
  });
  expect(revalidate).toHaveBeenCalledWith("/meals");
});

it("rejects empty descriptions and invalid or oversized photos before a write", async () => {
  for (const [description, photo] of [[" ", jpeg], ["Dinner", "invalid"], ["Dinner", jpeg.repeat(100_000)]]) {
    expect(await submitRecipeReview(id, "Soup", description, photo)).toMatchObject({ error: expect.any(String) });
  }
  expect(rpc).not.toHaveBeenCalled();
});

it("surfaces decision conflicts without announcing success", async () => {
  rpc.mockResolvedValue({ error: { code: "P0001", message: "This recipe has already been reviewed." } });
  expect(await decideRecipeReview(id, true)).toEqual({ error: "This recipe has already been reviewed." });
  expect(rpc).toHaveBeenCalledWith("cc_decide_recipe_review", { p_id: id, p_approve: true });
  expect(revalidate).not.toHaveBeenCalled();
});

it("serves photos only from the signed-in family and prevents shared caching", async () => {
  const result = query({ photo_base64: jpeg });
  const from = vi.fn().mockReturnValue(result);
  context.mockResolvedValue({ familyId: "family", supabase: { from } });
  const response = await getPhoto();
  expect(from).toHaveBeenCalledWith("recipe_reviews");
  expect(result.eq).toHaveBeenCalledWith("family_id", "family");
  expect(result.eq).toHaveBeenCalledWith("id", id);
  expect(response.headers.get("Content-Type")).toBe("image/jpeg");
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);

  context.mockRejectedValue(new Error("Signed out"));
  expect((await getPhoto()).status).toBe(401);
});
