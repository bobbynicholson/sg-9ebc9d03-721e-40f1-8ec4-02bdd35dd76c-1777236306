export function routeDayLabel(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .format(new Date(year, month - 1, day));
}

export function RouteDayPicker({ today, selected, dates, onChange }: {
  today: string; selected: string; dates: Record<string, number>; onChange: (date: string) => void;
}) {
  const upcoming = Object.keys(dates).filter((date) => date > today).sort();
  const choices = [...new Set([...upcoming, ...(selected !== today ? [selected] : [])])].sort();
  return <section aria-label="Route date" className="mb-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:mb-6">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="font-semibold text-slate-950 dark:text-white">Choose your route day</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{dates[selected] || 0} delivery stops {selected === today ? "today" : "on this day"}{upcoming.length ? ` · Next delivery route: ${routeDayLabel(upcoming[0])}` : " · No upcoming delivery routes"}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={selected === today} onClick={() => onChange(today)} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary dark:border-slate-600 dark:text-white dark:hover:bg-slate-800">Today</button>
        <label className="sr-only" htmlFor="driver-route-date">Route day</label>
        <select id="driver-route-date" value={selected} onChange={(event) => onChange(event.target.value)} className="min-h-11 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary dark:border-slate-600 dark:bg-slate-900 dark:text-white">
          <option value={today}>Today · {routeDayLabel(today)}</option>
          {choices.map((date) => <option key={date} value={date}>{routeDayLabel(date)} · {dates[date] || 0} delivery stops</option>)}
        </select>
      </div>
    </div>
  </section>;
}
