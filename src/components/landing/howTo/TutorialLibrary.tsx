import { useEffect, useRef, useState } from "react";
import { Search, Play, X } from "lucide-react";
import { VisitorSectionHeading, visitorContainer } from "../VisitorGuide";
import {
  TUTORIAL_COUNT, TUTORIAL_DETAILS, TUTORIAL_ROLES, TUTORIAL_SECTIONS, tutorialAsset, type Tutorial,
} from "./tutorialCatalog";

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function TutorialTranscript({ id }: { id: string }) {
  const [lines, setLines] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(tutorialAsset(id, "vtt"), { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("Transcript unavailable");
        return response.text();
      })
      .then(captions => setLines(captions.split(/\r?\n\r?\n/).flatMap(block => {
        const rows = block.split(/\r?\n/);
        const timing = rows.findIndex(line => line.includes(" --> "));
        return timing < 0 ? [] : [rows.slice(timing + 1).join(" ").trim()].filter(Boolean);
      })))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id]);

  return <div className="max-h-64 overflow-y-auto rounded-xl border border-[#E6E0D6] bg-[#FAF8F4] p-4 leading-relaxed text-[#5E5850]" tabIndex={0} aria-label="Transcript text">
    {failed ? <p>Could not load the transcript. The video still includes captions.</p> :
      lines.length ? <p>{lines.join(" ")}</p> : <p role="status">Loading transcript…</p>}
  </div>;
}

export function TutorialLibrary() {
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState("all");
  const [role, setRole] = useState("all");
  const [selected, setSelected] = useState<Tutorial | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const tokens = normalize(query).split(" ").filter(Boolean);
  const sections = TUTORIAL_SECTIONS
    .filter(([id]) => topic === "all" || id === topic)
    .map(([id, title, description, entries]) => ({
      id, title, description,
      entries: (entries as readonly Tutorial[]).filter(video => {
        const roles = TUTORIAL_DETAILS[video[0]].roles;
        if (role !== "all" && roles.length && !roles.includes(role)) return false;
        const searchText = normalize([video[0], video[1], video[3], video[4], ...roles].join(" "));
        return tokens.every(token => searchText.includes(token));
      }),
    }))
    .filter(section => section.entries.length);
  const count = sections.reduce((acc, section) => acc + section.entries.length, 0);
  const isFiltered = query.length > 0 || topic !== "all" || role !== "all";

  function clearFilters() {
    setQuery("");
    setTopic("all");
    setRole("all");
    searchRef.current?.focus();
  }

  function openVideo(video: Tutorial, opener: HTMLButtonElement) {
    openerRef.current = opener;
    setPlaybackError(false);
    setShowTranscript(false);
    setSelected(video);
  }

  useEffect(() => {
    if (selected && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [selected]);

  return <section id="video-library" aria-labelledby="video-library-title" className={visitorContainer + " scroll-mt-24 pb-12 pt-10 sm:pt-12 lg:pt-16"}>
    <VisitorSectionHeading id="video-library-title" eyebrow="Watch and learn" title="Video library" description="Search by task or browse by topic and role. Every video has readable English captions." action={{ href: "#written-guides", label: "Jump to written guides" }} />
    <div className="rounded-2xl border border-[#E6E0D6] bg-white p-4 sm:p-6" role="search" aria-label="Tutorial videos">
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)]">
        <label className="block min-w-0 text-sm font-semibold text-[#01191D] sm:col-span-2 md:col-span-1">Search videos
          <span className="relative mt-2 block">
            <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5E5850]" />
            <input ref={searchRef} type="search" className="min-h-12 w-full rounded-xl border border-[#E6E0D6] bg-[#FAF8F4] py-2 pl-10 pr-3 text-base font-normal" placeholder="Try quotes, payroll or driver" value={query} onChange={event => setQuery(event.target.value)} />
          </span>
        </label>
        <label className="block min-w-0 text-sm font-semibold text-[#01191D]">Topic
          <select className="mt-2 block min-h-12 w-full rounded-xl border border-[#E6E0D6] bg-[#FAF8F4] px-3 py-2 text-base font-normal" value={topic} onChange={event => setTopic(event.target.value)}>
            <option value="all">All topics</option>
            {TUTORIAL_SECTIONS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </label>
        <label className="block min-w-0 text-sm font-semibold text-[#01191D]">Video role
          <select className="mt-2 block min-h-12 w-full rounded-xl border border-[#E6E0D6] bg-[#FAF8F4] px-3 py-2 text-base font-normal" value={role} onChange={event => setRole(event.target.value)}>
            <option value="all">All roles</option>
            {TUTORIAL_ROLES.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-3">
        <p className="text-sm font-medium text-[#5E5850]" role="status">{count} of {TUTORIAL_COUNT} videos</p>
        {isFiltered && <button type="button" onClick={clearFilters} className="min-h-11 rounded px-2 text-sm font-semibold text-[var(--brand-link)] hover:underline">Clear video filters</button>}
      </div>
    </div>

    {count === 0 && <div className="mt-6 rounded-2xl border border-[#E6E0D6] bg-white p-6">
      <h3 className="font-display text-lg font-bold text-[#01191D]">No videos match</h3>
      <p className="mt-2 text-[#5E5850]">Try a shorter search or clear the topic and role filters.</p>
    </div>}

    {sections.map(section => <section key={section.id} aria-labelledby={`video-topic-${section.id}`} className="mt-10 border-t border-[#E6E0D6] pt-7">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={`video-topic-${section.id}`} className="font-display text-2xl font-bold tracking-tight text-[#01191D]">{section.title}</h3>
        <span className="rounded-full bg-[#F3EFE8] px-2.5 py-1 text-xs font-semibold text-[#5E5850]">{section.entries.length} {section.entries.length === 1 ? "video" : "videos"}</span>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-[#5E5850]">{section.description}</p>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {section.entries.map(video => <li key={video[0]} className="min-w-0">
          <button type="button" onClick={event => openVideo(video, event.currentTarget)} aria-label={`Watch ${video[1]}, ${video[2]}`} aria-haspopup="dialog" className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-[#E6E0D6] bg-white text-left transition hover:border-[var(--brand-link)] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-link)]">
            <div className="relative aspect-video w-full overflow-hidden bg-[#01191D]">
              {/* Local, pre-rendered tutorial covers, shown without cropping. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={tutorialAsset(video[0], "jpg")} alt="" className="h-full w-full object-contain" width={1280} height={720} loading={video[0] === "00-introduction" ? "eager" : "lazy"} decoding="async" />
              <span aria-hidden="true" className="absolute bottom-2 left-2 grid size-11 place-items-center rounded-full border border-white/40 bg-[#01191D] text-white transition group-hover:bg-[var(--brand-link)]"><Play size={17} fill="currentColor" /></span>
              <span className="absolute bottom-2 right-2 rounded-md bg-[#01191D] px-2 py-1 text-xs font-bold tabular-nums text-white">{video[2]}</span>
            </div>
            <div className="flex flex-1 flex-col p-4">
              <p className="mb-1 text-xs font-semibold text-[var(--brand-link)]">{TUTORIAL_DETAILS[video[0]].roles.join(" · ") || "All roles"}</p>
              <h4 className="font-display text-lg font-bold leading-snug text-[#01191D]">{video[1]}</h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5E5850]">{video[3]}</p>
            </div>
          </button>
        </li>)}
      </ul>
    </section>)}

    <dialog ref={dialogRef} aria-labelledby="tutorial-player-title" onClose={() => {
      setSelected(null);
      openerRef.current?.focus();
    }} className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-4xl overflow-y-auto rounded-2xl border border-[#E6E0D6] bg-white p-0 text-[#01191D] shadow-xl backdrop:bg-[#01191D]/80">
      {selected && <>
        <header className="flex items-center justify-between gap-3 p-3 sm:p-4">
          <h3 id="tutorial-player-title" className="font-display text-lg font-bold sm:text-xl">{selected[1]}</h3>
          <button type="button" aria-label="Close video" onClick={() => dialogRef.current?.close()} className="grid size-11 shrink-0 place-items-center rounded-full bg-[#F3EFE8] hover:bg-[#E6E0D6]"><X size={20} aria-hidden="true" /></button>
        </header>
        <video key={selected[0]} src={tutorialAsset(selected[0], "mp4")} poster={tutorialAsset(selected[0], "jpg")} aria-label={selected[1]} controls playsInline autoPlay preload="metadata" className="block aspect-video max-h-[60dvh] w-full bg-[#01191D] object-contain fullscreen:h-full fullscreen:max-h-none fullscreen:w-full" onError={() => setPlaybackError(true)}>
          <track kind="captions" srcLang="en" label="English (optional)" src={tutorialAsset(selected[0], "vtt")} />
          Your browser does not support inline video.
        </video>
        <div className="p-3 sm:p-4">
          {playbackError && <p role="alert" className="mb-2">Could not play the video here. <a href={tutorialAsset(selected[0], "mp4")} className="font-semibold text-[var(--brand-link)] underline">Open the video directly</a>.</p>}
          <h4 className="font-display font-bold">Written steps</h4>
          <ol className="mb-2 ml-5 mt-2 list-decimal space-y-1.5 text-sm leading-relaxed text-[#5E5850]">{TUTORIAL_DETAILS[selected[0]].steps.map(step => <li key={step}>{step}</li>)}</ol>
          <button type="button" aria-expanded={showTranscript} onClick={() => setShowTranscript(value => !value)} className="min-h-11 rounded text-sm font-semibold text-[var(--brand-link)] underline underline-offset-4">{showTranscript ? "Hide transcript" : "Read transcript"}</button>
          {showTranscript && <TutorialTranscript key={selected[0]} id={selected[0]} />}
        </div>
      </>}
    </dialog>
  </section>;
}
