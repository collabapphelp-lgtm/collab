// Where on the Events map you're looking: near you, one borough, or the area you searched.
import * as Location from 'expo-location';
import { distanceMiles } from './matching';
import { nearestNeighborhood, type Borough } from './nyc-neighborhoods';
import { UI_PREVIEW } from './preview';

export type LatLng = { lat: number; lng: number };
export type MapRect = { minLat: number; maxLat: number; minLng: number; maxLng: number };

export type Place =
  | { type: 'rect'; area: MapRect }
  | { type: 'near'; miles: number; center: LatLng }
  | { type: 'borough'; borough: Borough };

export const BOROUGHS: { borough: Borough; center: LatLng; zoom: number }[] = [
  { borough: 'Manhattan', center: { lat: 40.7685, lng: -73.9772 }, zoom: 11.6 },
  { borough: 'Brooklyn', center: { lat: 40.6602, lng: -73.9502 }, zoom: 11.4 },
  { borough: 'Queens', center: { lat: 40.7130, lng: -73.8280 }, zoom: 11 },
  { borough: 'Bronx', center: { lat: 40.8475, lng: -73.8740 }, zoom: 11.8 },
  { borough: 'Staten Island', center: { lat: 40.5830, lng: -74.1500 }, zoom: 11.6 },
];

export const NEAR_MILES = [1, 3, 5, 10] as const;

export const NYC_VIEW = { center: { lat: 40.7306, lng: -73.9566 }, zoom: 11 };

const boroughCache = new Map<string, Borough | undefined>();
export function boroughOf(e: LatLng): Borough | undefined {
  const k = `${e.lat},${e.lng}`;
  if (!boroughCache.has(k)) boroughCache.set(k, nearestNeighborhood(e.lat, e.lng)?.borough);
  return boroughCache.get(k);
}

export function inPlace(e: LatLng, p: Place | null) {
  if (!p) return true;
  if (p.type === 'rect') return e.lat >= p.area.minLat && e.lat <= p.area.maxLat && e.lng >= p.area.minLng && e.lng <= p.area.maxLng;
  if (p.type === 'near') return (distanceMiles(p.center, e) ?? Infinity) <= p.miles;
  return boroughOf(e) === p.borough;
}

/** Map zoom that fits a circle of this many miles across a phone-width map. */
export function zoomForMiles(miles: number, lat: number) {
  const lngSpan = (2 * miles) / (69.17 * Math.cos((lat * Math.PI) / 180));
  return Math.max(9, Math.min(16, Math.log2((360 * (380 / 256)) / (lngSpan * 1.25))));
}

/**
 * Your approximate position for "near me". Asks for location permission the first time.
 * Returns null if they said no or it isn't available.
 */
export async function myPosition(): Promise<LatLng | null> {
  if (UI_PREVIEW) return { lat: 40.7081, lng: -73.9571 }; // Williamsburg, for design previews
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted' && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 });
    const pos = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}
