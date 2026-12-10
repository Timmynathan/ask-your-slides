"use client";

// Delete a study set, with a second tap to confirm (new version, 10 Dec 2026).
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteStudySet } from "./api";

export function DeleteStudySet({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const err = await deleteStudySet(id);
    if (err) {
      setBusy(false);
      return setError(err);
    }
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[14px] text-ink">Delete “{title}”? This can’t be undone.</p>
          <button type="button" onClick={remove} disabled={busy} className="rounded-full bg-rose-600 px-4 py-1.5 text-[13.5px] font-medium text-white hover:bg-rose-700 disabled:opacity-50">
            {busy ? "Deleting…" : "Delete"}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="rounded-full px-3 py-1.5 text-[13.5px] text-muted hover:bg-sunken hover:text-ink">
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="text-[14px] text-muted underline-offset-2 hover:text-rose-700 hover:underline">
          Delete this course
        </button>
      )}
      {error && (
        <p className="mt-2 text-[13.5px] text-rose-700 dark:text-rose-300" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
