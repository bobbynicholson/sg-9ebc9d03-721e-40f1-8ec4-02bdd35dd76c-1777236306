/** Do not draw an invented travelled path through long gaps in GPS coverage. */
export function splitDriverMapTrail(points: Array<{ latitude: number; longitude: number; timestamp: string }>) {
  const segments: Array<Array<[number, number]>> = [];
  let previous = NaN;
  for (const point of points) {
    const at = Date.parse(point.timestamp);
    if (!Number.isFinite(at) || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) continue;
    if (!segments.length || at - previous > 5 * 60000 || at < previous) segments.push([]);
    segments[segments.length - 1].push([point.latitude, point.longitude]);
    previous = at;
  }
  return segments;
}
