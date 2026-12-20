// BCEL publishes its exchange rates only as a web page
// (https://www.bcel.com.la/bcel/exchange-rate.html). Each rate cell carries a
// data-title, so the THB row is read by those titles: NOTE, BILL and EFT are BCEL's
// buying rates, the cell after them is its selling rate. All in kip per 1 baht.

export interface BcelThb {
  date: string; // BCEL's date for the rates, YYYY-MM-DD
  sell: number;
  buy_note: number | null; // cash notes
  buy_eft: number | null; // transfers
}

/** The THB rates from BCEL's page, or null when the page no longer looks as expected. */
export function parseBcelThb(html: string): BcelThb | null {
  const date = /<strong>[^<]*?(\d{4}-\d{2}-\d{2})\s*<\/strong>/.exec(html)?.[1];
  const row = />\s*THB\s*<\/td>([\s\S]*?)<\/tr>/.exec(html)?.[1];
  if (!date || !row) return null;
  const cells = [...row.matchAll(/data-title="([^"]*)"[^>]*>\s*([\d.,]+)\s*</g)].map(
    ([, title, value]) => [title.trim(), Number(value.replace(/,/g, ''))] as const,
  );
  const named = (t: string) => cells.find(([k]) => k === t)?.[1] ?? null;
  const rest = cells.filter(([k]) => k !== 'NOTE' && k !== 'BILL' && k !== 'EFT');
  const sell = rest.length ? rest[rest.length - 1][1] : NaN;
  if (!(sell > 100 && sell < 5000)) return null;
  const buyNote = named('NOTE');
  const buyEft = named('EFT');
  // A buying rate above the selling rate means the columns moved: do not trust it.
  if ((buyNote !== null && buyNote > sell) || (buyEft !== null && buyEft > sell)) return null;
  return { date, sell, buy_note: buyNote, buy_eft: buyEft };
}
