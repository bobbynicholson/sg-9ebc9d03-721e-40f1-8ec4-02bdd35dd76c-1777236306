import { CATERINGMS_INK, CATERINGMS_LINEN, DEFAULT_PALETTE, EXISTING_COMPANY_PALETTE } from "./themePalette";

/**
 * Inline script for _document <head>: paints the tenant's saved colours
 * before the first frame, so a company page never flashes the CateringMS
 * default palette while the app loads.
 *
 * On a tenant app path (/<slug>/admin|team-portal|client-portal|account|
 * subscription|order/...):
 *   - a palette cached on this device for that slug (cms.branding.<id>,
 *     written by TenantBrandingApplier) is applied to <html> at once;
 *   - with nothing cached (first visit on this device) a lightweight launch
 *     screen covers the page until TenantBrandingApplier paints the real
 *     palette, at most BRAND_PENDING_MAX_MS, instead of showing a blank page.
 * Every other path is left alone (marketing and global pages keep the
 * default theme).
 *
 * The generated inline script is plain ES5 and runs before any bundle. The CSS variables
 * it sets must match applyBrandingToDOM; brandingBootScript.test.ts runs
 * both on the same row and compares the result.
 */
export const BRAND_PENDING_ATTR = "data-brand-pending";
// Keep the neutral launch screen brief if the branding lookup is slow. The
// workspace remains visible after this; the tenant palette applies whenever
// its request completes.
export const BRAND_PENDING_MAX_MS = 1800;

const TENANT_ENTRY_POINTS = ["admin", "team-portal", "client-portal", "account", "subscription", "order"];
// Mirrors GLOBAL_ROOTS in src/lib/tenantRoute.ts.
const GLOBAL_ROOTS = [
  "admin", "auth", "api", "_next", "super-admin", "blog", "uk", "us", "eu", "page", "pay", "c",
  "contact", "pricing", "features", "terms", "privacy", "security", "support", "demo", "company-signup",
];

export const BRANDING_BOOT_SCRIPT = `(function(){try{
var entry=${JSON.stringify(TENANT_ENTRY_POINTS)},globalRoots=${JSON.stringify(GLOBAL_ROOTS)};
var companyDefaults=${JSON.stringify(EXISTING_COMPANY_PALETTE)};
var parts=location.pathname.split("/").filter(Boolean);
var first=parts[0],second=parts[1];
var companyScoped=parts.length>=2&&globalRoots.indexOf(first)<0&&(entry.indexOf(second)>=0||second==="login"||second==="q"||(second==="client"&&parts[2]==="login")||(second==="c"&&parts[2]==="order")||(second==="pay"&&parts[2]==="i"));
var companyUnscoped=(["admin","team-portal","client-portal","client","account","subscription","order","c","q","pay"].indexOf(first)>=0&&!(first==="admin"&&second==="platform"))||(first==="terms"&&!!second);
if(!companyScoped&&!companyUnscoped)return;
document.documentElement.setAttribute("data-company-theme","");
if(!companyScoped||second==="login"||(second==="client"&&parts[2]==="login"))return;
var slug=parts[0],row=null,i,k,r;
for(i=0;i<localStorage.length;i++){k=localStorage.key(i);if(!k||k.indexOf("cms.branding.")!==0)continue;
try{r=JSON.parse(localStorage.getItem(k));if(r&&r.slug===slug){row=r;break;}}catch(e){}}
var root=document.documentElement;
if(!row){root.setAttribute("${BRAND_PENDING_ATTR}","");setTimeout(function(){root.removeAttribute("${BRAND_PENDING_ATTR}");},${BRAND_PENDING_MAX_MS});return;}
function rgb(h){if(!h)return null;h=String(h).trim().replace(/^#/,"");if(h.length===3)h=h.split("").map(function(c){return c+c;}).join("");
if(!/^[0-9a-fA-F]{6}$/.test(h))return null;return[parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)];}
function trip(h){return rgb(h).join(" ");}
function normalize(h){if(typeof h!=="string")return null;h=h.trim().replace(/^#/,"").toLowerCase();if(/^[0-9a-f]{3}$/.test(h))h=h.split("").map(function(c){return c+c;}).join("");return /^[0-9a-f]{6}$/.test(h)?"#"+h:null;}
function hsl(h){var x=rgb(h);if(!x)return null;var r=x[0]/255,g=x[1]/255,b=x[2]/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),H=0,S=0,L=(mx+mn)/2,d=mx-mn;
if(d!==0){S=d/(1-Math.abs(2*L-1));if(mx===r)H=((g-b)/d)%6;else if(mx===g)H=(b-r)/d+2;else H=(r-g)/d+4;H*=60;if(H<0)H+=360;}
return Math.round(H)+" "+Math.round(S*100)+"% "+Math.round(L*100)+"%";}
function fg(h){var x=rgb(h);if(!x)return"0 0% 100%";var c=x.map(function(v){v=v/255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});
var Y=0.2126*c[0]+0.7152*c[1]+0.0722*c[2];return Y>0.55?"222.2 47.4% 11.2%":"0 0% 100%";}
var p=normalize(row.primaryColor),s=normalize(row.secondaryColor),a=normalize(row.accentColor),st=root.style;
if(p||s||a)root.setAttribute("data-brand-custom","");else root.removeAttribute("data-brand-custom");
if(p)root.setAttribute("data-brand-primary-custom","");else root.removeAttribute("data-brand-primary-custom");
st.setProperty("--brand-highlight",p||companyDefaults.primary);
p=p||companyDefaults.primary;s=s||companyDefaults.secondary;a=a||companyDefaults.accent;
st.setProperty("--brand-primary",p);st.setProperty("--brand-secondary",s);st.setProperty("--brand-accent",a);
st.setProperty("--brand-primary-rgb",trip(p));st.setProperty("--brand-secondary-rgb",trip(s));st.setProperty("--brand-accent-rgb",trip(a));
st.setProperty("--primary",hsl(p));st.setProperty("--primary-foreground",fg(p));st.setProperty("--ring",hsl(p));
st.setProperty("--sidebar-primary",hsl(p));st.setProperty("--sidebar-primary-foreground",fg(p));st.setProperty("--sidebar-ring",hsl(a));
}catch(e){}})();`;

/** Show an immediate launch surface instead of hiding the entire document. */
export const BRANDING_BOOT_STYLE = `
#cms-pwa-launch-screen{display:none}
html.cms-pwa-starting #cms-pwa-launch-screen,
html[${BRAND_PENDING_ATTR}] #cms-pwa-launch-screen{display:grid}
#cms-pwa-launch-screen{position:fixed;inset:0;z-index:2147483647;place-items:center;background:${CATERINGMS_LINEN};color:${CATERINGMS_INK};padding:24px}
#cms-pwa-launch-screen .cms-pwa-launch-content{display:flex;flex-direction:column;align-items:center;text-align:center}
#cms-pwa-launch-screen .cms-pwa-launch-mark{position:relative;display:grid;place-items:center;width:76px;height:76px;border:1px solid #E6E0D6;border-radius:16px;background:#fff}
#cms-pwa-launch-screen #cms-pwa-launch-platform-mark{display:block;width:46px;height:40px;margin:0;background:url("/cateringms-full-logo.png") 8.2% 52% / 413% 272% no-repeat}
#cms-pwa-launch-screen img{width:76px;height:76px;object-fit:contain;border:1px solid #e2e8f0;border-radius:10px;background:#fff;padding:8px}
#cms-pwa-launch-screen #cms-pwa-launch-monogram{display:none;width:76px;height:76px;margin:0;align-items:center;justify-content:center;border:1px solid #e2e8f0;border-radius:10px;background:#fff;color:var(--brand-primary,${DEFAULT_PALETTE.primary});font:600 22px/1 ui-sans-serif,system-ui,sans-serif}
#cms-pwa-launch-screen p{margin:18px 0 0;font:600 17px/1.3 ui-sans-serif,system-ui,sans-serif;letter-spacing:-.02em}
#cms-pwa-launch-screen span{margin-top:6px;color:#64748b;font:400 14px/1.4 ui-sans-serif,system-ui,sans-serif}
#cms-pwa-launch-screen i{width:22px;height:22px;margin-top:24px;border:2px solid #e2e8f0;border-top-color:var(--brand-primary,var(--primary));border-radius:50%;animation:cms-pwa-spin .75s linear infinite}
@keyframes cms-pwa-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){#cms-pwa-launch-screen i{animation:none;border-color:var(--brand-primary,var(--primary))}}
`;

/** Called once the real palette is on the page (or defaults are intended). */
export function clearBrandPending(): void {
  if (typeof document === "undefined") return;
  document.documentElement.removeAttribute(BRAND_PENDING_ATTR);
}
