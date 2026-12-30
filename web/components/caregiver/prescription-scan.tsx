"use client";

/**
 * @file prescription-scan.tsx
 * @description A photo of a prescription becomes drafts.  Each one opens in the
 * medicine form next to the paper, and only a person saves it.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { Camera, Check } from "lucide-react";
import { MedicationForm } from "@/components/caregiver/medication-form";
import { card, linkButton, page, PageHeader, primaryButton, quietButton } from "@/components/caregiver/ui";
import { api } from "@/lib/api";
import type { Draft } from "@/lib/prescription";
import { useSahay } from "@/lib/sahay-context";
import { cn } from "@/lib/utils";

const MAX_SIDE = 2200; // small print stays readable, and the file fits

/** A smaller JPEG, turned upright. */
async function shrink(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error();
  return blob;
}

type Line = Draft & { state: "open" | "added" | "skipped" };

export function PrescriptionScan({ onClose }: { onClose: () => void }) {
  const { data, user } = useSahay();
  const [photo, setPhoto] = useState("");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [checking, setChecking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The photo stays in this browser only as long as the page is open.
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const mark = (i: number, state: Line["state"]) =>
    setLines((all) => all && all.map((l, at) => (at === i ? { ...l, state } : l)));

  const read = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user?.care_relationship_id) return;
    setBusy(true);
    setError("");
    setLines(null);
    try {
      const small = await shrink(file).catch(() => {
        throw new Error("This photo can't be opened. Please use a JPEG or PNG photo.");
      });
      setPhoto(URL.createObjectURL(small));
      const { medicines } = await api.medications.scan(user.care_relationship_id, small);
      setLines(medicines.map((m) => ({ ...m, state: "open" })));
    } catch (e: any) {
      setError(e?.message || "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const paper = photo && (
    <a href={photo} target="_blank" rel="noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo} alt="Your photo of the prescription. Opens larger." className="max-h-[70vh] w-full rounded-lg border border-border object-contain" />
    </a>
  );

  if (checking !== null && lines) {
    return (
      <div className="lg:h-full lg:overflow-y-auto">
        <div className="mx-auto max-w-3xl p-6 pb-0">{paper}</div>
        <MedicationForm
          key={checking}
          draft={lines[checking]}
          onClose={(saved) => {
            if (saved) mark(checking, "added");
            setChecking(null);
          }}
        />
      </div>
    );
  }

  const have = (name: string) => data.medications.some((m) => m.name.trim().toLowerCase() === name.trim().toLowerCase());
  const left = lines?.filter((l) => l.state === "open").length ?? 0;

  return (
    <div className={page}>
      <PageHeader title="Scan a prescription" onBack={onClose} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <section className={cn(card, "space-y-4 p-6")}>
          <p>Take a photo of one page, flat and in good light. You check every medicine before it is saved.</p>
          <p className="text-sm text-muted-foreground">
            Sarvam AI reads the photo and may keep it for up to 45 days. Cover names and addresses if you like.{" "}
            <Link href="/privacy" className={linkButton}>Privacy</Link>
          </p>
          <label
            className={cn(photo ? quietButton : primaryButton, "cursor-pointer focus-within:ring-2 focus-within:ring-ring", busy && "pointer-events-none opacity-60")}
          >
            <Camera className="h-4 w-4" />
            {photo ? "Use another photo" : "Choose a photo"}
            <input type="file" accept="image/*" onChange={read} disabled={busy} className="sr-only" />
          </label>
          {error && <p role="alert" className="font-medium text-destructive">{error}</p>}
          {paper}
        </section>

        <section aria-live="polite" className="space-y-3">
          {busy && <p className={cn(card, "p-6 font-medium")}>Reading the prescription. This can take up to a minute.</p>}
          {lines?.length === 0 && (
            <p className={cn(card, "p-6")}>No medicines were found. Try a sharper photo, or add them by hand.</p>
          )}
          {!!lines?.length && (
            <h2 className="text-lg font-semibold">
              {left === 0 ? "All done. Count them against the paper." : `${left} to check. Nothing is saved yet for these.`}
            </h2>
          )}
          {lines?.map((line, i) => (
            <div key={i} className={cn(card, "p-5")}>
              <h3 className="font-semibold">{line.name}</h3>
              <p className="text-sm text-muted-foreground">As read: {line.written}</p>
              {line.state === "open" &&
                [...line.check, ...(have(line.name) ? ["This medicine is already on the list."] : [])].map((c) => (
                  <p key={c} className="mt-1 text-sm font-medium text-warning">{c}</p>
                ))}
              {line.state === "open" ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={() => setChecking(i)} aria-label={`Check ${line.name}`} className={primaryButton}>Check and add</button>
                  <button onClick={() => mark(i, "skipped")} aria-label={`Skip ${line.name}`} className={quietButton}>Skip</button>
                </div>
              ) : (
                <p className="mt-2 flex items-center gap-2 text-sm font-medium">
                  {line.state === "added" ? <><Check className="h-4 w-4 text-success" /> Added</> : "Skipped"}
                  {line.state === "skipped" && (
                    <button onClick={() => mark(i, "open")} className={linkButton}>Undo</button>
                  )}
                </p>
              )}
            </div>
          ))}
          {!!lines?.length && left === 0 && <button onClick={onClose} className={primaryButton}>Finish</button>}
        </section>
      </div>
    </div>
  );
}
