import { useId, useRef, useState } from "react";
import Image from "next/image";
import { CalendarDays, ChefHat, CircleUserRound, ClipboardList, ConciergeBell, LayoutDashboard, Maximize2, PackageCheck, Play, ShoppingCart, Truck, X } from "lucide-react";
import layout from "./HomeLayout.module.css";
import styles from "./ProductTour.module.css";

const MEDIA = "/marketing";
const POSTER = MEDIA + "/tour-cover-branded.jpg";
const TEAM_POSTER = MEDIA + "/team-walkthrough-cover.jpg";
const TEAM_VIDEO = "/page/marketing/team-walkthrough.mp4";
const VIDEO = "/page/marketing/product-tour.mp4?v=brand";
const PREVIEWS = [
  { name: "Admin", file: "role-admin.webp", icon: LayoutDashboard, title: "Keep the job on one plan", description: "Check booking milestones, changes and outstanding tasks in the order timeline.", alt: "Admin order screen showing a sample booking timeline" },
  { name: "Manager", file: "role-manager.webp", icon: CalendarDays, title: "See what needs attention today", description: "Use the daily overview to check upcoming work and team priorities.", alt: "Management dashboard with sample orders and team priorities" },
  { name: "Kitchen", file: "role-kitchen.webp", icon: ChefHat, title: "See what needs to be prepared", description: "Open the job to check the headcount and prep requirements before service.", alt: "Kitchen portal showing a sample event and its preparation requirements" },
  { name: "Shopping", file: "role-shopping.webp", icon: ShoppingCart, title: "See what still needs buying", description: "Open the shopping list and check outstanding ingredients against stock.", alt: "Shopping portal showing a sample ingredient list" },
  { name: "Dispatch", file: "role-dispatch.webp", icon: ClipboardList, title: "Assign the next delivery", description: "See which jobs need a driver and check who is already assigned.", alt: "Dispatch workspace showing sample delivery assignments" },
  { name: "Driver", file: "role-driver.webp", icon: Truck, title: "Check delivery details before leaving", description: "See the assigned job, read the delivery brief and know what to record at handoff.", alt: "Driver portal showing the brief for a sample delivery" },
  { name: "Service", file: "role-service.webp", icon: ConciergeBell, title: "Keep event service on track", description: "Check event milestones and record the handover after service.", alt: "Waiter portal showing sample event-service milestones" },
  { name: "Cleaning", file: "role-cleaning.webp", icon: PackageCheck, title: "Check equipment back in", description: "Compare what is expected with what actually came back after the event.", alt: "Cleaning portal showing a sample equipment return checklist" },
  { name: "Client", file: "role-client.webp", icon: CircleUserRound, title: "See the latest balance", description: "Open billing to review the invoice, recorded payments and any remaining balance.", alt: "Client portal showing sample billing information and an outstanding balance" },
] as const;

function TourVideo({ team = false }: { team?: boolean }) {
  return (
    <video autoPlay={team} controls controlsList="nodownload noremoteplayback" disablePictureInPicture playsInline preload="none" poster={team ? TEAM_POSTER : POSTER} className={styles.video} aria-label={team ? "Captioned CateringMS team walkthrough" : "Captioned CateringMS product tour"}>
      <source src={team ? TEAM_VIDEO : VIDEO} type="video/mp4" />
      Your browser does not support video playback.
    </video>
  );
}

export function TourTrigger({ team = false }: { team?: boolean } = {}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  const show = () => { dialog.current?.showModal(); setOpen(true); };
  return (
    <>
      {team ? <button type="button" aria-haspopup="dialog" onClick={show} className={styles.walkthroughButton}>
        <Play size={16} aria-hidden="true" /> Watch the walkthrough
      </button> : <button type="button" aria-haspopup="dialog" aria-label="Watch the product tour" aria-describedby={title + "-duration"} onClick={show} className={styles.coverTrigger}>
        <span className={styles.coverHeadline} aria-hidden="true">
          <span><span className={styles.coverKicker}>Inside CateringMS</span><strong>From booking to closeout</strong></span>
          <span className={styles.coverSample}>Sample event</span>
        </span>
        <span className={styles.coverPicture}>
          <Image src={MEDIA + "/role-admin.webp"} alt="" width={1440} height={800} unoptimized loading="eager" fetchPriority="high" className={styles.coverScreen} />
        </span>
        <span className={styles.coverSteps} aria-hidden="true">
          <span><i />Quote</span><span><i />Prep</span><span><i />Delivery</span>
        </span>
        <span className={styles.coverBar} aria-hidden="true">
          <span className={styles.coverAction}>
            <span className={styles.coverPlay}><Play size={16} fill="currentColor" /></span>
            <span>Watch the product tour</span>
          </span>
          <span className={styles.coverMeta}><span>1:42</span><span className={styles.coverCaptions}>CC</span></span>
        </span>
        <span id={title + "-duration"} className="sr-only">1 minute 42 seconds, captioned</span>
      </button>}
      <dialog ref={dialog} onClose={() => setOpen(false)} aria-labelledby={title} className={styles.dialog}>
        <div className={styles.playerTop}>
          <h2 id={title} className="sr-only">{team ? "CateringMS team walkthrough" : "CateringMS product tour"}</h2>
          <button type="button" className={styles.close} aria-label={team ? "Close team walkthrough" : "Close product tour"} onClick={() => dialog.current?.close()}><X size={22} aria-hidden="true" /></button>
        </div>
        {open && <TourVideo team={team} />}
      </dialog>
    </>
  );
}

export function ProductTour() {
  const [selected, setSelected] = useState(0);
  const magnified = useRef<HTMLDialogElement>(null);
  const imageTitle = useId();
  const entry = PREVIEWS[selected];
  return (
    <section id="product-tour" className={"scroll-mt-24 border-y border-[var(--linen-200)] bg-[var(--linen-100)] text-[var(--ink-950)] " + layout.section}>
      <div className={layout.container}>
        <div className={styles.sectionHead}>
          <div>
            <p className={styles.eyebrow}>See it working</p>
            <h2 className={"font-display text-balance " + layout.heading}>Simple for every person on your team.</h2>
            <p className={styles.intro}>Each role gets a view of what it needs to do next.</p>
          </div>
        </div>
        <div className={styles.viewer}>
          <div className={styles.chooser}>
            <p className={styles.chooserLabel}>Browse role previews</p>
            <div className={styles.roleNav} role="group" aria-label="Product views">
              {PREVIEWS.map(({ name, icon: Icon }, i) => (
                <button key={name} type="button" aria-pressed={selected === i} onClick={() => setSelected(i)} className={styles.roleButton}>
                  <Icon size={17} strokeWidth={1.8} aria-hidden="true" /><span>{name}</span>
                </button>
              ))}
            </div>
          </div>
          <div className={styles.panel}>
            <div className={styles.viewMeta} aria-live="polite" aria-atomic="true">
              <p className={styles.roleIndex}>
                <span aria-hidden="true">{String(selected + 1).padStart(2, "0")} / {String(PREVIEWS.length).padStart(2, "0")}</span>
                {entry.name} view
              </p>
              <h3 className="font-display">{entry.title}</h3>
              <p className={styles.roleDescription}>{entry.description}</p>
            </div>
            <figure className={styles.previewFrame}>
              <figcaption className={styles.previewCaption}><span>{entry.name} preview</span><span>Sample data</span></figcaption>
              <button type="button" className={styles.zoomButton} aria-haspopup="dialog" aria-label={"Enlarge " + entry.name + " screenshot"} onClick={() => magnified.current?.showModal()}>
                <Image src={MEDIA + "/" + entry.file} alt={entry.alt} width={1440} height={800} unoptimized loading="eager" className={styles.previewImage} />
                <span className={styles.expand}><Maximize2 size={16} aria-hidden="true" /><span>Enlarge</span></span>
              </button>
            </figure>
          </div>
          <div className={styles.walkthrough}>
            <div>
              <h3 className="font-display">One event. Nine roles.</h3>
              <p>Follow a sample booking from the office to the kitchen, the venue and the client portal.</p>
            </div>
            <div className={styles.walkthroughAction}>
              <TourTrigger team />
              <span>52 seconds · Captions · Fullscreen</span>
            </div>
          </div>
        </div>
        <dialog ref={magnified} aria-labelledby={imageTitle} className={styles.imageDialog}>
          <div className={styles.dialogHeader}>
            <h3 id={imageTitle} className="font-display text-base font-semibold">{entry.name} preview · Sample data</h3>
            <button type="button" className={styles.close} aria-label="Close screenshot" onClick={() => magnified.current?.close()}><X size={22} aria-hidden="true" /></button>
          </div>
          <Image src={MEDIA + "/" + entry.file} alt={entry.alt} width={1440} height={800} unoptimized className={styles.enlargedImage} />
        </dialog>
      </div>
    </section>
  );
}
