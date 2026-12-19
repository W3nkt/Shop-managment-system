// Opening hours are kept as plain text ("Mon–Sat 08:00–20:00") so anyone can
// read them anywhere. The schedule editor writes and reads that one format;
// anything else is shown as free text.
export const DAY_KEYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export interface Hours {
  days: boolean[]; // Monday first
  open: string; // HH:MM
  close: string;
}

export const DEFAULT_HOURS: Hours = { days: [false, false, false, false, false, false, false], open: '08:00', close: '20:00' };

export function formatHours(h: Hours): string {
  if (!h.days.some(Boolean)) return '';
  let days: string;
  if (h.days.every(Boolean)) days = 'Every day';
  else {
    const runs: string[] = [];
    for (let i = 0; i < 7; i++) {
      if (!h.days[i]) continue;
      let j = i;
      while (j + 1 < 7 && h.days[j + 1]) j++;
      runs.push(j - i >= 2 ? `${DAY_KEYS[i]}–${DAY_KEYS[j]}` : j > i ? `${DAY_KEYS[i]}, ${DAY_KEYS[j]}` : DAY_KEYS[i]);
      i = j;
    }
    days = runs.join(', ');
  }
  return `${days} ${h.open}–${h.close}`;
}

export function parseHours(s: string): Hours | null {
  const m = s.trim().match(/^(.+?)\s+(\d{2}:\d{2})\s*[–-]\s*(\d{2}:\d{2})$/);
  if (!m) return null;
  const days = [false, false, false, false, false, false, false];
  if (m[1] === 'Every day') days.fill(true);
  else {
    for (const part of m[1].split(/\s*,\s*/)) {
      const [a, b] = part.split(/\s*[–-]\s*/);
      const i = DAY_KEYS.indexOf(a as (typeof DAY_KEYS)[number]);
      const j = b ? DAY_KEYS.indexOf(b as (typeof DAY_KEYS)[number]) : i;
      if (i < 0 || j < i) return null;
      for (let k = i; k <= j; k++) days[k] = true;
    }
  }
  return { days, open: m[2], close: m[3] };
}
