/** WhatsApp wants the number with the country code: 020… in Laos becomes 85620…. */
export function waNumber(s: string) {
  const d = s.replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return `856${d.slice(1)}`;
  if (/^20\d{8}$/.test(d)) return `856${d}`; // typed without the first 0
  if (d.length === 8) return `85620${d}`; // typed without 020
  return d;
}
