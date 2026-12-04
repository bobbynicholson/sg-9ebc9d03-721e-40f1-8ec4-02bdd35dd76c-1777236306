import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { isValidGeoPoint } from "@/lib/liveDriverLocation";

interface TrackingOrder {
  id: string;
  order_number?: string;
  client_name?: string;
  venue_address?: string;
  driver_name?: string;
  status?: string;
  venue_lat?: unknown;
  venue_lng?: unknown;
}

/** Remains available beside the map while another order's details are open. */
export function TrackingOrderPicker({ orders, selectedOrderId, onSelect, onOverview }: {
  orders: TrackingOrder[];
  selectedOrderId: string;
  onSelect: (id: string) => void;
  onOverview: () => void;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLocaleLowerCase();
  const matches = orders.filter((order) => [order.order_number, order.client_name, order.venue_address, order.driver_name]
    .some((value) => value?.toLocaleLowerCase().includes(term)));
  return <section aria-label="Switch tracked order" className="mb-5 border-b border-slate-200 pb-4">
    <div className="mb-2 flex items-center justify-between gap-3">
      <label htmlFor="tracking-order-search" className="text-sm font-semibold text-slate-900">Switch order</label>
      <Button type="button" variant="outline" size="sm" onClick={onOverview}>All orders on map</Button>
    </div>
    <Input id="tracking-order-search" placeholder="Order, customer, address or driver" value={search} onChange={(event) => setSearch(event.target.value)} />
    <ul className="mt-2 max-h-60 overflow-y-auto divide-y divide-slate-200" aria-label="Orders to track">
      {matches.map((order) => <li key={order.id}>
        <button type="button" aria-pressed={selectedOrderId === order.id} onClick={() => onSelect(order.id)}
          className={`w-full rounded-md px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary ${selectedOrderId === order.id ? "bg-brand-primary/10 text-slate-950" : "text-slate-700 hover:bg-slate-50"}`}>
          <span className="flex items-start justify-between gap-2 text-sm font-semibold"><span>{order.order_number || "Order"} · {order.client_name || "Customer"}</span>{selectedOrderId === order.id && <span className="text-xs">Selected</span>}</span>
          <span className="mt-1 block text-xs capitalize">{order.status?.replace(/_/g, " ") || "Status unavailable"} · {order.driver_name || "No driver assigned"}</span>
          <span className="mt-1 block text-xs text-slate-600">{order.venue_address || "Address not recorded"}</span>
          {!isValidGeoPoint(order.venue_lat, order.venue_lng) && <span className="mt-1 block text-xs text-amber-800">No destination pin saved</span>}
        </button>
      </li>)}
    </ul>
    {!matches.length && <p className="py-3 text-sm text-slate-600">No matching orders. Try another name or order number.</p>}
  </section>;
}
