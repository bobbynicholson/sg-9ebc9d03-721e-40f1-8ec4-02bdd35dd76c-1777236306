/**
 * ODOC: unified order document page. Phase 1 surface, parallel
 * with the existing per-role detail pages.
 *
 * URL shape:
 *   /order/<orderId>             - interactive (logged-in staff)
 *   /order/<orderId>?print=1     - print-friendly all-sections view
 *   /order/<orderId>?role=kitchen - force a section to be the highlighted one
 *
 * Auth: ProtectedRoute keeps unauthenticated visitors out. Client
 * magic-link path stays on /c/order/[id] (unchanged this phase).
 */
import Head from "next/head";
import { useRouter } from "next/router";
import { OrderDocument } from "@/components/order/OrderDocument";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { NoIndexMeta } from "@/components/NoIndexMeta";
import { DynamicNav } from "@/components/DynamicNav";
import { useAuth } from "@/contexts/AuthContext";
import { PageWorkbench } from "@/components/portal/ui";

type ForcedSection = "kitchen" | "driver" | "waiter" | "shopping" | "cleaning" | "admin" | "client";

/**
 * ODOC G.1: normalise the ?role= query param to a force-section.
 *
 * We accept the canonical section keys (kitchen, driver, etc) AND
 * the broader role identifiers staff/admin links carry. Admin-tier
 * roles (owner, region_admin, sales_admin, company_admin) all map
 * to the admin section so finance auto-expands for them.
 *
 * kitchen_staff -> kitchen, shopping_staff -> shopping,
 * cleaning_staff -> cleaning are the long-form role IDs used in
 * notification producers and UI links.
 */
const ROLE_TO_SECTION: Record<string, ForcedSection> = {
  kitchen: "kitchen",
  kitchen_manager: "kitchen",
  kitchen_staff: "kitchen",
  driver: "driver",
  waiter: "waiter",
  shopping: "shopping",
  shopping_staff: "shopping",
  cleaning: "cleaning",
  cleaning_manager: "cleaning",
  cleaning_staff: "cleaning",
  admin: "admin",
  owner: "admin",
  region_admin: "admin",
  sales_admin: "admin",
  company_admin: "admin",
  super_admin: "admin",
  client: "client",
};

function resolveForcedSection(v: string | undefined): ForcedSection | null {
  if (!v) return null;
  return ROLE_TO_SECTION[v] || null;
}

function OrderDocumentInner({ id, print, forceSection }: {
  id: string;
  print: boolean;
  forceSection: ForcedSection | null;
}) {
  // ODOC H.6: internal staff lose their left-rail nav when they
  // open an order doc, breaking the "open order, jump to dispatch"
  // muscle memory every other admin page supports. We mount the
  // role-aware DynamicNav alongside the doc and pad the content
  // by the same lg:pl-72 xl:pl-80 every /admin/* page uses. Print
  // mode skips the nav so paper output stays clean.
  const { user, activeRole } = useAuth();
  const role = activeRole || user?.active_role || user?.role || "";

  return (
    <>
      {!print && role && <DynamicNav userRole={role} />}
      <main
        className={
          print
            ? "min-h-screen w-full min-w-0 max-w-full overflow-x-clip bg-white"
            : "min-h-screen w-full min-w-0 max-w-full overflow-x-clip bg-slate-50 pt-20 lg:pl-72 lg:pt-0 xl:pl-80"
        }
      >
        {/* Padding, not margin: the bar is w-full, so side margins pushed it past the screen edge. */}
        {!print && <div className="px-4 pt-4 lg:px-8"><PageWorkbench /></div>}
        <OrderDocument
          orderId={id}
          mode={print ? "print" : "interactive"}
          forceSection={forceSection}
        />
        {/* ODOC: print-only CSS - hides chrome that doesn't belong on paper. */}
        <style jsx global>{`
          @media print {
            @page { margin: 12mm; size: A4; }
            html, body { background: white !important; }
            /* Keep each collapsible section's heading on paper. The old
               blanket button rule removed every heading because a section
               title is intentionally a button in the interactive view. */
            .order-print-document button[type="button"]:not(.order-section-heading),
            .print\\:hidden { display: none !important; }
            .order-print-document .order-section-heading {
              display: flex !important;
              padding: 10px 12px !important;
              pointer-events: none;
            }
            .order-print-document .order-print-cover,
            .order-print-document section[id^="section-"] {
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .order-print-document section[id^="section-"] {
              box-shadow: none !important;
              border-color: #cbd5e1 !important;
            }
            .order-print-document h1,
            .order-print-document h2,
            .order-print-document h3 {
              break-after: avoid;
              page-break-after: avoid;
            }
            /* Force every collapsible into expanded state when printed */
            [aria-expanded="false"] + div { display: block !important; }
          }
        `}</style>
      </main>
    </>
  );
}

export default function OrderDocumentPage() {
  const router = useRouter();
  const id = String(router.query.id || "");
  const print = router.query.print === "1";
  const roleParam = typeof router.query.role === "string" ? router.query.role : undefined;
  const forceSection = resolveForcedSection(roleParam);

  if (!id) return null;

  const content = <OrderDocumentInner id={id} print={print} forceSection={forceSection} />;

  return (
    <>
      <Head><title>Order - CateringMS</title></Head>
      <NoIndexMeta />
      {print ? content : <ProtectedRoute>{content}</ProtectedRoute>}
    </>
  );
}
