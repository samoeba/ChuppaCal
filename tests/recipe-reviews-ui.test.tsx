// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import MealBoard from "@/components/meals/meal-board";
import * as photos from "@/components/meals/review-photo";
import type { MealRecipe, RecipeReview } from "@/lib/types";

const { submit, decide, refresh } = vi.hoisted(() => ({ submit: vi.fn(), decide: vi.fn(), refresh: vi.fn() }));
vi.mock("@/app/actions/recipe-reviews", () => ({ submitRecipeReview: submit, decideRecipeReview: decide }));
vi.mock("@/app/actions/meals", () => ({
  setMeal: vi.fn(), planSavedRecipe: vi.fn(), deleteMeal: vi.fn(), mealToGrocery: vi.fn(), saveMealRecipe: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
const own: RecipeReview = {
  id: "c03d39cf-7ee2-4790-9145-3a532c573cad", title: "Sunday soup", description: "Soup with carrots.",
  submitted_by: "user-a", submitted_name: "Sam", status: "pending", created_at: "",
};
const other: RecipeReview = {
  ...own, id: "b4a05b82-aa34-4e78-84dd-bff9ccbdeed1", title: "Tacos", description: "A quick dinner.",
  submitted_by: "user-b", submitted_name: "Alex",
};
const base = {
  meals: [], recipes: [] as MealRecipe[], reviews: [own, other], currentUserId: "user-a", familyId: "family",
  weekStartStr: "2026-11-30", mealSlots: { breakfast: false, lunch: false, dinner: true, snack: false },
};
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

function enterReview() {
  fireEvent.click(screen.getByRole("button", { name: /^Family review/ }));
}

it("requires another family member, then makes an approved recipe available to the library and meal picker", async () => {
  let finish!: () => void;
  decide.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const page = render(<MealBoard {...base} />);
  enterReview();
  const mine = within(screen.getByRole("article", { name: own.title }));
  expect(mine.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(mine.queryByRole("button", { name: "Decline" })).toBeNull();
  expect(mine.getByText("Waiting for another family member")).toBeTruthy();

  const theirs = within(screen.getByRole("article", { name: other.title }));
  expect(theirs.getByText(other.description)).toBeTruthy();
  expect(theirs.getByRole("img").getAttribute("src")).toBe(`/api/recipes/reviews/${other.id}/photo`);
  fireEvent.click(theirs.getByRole("button", { name: "Approve" }));
  fireEvent.click(theirs.getByRole("button", { name: "Decline" }));
  expect(decide).toHaveBeenCalledExactlyOnceWith(other.id, true);
  await act(async () => finish());
  expect(screen.queryByRole("article", { name: other.title })).toBeNull();
  expect(refresh).toHaveBeenCalled();

  const approved: MealRecipe = {
    id: "recipe", name: other.title, emoji: null, recipe_url: null, ingredients: [],
    review_id: other.id, description: other.description,
  };
  page.rerender(<MealBoard {...base} recipes={[approved]} reviews={[own]} />);
  fireEvent.click(screen.getByRole("button", { name: "Recipe library" }));
  let dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("radio", { name: other.title }));
  expect(dialog.getByText(other.description)).toBeTruthy();
  expect(dialog.getByRole("img").getAttribute("src")).toBe(`/api/recipes/reviews/${other.id}/photo`);
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: "Meal plan" }));
  fireEvent.click(screen.getAllByRole("button", { name: /Plan meal/ })[0]);
  dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("radio", { name: other.title }));
  expect(dialog.getByText(other.description)).toBeTruthy();
  expect(dialog.queryByRole("radio", { name: own.title })).toBeNull();
});

it("retains a review after a failed decision and removes it after a successful decline", async () => {
  decide.mockResolvedValueOnce({ error: "Decision failed." }).mockResolvedValueOnce(undefined);
  render(<MealBoard {...base} />);
  enterReview();
  const card = within(screen.getByRole("article", { name: other.title }));
  fireEvent.click(card.getByRole("button", { name: "Decline" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Decision failed.");
  fireEvent.click(card.getByRole("button", { name: "Decline" }));
  await waitFor(() => expect(screen.queryByRole("article", { name: other.title })).toBeNull());
  expect(decide).toHaveBeenLastCalledWith(other.id, false);
  expect(screen.getByRole("status").textContent).toContain("was declined");
});

it("submits only a photo, title and description, keeping the draft and request ID for a retry", async () => {
  vi.spyOn(photos, "prepareReviewPhoto").mockResolvedValue("/9j/2Q==");
  submit.mockResolvedValueOnce({ error: "Please retry." }).mockResolvedValueOnce(undefined);
  render(<MealBoard {...base} />);
  fireEvent.click(screen.getByRole("button", { name: "Recipe library" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Submit a recipe" }));
  const form = within(screen.getByRole("dialog", { name: "Submit a recipe" }));
  expect(form.getByRole("textbox", { name: "Title" }).getAttribute("maxlength")).toBe("200");
  expect(form.getByRole("textbox", { name: "Description" }).getAttribute("maxlength")).toBe("500");
  fireEvent.change(form.getByRole("textbox", { name: "Title" }), { target: { value: " Risotto " } });
  fireEvent.change(form.getByRole("textbox", { name: "Description" }), { target: { value: " Arborio and lemon " } });
  const send = form.getByRole<HTMLButtonElement>("button", { name: "Submit for review" });
  expect(send.disabled).toBe(true);
  fireEvent.change(form.getByLabelText("Photo"), { target: { files: [new File(["photo"], "dinner.png", { type: "image/png" })] } });
  await waitFor(() => expect(send.disabled).toBe(false));
  fireEvent.submit(send.form!);
  expect((await form.findByRole("alert")).textContent).toBe("Please retry.");
  expect(submit).toHaveBeenCalledWith(expect.any(String), "Risotto", "Arborio and lemon", "/9j/2Q==");
  fireEvent.submit(send.form!);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
  expect(screen.getByRole("status").textContent).toBe("Recipe submitted for family review.");
  expect(refresh).toHaveBeenCalled();
});

it("rejects unsupported photos before decoding and reduces oversized JPEG output before submission", async () => {
  const { prepareReviewPhoto } = photos;
  await expect(prepareReviewPhoto(new File(["no"], "file.txt", { type: "text/plain" }))).rejects.toThrow(/Choose a JPEG/);
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:photo"; }
    static revokeObjectURL = revoke;
  });
  vi.stubGlobal("Image", class {
    naturalWidth = 4000;
    naturalHeight = 3000;
    onload = () => {};
    set src(_: string) { queueMicrotask(() => this.onload()); }
  });
  const draw = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({ fillRect: vi.fn(), drawImage: draw }) as unknown as CanvasRenderingContext2D);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL")
    .mockReturnValueOnce("data:image/jpeg;base64," + "A".repeat(524292))
    .mockReturnValueOnce("data:image/jpeg;base64,/9j/2Q==");
  expect(await prepareReviewPhoto(new File(["photo"], "dinner.png", { type: "image/png" }))).toBe("/9j/2Q==");
  expect(encode).toHaveBeenCalledTimes(2);
  expect(draw.mock.calls[0].slice(1)).toEqual([0, 0, 1600, 1200]);
  expect(draw.mock.calls[1].slice(1)).toEqual([0, 0, 1152, 864]);
  expect(revoke).toHaveBeenCalledWith("blob:photo");
});
