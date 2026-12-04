"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { MealPlan, MealRecipe, MealSlot, RecipeReview } from "@/lib/types";
import WeekNav from "./week-nav";
import MealGrid from "./meal-grid";
import MealModal from "./meal-modal";
import RecipeLibrary from "./recipe-library";
import RecipeReviews, { RecipeSubmission } from "./recipe-reviews";
import { useServerState } from "@/lib/use-server-state";
import { useFamilyRuntime } from "@/components/family-runtime";
import { civilDate } from "@/lib/time-zone";
import { addDays, toDateParam } from "@/lib/calendar";

interface Props {
  meals: MealPlan[];
  recipes: MealRecipe[] | null;
  reviews: RecipeReview[];
  currentUserId: string;
  mealSlots: Record<MealSlot, boolean>;
  familyId: string;
  weekStartStr: string;
}

type SelectedCell = { date: string; slot: MealSlot; meal?: MealPlan };

function localDateStr(d: Date): string {
  return toDateParam(d);
}

function getWeekDays(weekStartStr: string): string[] {
  const start = civilDate(weekStartStr);
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start, i);
    return localDateStr(d);
  });
}

export default function MealBoard({ meals, recipes, reviews, currentUserId, mealSlots, familyId, weekStartStr }: Props) {
  const { timeZone } = useFamilyRuntime();
  const router = useRouter();
  const [optMeals, setOptMeals] = useServerState(meals);
  const [savedRecipes, setSavedRecipes] = useServerState(recipes);
  const [pendingReviews, setPendingReviews] = useServerState(reviews);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [view, setView] = useState<"plan" | "review">("plan");
  const [submissionOpen, setSubmissionOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [selectedCell, setSelectedCell] = useState<SelectedCell | null>(null);

  const weekDays = getWeekDays(weekStartStr);
  const todayStr = toDateParam(new Date(), timeZone);

  function navigate(offsetWeeks: number) {
    const start = addDays(civilDate(weekStartStr), offsetWeeks * 7);
    router.push(`/meals?week=${localDateStr(start)}`);
  }

  function handleCellTap(date: string, slot: MealSlot, meal?: MealPlan) {
    setSelectedCell({ date, slot, meal });
  }

  function handleSave(meal: MealPlan) {
    setOptMeals((prev) => {
      const idx = prev.findIndex((m) => m.date === meal.date && m.slot === meal.slot);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = meal;
        return next;
      }
      return [...prev, meal];
    });
    setSelectedCell(null);
  }

  function handleDelete(mealId: string) {
    setOptMeals((prev) => prev.filter((m) => m.id !== mealId));
    setSelectedCell(null);
  }

  function openSubmission() {
    setLibraryOpen(false);
    setView("review");
    setNotice("");
    setSubmissionOpen(true);
  }

  const tool = "min-h-11 rounded-xl px-4 py-2 text-sm font-semibold text-cc-ink aria-pressed:bg-cc-ink aria-pressed:text-white hover:bg-cc-beige";
  return (
    <div className="flex min-h-full flex-col pb-6">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-3 px-2">
        <h1 className="text-3xl font-bold">Meals</h1>
        {savedRecipes !== null && <div role="group" aria-label="Meals views" className="flex flex-wrap gap-1 rounded-2xl border border-cc-line bg-white p-1">
          <button aria-pressed={view === "plan"} onClick={() => setView("plan")} className={tool}>Meal plan</button>
          <button aria-pressed={view === "review"} onClick={() => setView("review")} className={tool}>
            Family review{pendingReviews.length > 0 && <span className="ml-2 rounded-full bg-sky-soft px-2 text-sky-deep"> {pendingReviews.length}</span>}
          </button>
          <button onClick={() => setLibraryOpen(true)} className={tool}>Recipe library</button>
        </div>}
      </header>
      {libraryOpen && savedRecipes !== null && (
        <RecipeLibrary
          recipes={savedRecipes}
          familyId={familyId}
          onSubmitRecipe={openSubmission}
          onSave={(recipe) => setSavedRecipes((current) =>
            [...(current ?? []).filter(({ id }) => id !== recipe.id), recipe].sort((a, b) => a.name.localeCompare(b.name))
          )}
          onClose={() => setLibraryOpen(false)}
        />
      )}
      {submissionOpen && savedRecipes !== null && <RecipeSubmission onClose={() => setSubmissionOpen(false)} onSubmitted={() => {
        setSubmissionOpen(false);
        setNotice("Recipe submitted for family review.");
        router.refresh();
      }} />}
      {view === "review" && savedRecipes !== null ? (
        <RecipeReviews reviews={pendingReviews} currentUserId={currentUserId} onSubmit={openSubmission}
          onDecision={(id) => setPendingReviews((rows) => rows.filter((row) => row.id !== id))}
          notice={notice} onNotice={setNotice} />
      ) : (
        <>
          <WeekNav
            weekStartStr={weekStartStr}
            onPrev={() => navigate(-1)}
            onNext={() => navigate(1)}
            onCurrentWeek={() => router.push("/meals")}
          />
          <MealGrid
            meals={optMeals}
            mealSlots={mealSlots}
            weekDays={weekDays}
            todayStr={todayStr}
            onCellTap={handleCellTap}
          />
        </>
      )}
      {selectedCell && (
        <MealModal
          date={selectedCell.date}
          slot={selectedCell.slot}
          meal={selectedCell.meal}
          recipes={savedRecipes}
          familyId={familyId}
          onSave={handleSave}
          onDelete={handleDelete}
          onClose={() => setSelectedCell(null)}
        />
      )}
    </div>
  );
}
