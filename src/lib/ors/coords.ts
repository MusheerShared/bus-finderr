/**
 * Coordinate conversion. ORS uses [longitude, latitude]; the app and Leaflet
 * use [latitude, longitude]. Convert only here.
 */
export type LatLng = [number, number];
export type LngLat = [number, number];

export function toLngLat([lat, lng]: LatLng): LngLat {
  return [lng, lat];
}

export function fromLngLat([lng, lat]: LngLat): LatLng {
  return [lat, lng];
}

/** Cache keys round to 5 decimals (~1 m) so equivalent points share a cache entry. */
export function round5(value: number): number {
  return Math.round(value * 100_000) / 100_000;
}

export function pointKey(point: LatLng): string {
  const [lat, lng] = point;
  return `${round5(lat)},${round5(lng)}`;
}

export function pathKey(points: LatLng[]): string {
  return points.map(pointKey).join(";");
}
