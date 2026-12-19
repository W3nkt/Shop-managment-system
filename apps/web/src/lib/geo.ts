// Branch locations are stored as a Google Maps link (branches.map_url), so no
// database change is needed: these helpers turn a link into a point and back.
export interface LatLng {
  lat: number;
  lng: number;
}

/** Vientiane, where the map opens when a branch has no location yet. */
export const DEFAULT_CENTER: LatLng = { lat: 17.9757, lng: 102.6331 };

const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Reads a point from a Google Maps link or from plain "17.97, 102.63" text. */
export function parseLatLng(raw: string | null | undefined): LatLng | null {
  if (!raw) return null;
  const s = decodeURIComponent(raw.trim());
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)';
  const patterns = [
    new RegExp(`!3d${num}!4d${num}`), // place links: the pin itself, more exact than the view
    new RegExp(`[?&](?:q|query|ll|destination|center)=${num}\\s*,\\s*${num}`),
    new RegExp(`@${num},${num}`),
    new RegExp(`^${num}\\s*,\\s*${num}$`),
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (valid(lat, lng)) return { lat, lng };
    }
  }
  return null;
}

/** maps.app.goo.gl and goo.gl links hide the point; the browser cannot open them to look. */
export const isShortMapsLink = (s: string | null | undefined) => !!s && /(?:maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(s);

const fixed = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export const mapsUrl = (p: LatLng) => `https://www.google.com/maps/search/?api=1&query=${fixed(p)}`;
export const directionsUrl = (p: LatLng) => `https://www.google.com/maps/dir/?api=1&destination=${fixed(p)}`;
/** Google's keyless embed: shows the pin on a Google map inside the page. */
export const embedUrl = (p: LatLng, lang: string) => `https://maps.google.com/maps?q=${fixed(p)}&z=17&hl=${lang}&output=embed`;
export const formatLatLng = (p: LatLng) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

/** Asks the browser where this device is. */
export function currentPosition(): Promise<LatLng & { accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(Object.assign(new Error('unavailable'), { code: 2 }));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

// OpenStreetMap's free place search. Its rules: at most one request a second,
// only when someone asks, never on every keystroke.
interface NominatimPlace {
  lat: string;
  lon: string;
  display_name: string;
}
export async function searchPlaces(q: string, lang: string): Promise<(LatLng & { name: string })[]> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=${lang},en&q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error(r.statusText);
  const list = (await r.json()) as NominatimPlace[];
  return list.map((x) => ({ lat: Number(x.lat), lng: Number(x.lon), name: x.display_name }));
}

/** A short street address for a point, for the branch's Address field. */
export async function addressAt(p: LatLng, lang: string): Promise<string | null> {
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=${lang},en&lat=${p.lat}&lon=${p.lng}`);
  if (!r.ok) return null;
  const x = (await r.json()) as Partial<NominatimPlace>;
  if (!x.display_name) return null;
  // Drop the postcode and country at the end: everyone here knows them.
  return x.display_name.split(', ').filter((part) => !/^\d{4,6}$/.test(part)).slice(0, 4).join(', ');
}
