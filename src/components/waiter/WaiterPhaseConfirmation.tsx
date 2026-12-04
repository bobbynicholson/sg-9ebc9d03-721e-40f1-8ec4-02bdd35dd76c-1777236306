import { useState } from "react";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export function WaiterPhaseConfirmation({ label, eventName, eventWhen, venue, closing, busy, onCancel, onConfirm }: {
  label: string; eventName: string; eventWhen: string; venue?: string | null;
  closing: boolean; busy: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const [checked, setChecked] = useState(false);
  return <AlertDialog open onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
    <AlertDialogContent onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}>
      <AlertDialogHeader>
        <AlertDialogTitle>Confirm: {label}</AlertDialogTitle>
        <AlertDialogDescription>
          Check the event before recording this step. The time is saved when you confirm.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="space-y-1 border-y border-slate-200 py-4 dark:border-slate-700">
        <p className="break-words font-semibold text-slate-950 dark:text-white">{eventName}</p>
        <p className="text-sm text-slate-600 dark:text-slate-400">{eventWhen}</p>
        {venue && <p className="break-words text-sm text-slate-600 dark:text-slate-400">{venue}</p>}
      </div>
      <p className="text-sm text-slate-700 dark:text-slate-300">{closing
        ? "This records a service finishing step and can affect your recorded work time. Confirm only when the work is finished."
        : "Confirm only if this step has actually happened for this event."}</p>
      {closing && <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-slate-900 dark:text-slate-100">
        <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} disabled={busy} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand-primary)]" />
        <span>I confirm “{label}” is correct for this event.</span>
      </label>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <Button disabled={busy || (closing && !checked)} onClick={onConfirm} className="min-h-11 bg-brand-primary text-white hover:opacity-90">{busy ? "Saving…" : `Confirm ${label.toLowerCase()}`}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
