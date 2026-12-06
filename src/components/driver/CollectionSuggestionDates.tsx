import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type SuggestionRange = { from: string; through: string };

export function CollectionSuggestionDates({ onSearch, busy = false }: { onSearch: (range: SuggestionRange) => void; busy?: boolean }) {
  const id = useId();
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const complete = Boolean(from && through);
  const valid = complete && from <= through && Date.parse(through) - Date.parse(from) <= 90 * 86400000;
  return <fieldset className="min-w-0 space-y-2">
    <legend className="sr-only">Suggestion date range</legend>
    <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] items-end gap-3">
      <div className="grid min-w-0 gap-1.5 text-sm"><label htmlFor={id + "-from"}>Search from</label><Input id={id + "-from"} className="h-11 min-w-0" type="date" max={through || undefined} value={from} onChange={event => setFrom(event.target.value)} /></div>
      <div className="grid min-w-0 gap-1.5 text-sm"><label htmlFor={id + "-through"}>Search through</label><Input id={id + "-through"} className="h-11 min-w-0" type="date" min={from || undefined} value={through} onChange={event => setThrough(event.target.value)} /></div>
    </div>
    <Button type="button" variant="outline" className="min-h-11" disabled={!valid || busy} onClick={() => onSearch({ from, through })}>
      {busy ? "Checking scheduled stops..." : "Find stops"}
    </Button>
    {complete && !valid && <p className="text-sm text-muted-foreground">Choose an end date on or after the start date, up to 91 days total.</p>}
  </fieldset>;
}
