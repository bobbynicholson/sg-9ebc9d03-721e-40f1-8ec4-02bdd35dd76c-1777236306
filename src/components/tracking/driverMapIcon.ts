import L from "leaflet";

/** Shared vehicle marker for customer, operations and staff maps. */
export const driverMapIcon = L.divIcon({
  className: "driver-map-marker",
  html: `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="68" viewBox="0 0 56 68" fill="none" aria-hidden="true" style="filter:drop-shadow(0 4px 4px rgb(15 23 42 / 25%))">
    <path d="M28 64 15 49A25 25 0 1 1 41 49Z" fill="#fff" stroke="#cbd5e1" stroke-width="1.2"/>
    <circle cx="28" cy="27" r="21.5" fill="#f1f5f9"/>
    <circle cx="28" cy="27" r="21.5" stroke="var(--brand-primary,#0f766e)" stroke-opacity=".28"/>
    <ellipse cx="28" cy="43" rx="14" ry="2.5" fill="#0f172a" opacity=".14"/>
    <!-- Front-view vehicle: dark tires, contoured body and inset glazing. -->
    <rect x="15" y="34" width="6" height="10" rx="2" fill="#0f172a"/>
    <rect x="35" y="34" width="6" height="10" rx="2" fill="#0f172a"/>
    <path d="M16 26h-3v5h4m23-5h3v5h-4" fill="#334155" stroke="#fff" stroke-width=".7" stroke-linejoin="round"/>
    <path d="m16 28 2-10c.5-3 2.5-5 5.5-5h9c3 0 5 2 5.5 5l2 10 2 4v7c0 2-1 3-3 3H17c-2 0-3-1-3-3v-7Z" fill="var(--brand-primary,#0f766e)" stroke="#fff" stroke-width="1.2"/>
    <path d="M20 18c.3-1.5 1.5-2.5 3-2.5h10c1.5 0 2.7 1 3 2.5l1.5 9h-19Z" fill="#0f172a" stroke="#cbd5e1" stroke-width=".8"/>
    <path d="m22 17-2 8h7l7-8Z" fill="#94a3b8" opacity=".4"/>
    <path d="M21 17h13" stroke="#fff" stroke-opacity=".6" stroke-width=".8" stroke-linecap="round"/>
    <path d="m17 29 4 2h14l4-2M18 33h20" stroke="#fff" stroke-opacity=".35" stroke-width="1" stroke-linejoin="round"/>
    <path d="m16.5 32 6 1.5-.5 3h-5Z M39.5 32l-6 1.5.5 3h5Z" fill="#f8fafc" stroke="#cbd5e1" stroke-width=".6"/>
    <path d="M24 34h8v3h-8Z" fill="#0f172a"/>
    <path d="M25 35.5h6" stroke="#64748b" stroke-width=".6"/>
    <path d="M16 39h24" stroke="#0f172a" stroke-opacity=".5" stroke-width="2.5" stroke-linecap="round"/>
    <rect x="24" y="38" width="8" height="3" rx=".8" fill="#fff"/>
    <path d="M21 14.5h14" stroke="#fff" stroke-opacity=".65" stroke-width="1" stroke-linecap="round"/>
  </svg>`,
  iconSize: [56, 68],
  iconAnchor: [28, 64],
  popupAnchor: [0, -55],
  tooltipAnchor: [0, -52],
});
