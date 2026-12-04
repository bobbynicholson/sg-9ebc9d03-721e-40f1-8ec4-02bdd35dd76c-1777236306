import type { GetServerSideProps } from "next";
import { tenantRedirectPrefix } from "@/lib/tenantRedirect";

// Catering billing uses event and ad-hoc invoices; keep old bookmarks useful.
export const getServerSideProps: GetServerSideProps = async (ctx) => ({
  redirect: {
    destination: `${tenantRedirectPrefix(ctx)}/admin/invoices`,
    permanent: false,
  },
});

export default function RecurringInvoicesRedirect() {
  return null;
}
