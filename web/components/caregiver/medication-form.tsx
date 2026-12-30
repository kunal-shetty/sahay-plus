"use client";

/**
 * @file medication-form.tsx
 * @description Full-screen form to add a medicine or edit one.
 */

import { useState } from "react";
import { useSahay } from "@/lib/sahay-context";
import {
  type Medication,
  type MedicationColor,
  type MedicationShape,
  type FoodInstruction,
} from "@/lib/types";
import { Camera, Check, Plus, Trash2, X } from "lucide-react";
import { planOf } from "@/lib/doses";
import type { Draft } from "@/lib/prescription";
import { daysLeft, timesOf } from "@/lib/schedule";
import { cn } from "@/lib/utils";
import { PillIcon } from "@/components/pill-visualizer";
import { dangerButton, field, PageHeader, pageWidth, primaryButton, quietButton } from "@/components/caregiver/ui";
import { getLocalMedMeta } from "@/lib/medication-meta";

const FOOD_OPTIONS: { id: FoodInstruction; label: string }[] = [
  { id: "before_meal", label: "Before meal" },
  { id: "with_meal", label: "With meal" },
  { id: "after_meal", label: "After meal" },
  { id: "anytime", label: "Any time" },
];

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
/** What "Add a time" suggests, in this order. */
const USUAL_TIMES = ["08:00", "20:00", "14:00", "22:00"];
const MAX_TIMES = 12;

const choiceClass = (selected: boolean) =>
  cn(
    "flex flex-col items-center justify-center gap-2 rounded-lg border px-2 py-3 text-sm font-medium transition-colors",
    selected ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-secondary",
  );

interface MedicationFormProps {
  /** Left out when adding a new medicine. */
  medication?: Medication | null;
  /** What was read from a prescription, to check and complete. */
  draft?: Draft;
  /** @param saved - True when they saved, false when they went back. */
  onClose: (saved?: boolean) => void;
}

/** One half of the form: a card on a desktop, plain on a phone. */
const column = "space-y-6 lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-6";

export function MedicationForm({ medication, draft, onClose }: MedicationFormProps) {
  const {
    addMedication,
    updateMedication,
    removeMedication,
  } = useSahay();
  const isEditing = !!medication;
  const localMeta = medication ? getLocalMedMeta(medication.id, medication.name) : null;

  const [name, setName] = useState(medication?.name || draft?.name || "");
  const [dosage, setDosage] = useState(medication?.dosage || draft?.dosage || "");
  const saved = medication ? planOf(medication) : null;
  const [times, setTimes] = useState<string[]>(saved ? timesOf(saved) : draft ? (draft.times.length ? draft.times : [""]) : ["08:00"]);
  const [weekdays, setWeekdays] = useState<number[]>(
    saved?.weekdays?.length ? saved.weekdays : draft && !draft.everyDay ? [] : EVERY_DAY,
  );
  const [startDate, setStartDate] = useState(saved?.start_date || "");
  const [endDate, setEndDate] = useState(saved?.end_date || draft?.endDate || "");
  const [stock, setStock] = useState(saved?.stock != null ? String(saved.stock) : "");
  const [perDose, setPerDose] = useState(String(saved?.per_dose ?? draft?.perDose ?? 1));
  const [notes, setNotes] = useState(medication?.notes || "");
  const [simpleExplanation, setSimpleExplanation] = useState(
    medication?.simpleExplanation || localMeta?.simpleExplanation || ""
  );
  const [color, setColor] = useState<MedicationColor>(
    medication?.color || localMeta?.color || "yellow",
  );
  const [shape, setShape] = useState<MedicationShape>(
    medication?.shape || localMeta?.shape || "oval",
  );
  const [imageUrl, setImageUrl] = useState<string>(
    medication?.imageUrl || localMeta?.imageUrl || "",
  );
  const [foodInstruction, setFoodInstruction] = useState<FoodInstruction | undefined>(
    // Left empty until someone chooses: it is shown to the care receiver and the doctor.
    medication?.foodInstruction || localMeta?.foodInstruction || draft?.food,
  );
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const plan = {
    ...saved,
    times: [...new Set(times.filter(Boolean))].sort(),
    weekdays: weekdays.length === 7 ? [] : [...weekdays].sort(),
    start_date: startDate || null,
    end_date: endDate || null,
    stock: stock.trim() ? Number(stock) : null,
    per_dose: Number(perDose),
  };
  const datesWrong = !!startDate && !!endDate && endDate < startDate;
  const perDoseWrong = !(plan.per_dose > 0);
  const canSave =
    !!name.trim() &&
    !!dosage.trim() &&
    plan.times.length > 0 &&
    weekdays.length > 0 &&
    !datesWrong &&
    !perDoseWrong &&
    !(plan.stock !== null && !(plan.stock >= 0));
  const supply = canSave ? daysLeft(plan) : null;

  /**
   * Resizes and compresses uploaded photos via HTML5 canvas
   * so they fit into storage and API payloads effortlessly (~25KB).
   */
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 400;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL("image/jpeg", 0.75);
          setImageUrl(compressed);
        } else {
          setImageUrl(event.target?.result as string);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  /** Saves the medicine and closes the form. */
  const handleSubmit = () => {
    if (!canSave) return;
    const values = {
      name: name.trim(),
      dosage: dosage.trim(),
      timeOfDay: medication?.timeOfDay ?? ("morning" as const), // the server works it out from the times
      time: plan.times[0],
      plan,
      notes: notes.trim() || undefined,
      simpleExplanation: simpleExplanation.trim() || undefined,
      refillDaysLeft: supply ?? undefined,
      color,
      shape,
      imageUrl: imageUrl || undefined,
      foodInstruction,
    };
    if (medication) updateMedication(medication.id, values);
    else addMedication(values);
    onClose(true);
  };

  /**
   * Removes the current medication from the system and closes the form.
   */
  const handleDelete = () => {
    if (medication) {
      removeMedication(medication.id);
      onClose();
    }
  };

  return (
    <div className="flex min-h-full flex-col lg:h-full">
      {/* Header */}
      <div className="border-b border-border py-4">
        <div className={cn(pageWidth, "px-6 lg:px-8")}>
          <PageHeader title={isEditing ? "Edit medication" : draft ? "Check with the paper" : "Add medication"} onBack={() => onClose()} />
        </div>
      </div>

      {/* Form content */}
      <div className="flex-1 overflow-y-auto py-6 lg:py-8">
        <div className={cn(pageWidth, "grid grid-cols-1 items-start gap-6 px-6 lg:grid-cols-2 lg:px-8")}>
          {draft && (
            <div role="note" className="rounded-2xl border border-warning/40 bg-warning/10 p-4 lg:col-span-2">
              <p className="font-semibold">Read from the photo: {draft.written}</p>
              {draft.check.map((line) => (
                <p key={line} className="mt-1 font-medium">{line}</p>
              ))}
              <p className="mt-1 text-sm">
                Compare the name, dose, times and last day with the prescription. Reading by computer makes mistakes.
              </p>
            </div>
          )}
          <div className={column}>
            {/* Medication name */}
            <div>
              <label
                htmlFor="medName"
                className="mb-2 block font-medium"
              >
                Medication name
              </label>
              <input
                id="medName"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Aspirin"
                className={field}
                autoComplete="off"
              />
            </div>

            {/* Dosage */}
            <div>
              <label
                htmlFor="medDosage"
                className="mb-2 block font-medium"
              >
                Dosage
              </label>
              <input
                id="medDosage"
                type="text"
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="e.g., 1 tablet"
                className={field}
                autoComplete="off"
              />
            </div>

            {/* Times */}
            <div>
              <p className="mb-2 font-medium">When should it be taken?</p>
              <div className="space-y-2">
                {times.map((time, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="time"
                      value={time}
                      onChange={(e) => setTimes(times.map((t, at) => (at === i ? e.target.value : t)))}
                      aria-label={`Time ${i + 1}`}
                      className={cn(field, "w-40")}
                    />
                    {times.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setTimes(times.filter((_, at) => at !== i))}
                        aria-label={`Remove time ${i + 1}`}
                        className="rounded-lg p-3 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {times.length < MAX_TIMES && (
                <button
                  type="button"
                  onClick={() => setTimes([...times, USUAL_TIMES.find((t) => !times.includes(t)) || ""])}
                  className={cn(quietButton, "mt-3")}
                >
                  <Plus className="h-4 w-4" />
                  Add a time
                </button>
              )}
              <p className="mt-2 text-sm text-muted-foreground">
                {plan.times.length === 0 ? "Choose at least one time" : "The reminder rings at each time"}
              </p>
            </div>

            {/* Weekdays */}
            <div>
              <p className="mb-2 font-medium">On which days?</p>
              <div className="grid grid-cols-7 gap-1 sm:gap-2">
                {WEEKDAYS.map((label, i) => {
                  const day = i + 1;
                  const chosen = weekdays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setWeekdays(chosen ? weekdays.filter((d) => d !== day) : [...weekdays, day])}
                      aria-pressed={chosen}
                      aria-label={label}
                      className={cn(choiceClass(chosen), "px-0")}
                    >
                      {label.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
              {weekdays.length === 0 && <p className="mt-2 text-sm text-destructive">Choose at least one day</p>}
            </div>

            {/* First and last day */}
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="medStart" className="mb-2 block font-medium">
                    First day <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <input
                    id="medStart"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="medEnd" className="mb-2 block font-medium">
                    Last day <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <input
                    id="medEnd"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={field}
                  />
                </div>
              </div>
              {datesWrong && (
                <p className="mt-2 text-sm text-destructive">The last day is before the first day</p>
              )}
            </div>

            {/* Medicine Description & Instructions for Senior */}
            <div>
              <label
                htmlFor="medExplanation"
                className="mb-2 block font-medium"
              >
                Instructions for the care receiver
              </label>
              <textarea
                id="medExplanation"
                rows={2}
                value={simpleExplanation}
                onChange={(e) => setSimpleExplanation(e.target.value)}
                placeholder="e.g., Take 1 tablet with a full glass of water after breakfast"
                className={field}
              />
              <p className="text-muted-foreground text-sm mt-1.5">
                Shown in large text with the reminder
              </p>
            </div>

            {/* Caregiver Notes (optional) */}
            <div>
              <label
                htmlFor="medNotes"
                className="mb-2 block font-medium"
              >
                Notes for caregivers{" "}
                <span className="text-muted-foreground font-normal">
                  (optional)
                </span>
              </label>
              <input
                id="medNotes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Doctor advised checking blood sugar"
                className={field}
                autoComplete="off"
              />
            </div>

            {/* Meal / Food Instruction */}
            <div>
              <p className="mb-2 font-medium">
                With or without food
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2">
                {FOOD_OPTIONS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFoodInstruction(id)}
                    aria-pressed={foodInstruction === id}
                    className={choiceClass(foodInstruction === id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

          </div>

          <div className={column}>
            {/* Visual Pill Identification: Color & Shape */}
            <div className="space-y-6">
              <div>
                <p className="mb-2 font-medium">
                  Pill colour
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {(["white", "blue", "pink", "yellow", "orange", "green", "red"] as MedicationColor[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className={cn(
                        "rounded-lg border bg-card p-1.5 transition-colors",
                        color === c ? "border-primary ring-1 ring-primary" : "border-border hover:bg-secondary",
                      )}
                      aria-pressed={color === c}
                      aria-label={`Pill colour ${c}`}
                    >
                      <PillIcon color={c} shape={shape} className="w-10" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Pill Shape */}
              <div>
                <p className="mb-2 font-medium">
                  Pill shape
                </p>
                <div className="grid grid-cols-4 gap-2 lg:grid-cols-2 xl:grid-cols-4">
                  {[
                    { id: "round" as MedicationShape, label: "Round" },
                    { id: "oval" as MedicationShape, label: "Oval" },
                    { id: "capsule" as MedicationShape, label: "Capsule" },
                    { id: "rectangle" as MedicationShape, label: "Oblong" },
                  ].map((s) => {
                    const isSelected = shape === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setShape(s.id)}
                        aria-pressed={isSelected}
                        className={choiceClass(isSelected)}
                      >
                        <PillIcon color={color} shape={s.id} className="w-10" />
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pill Photo Upload */}
              <div>
                <p className="mb-2 font-medium">
                  Pill photo
                </p>
                {imageUrl ? (
                  <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageUrl}
                      alt="Pill preview"
                      className="w-16 h-16 rounded-lg object-cover border border-border"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">Photo attached</p>
                      <p className="text-xs text-muted-foreground">Shown with the reminder</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImageUrl("")}
                      className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                      aria-label="Remove photo"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                ) : (
                  <label className={cn(quietButton, "cursor-pointer focus-within:ring-2 focus-within:ring-ring")}>
                    <Camera className="h-4 w-4" />
                    Add a photo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
            </div>

            {/* Supply */}
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="medStock" className="mb-2 block font-medium">
                    Amount left <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <input
                    id="medStock"
                    type="number"
                    min={0}
                    step="any"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className={field}
                  />
                </div>
                <div>
                  <label htmlFor="medPerDose" className="mb-2 block font-medium">
                    Used per dose
                  </label>
                  <input
                    id="medPerDose"
                    type="number"
                    min={0}
                    step="any"
                    value={perDose}
                    onChange={(e) => setPerDose(e.target.value)}
                    className={field}
                  />
                </div>
              </div>
              {perDoseWrong ? (
                <p className="mt-2 text-sm text-destructive">The amount per dose must be more than 0</p>
              ) : (
                <p className={cn("mt-2 text-sm", supply !== null && supply <= 7 ? "text-warning" : "text-muted-foreground")}>
                  {supply === null
                    ? "In tablets, ml or puffs. It goes down as doses are taken, and you get a warning when it runs low."
                    : `Enough for ${supply} ${supply === 1 ? "day" : "days"}${supply <= 7 ? ". Time to order a refill." : ""}`}
                </p>
              )}
            </div>

            {/* Delete button (only when editing) */}
            {isEditing && !showDeleteConfirm && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className={cn(quietButton, "text-destructive")}
              >
                Remove this medication
              </button>
            )}

            {/* Delete confirmation */}
            {isEditing && showDeleteConfirm && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
                <p className="mb-4">
                  Remove {medication?.name}? Its reminders stop.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(false)}
                    className={quietButton}
                  >
                    Keep it
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className={dangerButton}
                  >
                    <Trash2 className="w-4 h-4" />
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer with save button */}
      <footer className="sticky bottom-0 border-t border-border bg-card py-4">
        <div className={cn(pageWidth, "flex justify-end px-6 lg:px-8")}>
          <button
            onClick={handleSubmit}
            disabled={!canSave}
            className={cn(primaryButton, "h-12 w-full px-8 text-base lg:w-auto")}
          >
            <Check className="h-5 w-5" />
            {isEditing ? "Save changes" : "Add medication"}
          </button>
        </div>
      </footer>
    </div>
  );
}
