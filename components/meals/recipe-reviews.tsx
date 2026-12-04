"use client";

import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { decideRecipeReview, submitRecipeReview } from "@/app/actions/recipe-reviews";
import type { RecipeReview } from "@/lib/types";
import { useDialog } from "@/lib/use-dialog";
import ReviewPhoto, { PHOTO_ACCEPT, prepareReviewPhoto } from "./review-photo";

const primary = "min-h-11 rounded-xl bg-cc-ink px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary = "min-h-11 rounded-xl border border-cc-line bg-white px-4 py-2 font-semibold disabled:opacity-50";
const field = "mt-1 block min-h-11 w-full rounded-xl border border-cc-line bg-white px-3 py-2";

export function RecipeSubmission({ onClose, onSubmitted }: { onClose: () => void; onSubmitted: () => void }) {
  const [photo, setPhoto] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const selection = useRef(0);
  const sending = useRef(false);
  const submissionId = useRef<string | null>(null);
  const dialog = useDialog(true, saving ? undefined : onClose);

  async function selectPhoto(file?: File) {
    const version = ++selection.current;
    setPhoto("");
    setError("");
    submissionId.current = null;
    setPreparing(!!file);
    if (!file) return;
    try {
      const result = await prepareReviewPhoto(file);
      if (version === selection.current) setPhoto(result);
    } catch (error) {
      if (version === selection.current) setError(error instanceof Error ? error.message : "Couldn’t prepare the photo.");
    } finally {
      if (version === selection.current) setPreparing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || preparing || !photo) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title") ?? "").trim();
    const description = String(fields.get("description") ?? "").trim();
    if (!title || !description || title.length > 200 || description.length > 500) {
      setError("Enter a title and a brief description within the character limits.");
      return;
    }
    sending.current = true;
    setSaving(true);
    setError("");
    try {
      submissionId.current ??= crypto.randomUUID();
      const result = await submitRecipeReview(submissionId.current, title, description, photo);
      if (result?.error) throw new Error(result.error);
      onSubmitted();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn’t submit the recipe. Try again.");
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center">
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="recipe-submission-title" tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6">
        <h2 id="recipe-submission-title" className="text-xl font-bold">Submit a recipe</h2>
        <p className="mt-1 text-sm text-cc-ink-dim">Another family member can approve it for the recipe library.</p>
        <form onSubmit={submit} className="mt-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <label className="block text-sm font-semibold">Photo
              <input type="file" accept={PHOTO_ACCEPT} required onChange={(event) => void selectPhoto(event.target.files?.[0])}
                className="mt-2 block max-w-full text-sm file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-cc-cream file:px-4" />
            </label>
            {preparing && <p role="status" className="text-sm">Preparing photo…</p>}
            {photo && <Image src={`data:image/jpeg;base64,${photo}`} alt="Selected recipe photo" unoptimized width={320} height={180}
              className="h-32 w-full rounded-xl bg-cc-cream object-contain" />}
            <label className="block text-sm font-semibold">Title
              <input name="title" required maxLength={200} onChange={() => { submissionId.current = null; }} className={field} />
            </label>
            <label className="block text-sm font-semibold">Description
              <textarea name="description" required maxLength={500} rows={3} onChange={() => { submissionId.current = null; }} className={field} />
            </label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={onClose} className={secondary}>Cancel</button>
              <button type="submit" disabled={!photo || preparing || saving} className={primary}>{saving ? "Submitting…" : "Submit for review"}</button>
            </div>
          </fieldset>
        </form>
      </div>
    </div>
  );
}

export default function RecipeReviews({ reviews, currentUserId, onSubmit, onDecision, notice, onNotice }: {
  reviews: RecipeReview[]; currentUserId: string; onSubmit: () => void;
  onDecision: (id: string) => void; notice: string; onNotice: (notice: string) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const deciding = useRef(false);
  const [error, setError] = useState("");

  async function decide(review: RecipeReview, approve: boolean) {
    if (deciding.current || review.submitted_by === currentUserId) return;
    deciding.current = true;
    setBusy(review.id);
    setError("");
    onNotice("");
    try {
      const result = await decideRecipeReview(review.id, approve);
      if (result?.error) throw new Error(result.error);
      onDecision(review.id);
      onNotice(approve ? `“${review.title}” was added to the recipe library.` : `“${review.title}” was declined.`);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn’t save the decision. Try again.");
      router.refresh();
    } finally {
      deciding.current = false;
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="recipe-review-heading" className="space-y-4 px-2 pt-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="recipe-review-heading" className="text-xl font-bold">Family review</h2>
        <button onClick={onSubmit} className={primary}>Submit a recipe</button>
      </header>
      <p role="status" className="empty:hidden text-sm font-semibold text-sky-deep">{notice}</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!reviews.length && <p className="rounded-2xl border border-cc-line bg-white p-5 text-cc-ink-dim">No recipes are waiting for review.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {reviews.map((review) => (
          <article key={review.id} aria-labelledby={`review-title-${review.id}`} aria-busy={busy === review.id}
            className="rounded-2xl border border-cc-line bg-white p-4 sm:grid sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-start sm:gap-4">
            <ReviewPhoto reviewId={review.id} title={review.title} />
            <div className="mt-3 min-w-0 sm:mt-0">
              <h3 id={`review-title-${review.id}`} className="wrap-break-word text-lg font-bold">{review.title}</h3>
              <p className="mt-1 whitespace-pre-wrap wrap-break-word">{review.description}</p>
              <p className="mt-2 text-sm text-cc-ink-dim">Submitted by {review.submitted_by === currentUserId ? "you" : review.submitted_name}.</p>
              {review.submitted_by === currentUserId
                ? <p className="mt-2 text-sm font-semibold">Waiting for another family member</p>
                : <div className="mt-3 flex flex-wrap gap-2">
                    <button disabled={!!busy} className={primary} onClick={() => void decide(review, true)}>Approve</button>
                    <button disabled={!!busy} className={secondary} onClick={() => void decide(review, false)}>Decline</button>
                  </div>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
