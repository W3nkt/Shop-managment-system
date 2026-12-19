import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LoaderCircle, LocateFixed, MapPin, Search } from 'lucide-react';
import { useApp } from '../lib/app';
import { currentPosition, DEFAULT_CENTER, formatLatLng, searchPlaces, type LatLng } from '../lib/geo';

// Loaded only when someone opens "Choose on map". The map is OpenStreetMap
// (free, no key); the point is saved as a Google Maps link.

const PIN = `<svg width="36" height="46" viewBox="0 0 36 46" aria-hidden="true"><path d="M18 45s15-14.2 15-27A15 15 0 0 0 3 18c0 12.8 15 27 15 27z" fill="var(--primary)" stroke="var(--on-primary)" stroke-width="2"/><circle cx="18" cy="18" r="6" fill="var(--on-primary)"/></svg>`;

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const toPoint = (p: L.LatLng): LatLng => ({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) });

export default function MapPicker({ initial, onConfirm, onCancel }: {
  initial: LatLng | null; onConfirm: (p: LatLng) => void; onCancel: () => void;
}) {
  const { t, lang } = useApp();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const [point, setPoint] = useState<LatLng | null>(initial);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<(LatLng & { name: string })[] | null>(null);
  const [busy, setBusy] = useState<'search' | 'locate' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const m = L.map(box.current!, { zoomControl: true }).setView(initial ?? DEFAULT_CENTER, initial ? 17 : 13);
    m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    const icon = L.divIcon({ className: 'map-pin', html: PIN, iconSize: [36, 46], iconAnchor: [18, 45] });
    const mk = L.marker(initial ?? DEFAULT_CENTER, { draggable: true, icon, autoPan: true });
    if (initial) mk.addTo(m);
    mk.on('dragend', () => setPoint(toPoint(mk.getLatLng())));
    m.on('click', (e: L.LeafletMouseEvent) => {
      mk.setLatLng(e.latlng).addTo(m);
      setPoint(toPoint(e.latlng));
    });
    map.current = m;
    marker.current = mk;
    // The dialog opens with an animation; measure again once it has its size.
    const id = window.setTimeout(() => m.invalidateSize(), 260);
    return () => {
      clearTimeout(id);
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function place(p: LatLng, zoom = 17) {
    const m = map.current!;
    marker.current!.setLatLng(p).addTo(m);
    m.setView(p, Math.max(zoom, m.getZoom()), { animate: !reduceMotion() });
    setPoint({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) });
  }

  async function locate() {
    setErr(null);
    setBusy('locate');
    try {
      place(await currentPosition(), 18);
    } catch (e) {
      setErr((e as GeolocationPositionError).code === 1 ? t('locationDenied') : t('locationFailed'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="picker">
      <form className="picker-search" onSubmit={async (e) => {
        e.preventDefault();
        if (!q.trim()) return;
        setErr(null);
        setBusy('search');
        try {
          setResults(await searchPlaces(q.trim(), lang));
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(null);
        }
      }}>
        <div className="control with-icon grow">
          <Search className="control-icon" size={18} aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPlace')} aria-label={t('searchPlace')} />
        </div>
        <button className="btn" disabled={busy === 'search'}>
          {busy === 'search' ? <LoaderCircle className="spin" size={18} /> : <Search size={18} />}
          <span className="hide-sm">{t('find')}</span>
        </button>
      </form>
      {results && (
        <ul className="picker-results">
          {results.length === 0 && <li className="muted small">{t('noData')}</li>}
          {results.map((r) => (
            <li key={`${r.lat},${r.lng}`}>
              <button type="button" onClick={() => { place(r); setResults(null); }}>
                <MapPin size={16} aria-hidden /> <span>{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="picker-mapwrap">
        <div ref={box} className="picker-map" />
        <button type="button" className="btn picker-locate" onClick={locate} disabled={busy === 'locate'}>
          {busy === 'locate' ? <LoaderCircle className="spin" size={18} /> : <LocateFixed size={18} />}
          {busy === 'locate' ? t('locating') : t('useMyLocation')}
        </button>
      </div>
      {err && <p className="field-hint is-error">{err}</p>}

      <div className="picker-foot">
        <div className="picker-point">
          <MapPin size={18} aria-hidden />
          <span className={point ? 'mono' : 'muted'}>{point ? formatLatLng(point) : t('mapTapHint')}</span>
        </div>
        <div className="row gap-s">
          <button type="button" className="btn ghost" onClick={onCancel}>{t('cancel')}</button>
          <button type="button" className="btn primary" disabled={!point} onClick={() => point && onConfirm(point)}>{t('useThisLocation')}</button>
        </div>
      </div>
    </div>
  );
}
