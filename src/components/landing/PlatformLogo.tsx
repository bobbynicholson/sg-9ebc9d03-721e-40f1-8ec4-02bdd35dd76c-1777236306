import brand from "./CateringHomeBrand.module.css";

/** The public CateringMS mark, lettering, and tagline as one aligned lockup. */
export function PlatformLogo({ large = false }: { large?: boolean }) {
  return (
    <span className={brand.platformLogo + (large ? " " + brand.platformLogoLarge : "")} role="img" aria-label="CateringMS. Always in the Loop">
      <span aria-hidden="true" data-cateringms-brand-mark className={brand.ringMark} />
      <span aria-hidden="true" className={brand.platformLogoType}>
        <span className={brand.publicHeaderWordmark} />
        <span className={brand.platformLogoTagline}>Always in the Loop</span>
      </span>
    </span>
  );
}
