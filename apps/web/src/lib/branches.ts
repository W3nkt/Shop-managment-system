// The branches of the couriers that publish a list, searched while the seller types
// the courier's branch. The lists (src/data/branches) hold [name, village or "",
// province code, district code or ""] with the codes of laos.ts, and come from each
// company's own public branch page. The same lists and search as in Bitdoin's checkout.

export type BranchRow = [string, string, string, string];

export interface BranchMatch {
  name: string;
  village: string;
  province: string;
  district: string;
}

const TONES = /[\u0EC8-\u0ECC]/g;
const NOISE = /[\s.,;:()[\]{}"'`/\\|_\-–—·•\u200B-\u200D\uFEFF]+/g;

// Long and short vowels (ີ/ິ, ື/ຶ, ູ/ຸ) and ໃ/ໄ are often swapped in names: ເງີນ for ເງິນ, ສິງ for ສີງ.
const VOWELS: Record<string, string> = { '\u0EB5': '\u0EB4', '\u0EB7': '\u0EB6', '\u0EB9': '\u0EB8', '\u0EC3': '\u0EC4' };

/**
 * One spelling for Lao text: ຳ/ໍາ, ໜ/ຫນ, ໝ/ຫມ, ຼ/ລ and long/short vowels written either way, tone marks,
 * spaces and punctuation dropped, Latin in lower case. People rarely type a name the way the courier wrote it.
 */
export function normalizeLao(text: string) {
  return text
    .normalize('NFKC')
    .replace(/\u0EBC/g, '\u0EA5')
    .replace(/[\u0EB5\u0EB7\u0EB9\u0EC3]/g, vowel => VOWELS[vowel])
    .replace(TONES, '')
    .replace(NOISE, '')
    .toLocaleLowerCase();
}

// Words every branch or place name may carry, ignored when comparing; people also type the company's name.
const GENERIC = [
  'ສາຂາ', 'ສາຄາ', 'ບ້ານ', 'ເມືອງ', 'ນະຄອນ', 'ແຂວງ', 'ບໍລິສັດ', 'ສູນບໍລິການ',
  'ອານຸສິດ', 'ອະນຸສິດ', 'ຮຸ່ງອາລຸນ', 'ຢູນີເທວ', 'anousith', 'unitel', 'branch', 'ban',
].map(normalizeLao);

export function stripGeneric(normalized: string) {
  let value = normalized;
  for (const word of GENERIC) value = value.split(word).join('');
  return value;
}

function bigrams(value: string) {
  const grams = new Map<string, number>();
  for (let i = 0; i < value.length - 1; i++) {
    const gram = value.slice(i, i + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}

/** Dice similarity of two normalized strings, 0..1: catches a slip such as ທົ່ງມີໄຂ for ທົ່ງມີໄຊ. */
function similarity(a: string, b: string) {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const left = bigrams(a);
  const right = bigrams(b);
  let shared = 0;
  for (const [gram, count] of left) shared += Math.min(count, right.get(gram) ?? 0);
  return (2 * shared) / (a.length - 1 + b.length - 1);
}

interface Indexed extends BranchMatch {
  key: string;
  villageKey: string;
}

export interface BranchIndex {
  rows: Indexed[];
  byName: Map<string, Indexed>;
}

export function indexBranches(rows: BranchRow[]): BranchIndex {
  const indexed = rows.map(([name, village, province, district]) => ({
    name, village, province, district,
    key: stripGeneric(normalizeLao(name)),
    villageKey: stripGeneric(normalizeLao(village)),
  }));
  const byName = new Map<string, Indexed>();
  for (const row of indexed) byName.set(normalizeLao(row.name), row);
  return { rows: indexed, byName };
}

/** The branch whose name the text spells, ignoring spaces, tones and similar differences. */
export function findBranch(index: BranchIndex, text: string) {
  return index.byName.get(normalizeLao(text)) ?? null;
}

/**
 * Branches like the text, best first: in the buyer's district, then elsewhere in the province.
 * Without a province the whole list is searched. When nothing contains the text, near spellings come back.
 */
export function searchBranches(
  index: BranchIndex,
  text: string,
  { province, district, limit = 6 }: { province?: string; district?: string; limit?: number } = {},
): BranchMatch[] {
  const query = stripGeneric(normalizeLao(text));
  if (!query) return [];
  const pool = province ? index.rows.filter(row => row.province === province) : index.rows;
  const place = (row: Indexed) => (district && row.district === district ? 0 : 1);

  const scored: { row: Indexed; score: number }[] = [];
  for (const row of pool) {
    let score = -1;
    if (row.key.startsWith(query)) score = 0;
    else if (row.key.includes(query)) score = 1;
    else if (row.villageKey && row.villageKey.includes(query)) score = 2;
    if (score >= 0) scored.push({ row, score: place(row) * 3 + score });
  }

  if (scored.length === 0 && query.length >= 3) {
    for (const row of pool) {
      const best = Math.max(similarity(query, row.key), row.villageKey ? similarity(query, row.villageKey) : 0);
      if (best >= 0.5) scored.push({ row, score: place(row) * 3 + (1 - best) });
    }
  }

  return scored
    .sort((a, b) => a.score - b.score || a.row.key.length - b.row.key.length)
    .slice(0, limit)
    .map(({ row }) => ({ name: row.name, village: row.village, province: row.province, district: row.district }));
}

type File = { default: { rows: string[][] } };
// Each list loads on its own, when its courier is picked. Mixay publishes none.
const LISTS: Record<string, () => Promise<File>> = {
  anousith: () => import('../data/branches/anousith.json'),
  hal: () => import('../data/branches/hal.json'),
  unitel: () => import('../data/branches/unitel.json'),
};

/** A courier's branches, by its key in CourierLogo; null when it has no list. */
export async function loadBranches(courier: string | undefined): Promise<BranchIndex | null> {
  const load = courier ? LISTS[courier] : undefined;
  return load ? indexBranches((await load()).default.rows as BranchRow[]) : null;
}
