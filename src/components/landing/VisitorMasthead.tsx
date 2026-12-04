import type { ReactNode } from "react";
import { visitorContainer } from "./VisitorGuide";
import styles from "./CateringHomeBrand.module.css";

export function VisitorMasthead({ eyebrow, title, description, children }: { eyebrow: string; title: string; description?: string; children?: ReactNode }) {
  return <section className={styles.marketingHero + " py-10 text-white sm:py-12 lg:py-16"}>
    <div className={visitorContainer + " relative"}>
      <span className={styles.marketingHeroAccent} aria-hidden="true"><i /><i /><i /></span>
      <p className="mt-5 text-xs font-semibold uppercase tracking-[0.24em] text-[var(--brand-accent)]">{eyebrow}</p>
      <h1 className="mt-4 max-w-4xl text-balance font-display text-[34px] font-bold leading-[1.1] tracking-[-0.015em] md:text-5xl">{title}</h1>
      {description && <p className="mt-4 max-w-2xl text-base leading-relaxed text-[var(--ink-200)] sm:text-lg">{description}</p>}
      {children && <div className="mt-6">{children}</div>}
    </div>
  </section>;
}
