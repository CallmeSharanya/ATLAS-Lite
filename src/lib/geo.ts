/**
 * Pure distance helpers (no imports), so `npm test` can run them with Node's
 * built-in TypeScript support.
 */

export function haversineDistanceM(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const radiusM = 6_371_000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  return radiusM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isWithinRadius(
  place: { lat: number; lng: number },
  lat: number,
  lng: number,
  radiusM: number
): boolean {
  return haversineDistanceM(place.lat, place.lng, lat, lng) <= radiusM;
}
