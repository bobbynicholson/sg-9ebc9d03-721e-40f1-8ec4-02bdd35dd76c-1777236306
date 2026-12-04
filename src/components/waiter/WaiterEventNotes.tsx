import { useEffect, useId, useState } from "react";
import { MessageSquareText, CheckCircle2, Loader2 } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

export function WaiterEventNotes({ savedNote, storageKey, busy, onSave }: {
  savedNote?: string | null; storageKey: string; busy: boolean;
  onSave: (draft: string) => Promise<boolean>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(savedNote || "");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState(false);
  const [restored, setRestored] = useState(false);
  const dirty = draft.trim() !== (savedNote || "").trim();
  useEffect(() => {
    if (editing) return;
    try {
      const stored = sessionStorage.getItem(storageKey);
      if (stored !== null && stored.trim() !== (savedNote || "").trim()) {
        setDraft(stored); setEditing(true); setRestored(true);
        return;
      }
    } catch { /* Browser storage may be unavailable. In-memory draft still works. */ }
    setDraft(savedNote || "");
  }, [storageKey, savedNote, editing]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const change = (text: string) => {
    setDraft(text); setEditing(true); setError(false); setRestored(false);
    try { sessionStorage.setItem(storageKey, text); } catch { /* Preserve in memory. */ }
  };
  const save = async () => {
    if (busy || !dirty) return;
    setError(false);
    if (await onSave(draft)) {
      setEditing(false); setRestored(false);
      try { sessionStorage.removeItem(storageKey); } catch { /* No storage available. */ }
    } else setError(true);
  };
  return <section aria-labelledby={`${id}-heading`} className="border-t border-slate-200 pt-4 dark:border-slate-700">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id={`${id}-heading`} className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><MessageSquareText className="h-4 w-4 text-slate-500" aria-hidden="true" />Event notes</h4>
      <span role="status" className={`inline-flex items-center gap-1 text-xs ${dirty ? "text-amber-800 dark:text-amber-300" : "text-slate-500 dark:text-slate-400"}`}>
        {busy ? "Saving…" : dirty ? restored ? "Draft restored · not saved" : "Unsaved changes" : savedNote ? <><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Saved</> : "No notes yet"}
      </span>
    </div>
    <p id={`${id}-help`} className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">Allergies, guest requests, delays or handover details. Saved notes are visible to the office team.</p>
    <label htmlFor={`${id}-input`} className="sr-only">Event notes</label>
    <Textarea id={`${id}-input`} aria-describedby={`${id}-help`} rows={4} value={draft} onChange={(event) => change(event.target.value)} disabled={busy}
      placeholder="Write what the office needs to know about this event…" className="mt-3 min-h-28 resize-y rounded-lg text-sm leading-6" />
    {error && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">Notes could not be saved. Your draft is still here; try again.</p>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-500 dark:text-slate-400">{draft.length} characters{dirty ? " · Draft kept in this browser tab" : ""}</p>
      <Button onClick={() => void save()} disabled={busy || !dirty} size="sm" className="min-h-11 bg-brand-primary px-4 text-white hover:opacity-90">{busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving notes…</> : "Save notes"}</Button>
    </div>
    {dirty && savedNote && <details className="mt-3 text-xs text-slate-600 dark:text-slate-400"><summary className="min-h-8 cursor-pointer font-medium">View last saved note</summary><p className="mt-2 whitespace-pre-wrap break-words leading-5">{savedNote}</p></details>}
  </section>;
}
