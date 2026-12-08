import { useEffect } from "react";
import { MapContainer, Polyline, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

type Segment = Array<[number, number]>;

function FitTrail({ segments }: { segments: Segment[] }) {
  const map = useMap();
  useEffect(() => {
    const points = segments.flat();
    if (points.length === 1) map.setView(points[0], 15);
    else if (points.length > 1) map.fitBounds(points, { padding: [24, 24] });
  }, [map, segments]);
  return null;
}

export default function MileageTrailMap({ segments }: { segments: Segment[] }) {
  const first = segments.flat()[0];
  if (!first) return null;
  return <div className="h-64 overflow-hidden rounded-md border border-slate-200 dark:border-slate-700" aria-label="Recorded driver GPS trail">
    <MapContainer center={first} zoom={14} scrollWheelZoom={false} className="h-full w-full">
      <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <FitTrail segments={segments} />
      {segments.map((segment, index) => <Polyline key={index} positions={segment} pathOptions={{ color: "var(--brand-primary)", weight: 4 }} />)}
    </MapContainer>
  </div>;
}
