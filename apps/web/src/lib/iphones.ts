// Every iPhone from the iPhone X (2017) to the current line-up, with the
// storage sizes and finishes Apple sold. Add stock offers these, so a model is
// picked rather than typed; anything else (another brand, a rare finish) can
// still be typed in. Hex values approximate each finish for the swatches and
// the drawn phone.

/** How the camera looks from the back, for the drawn phone. */
export type Camera = 'single' | 'pill' | 'dual' | 'diagonal' | 'triple' | 'bar' | 'plateau';

export interface Finish {
  name: string;
  hex: string;
}

export interface PhoneModel {
  name: string;
  year: number;
  storage: number[]; // GB; 1024 = 1 TB
  colours: Finish[];
  camera: Camera;
}

const f = (name: string, hex: string): Finish => ({ name, hex });

const PRO_18 = [f('Black', '#2D2E31'), f('Silver', '#E4E5E7'), f('Glacier', '#C9DCE5'), f('Burgundy', '#6B2233')];
const PRO_17 = [f('Silver', '#E4E5E7'), f('Cosmic Orange', '#E0702E'), f('Deep Blue', '#2E3B57')];
const PRO_16 = [f('Black Titanium', '#3B3B3D'), f('White Titanium', '#F1F0EC'), f('Natural Titanium', '#C2BCB2'), f('Desert Titanium', '#BFA48F')];
const PRO_15 = [f('Black Titanium', '#3B3B3D'), f('White Titanium', '#F1F0EC'), f('Blue Titanium', '#3F4C5C'), f('Natural Titanium', '#BAB4A9')];
const PRO_14 = [f('Space Black', '#403E3D'), f('Silver', '#EEF0F0'), f('Gold', '#F4E6C8'), f('Deep Purple', '#594F63')];
const PRO_13 = [f('Graphite', '#54524F'), f('Gold', '#F7E5CC'), f('Silver', '#EEF0EB'), f('Sierra Blue', '#A7C1D9'), f('Alpine Green', '#576856')];
const PRO_12 = [f('Graphite', '#52514D'), f('Silver', '#E3E4E1'), f('Gold', '#F8E6CF'), f('Pacific Blue', '#2E4452')];
const PRO_11 = [f('Midnight Green', '#4E5851'), f('Space Gray', '#535150'), f('Silver', '#EBEBE3'), f('Gold', '#F7D9C2')];

const IP_17 = [f('Black', '#2E2E30'), f('White', '#F4F4F2'), f('Mist Blue', '#A9BCD0'), f('Sage', '#A9B99B'), f('Lavender', '#C9BEDC')];
const IP_16 = [f('Black', '#2F3033'), f('White', '#F7F7F5'), f('Pink', '#F1A9C8'), f('Teal', '#A8D3D0'), f('Ultramarine', '#8C9EF3')];
const IP_15 = [f('Black', '#35393B'), f('Blue', '#D2E2EC'), f('Green', '#DFE6CF'), f('Yellow', '#F5EBB7'), f('Pink', '#EFD3D6')];
const IP_14 = [f('Midnight', '#222930'), f('Starlight', '#F8F3EC'), f('Blue', '#A0B4C7'), f('Purple', '#DDD3E6'), f('Yellow', '#F7E58C'), f('Red', '#E01B2D')];
const IP_13 = [f('Midnight', '#232A31'), f('Starlight', '#F8F3EC'), f('Blue', '#2E6684'), f('Pink', '#F6DDD6'), f('Green', '#3C4F3B'), f('Red', '#BF1E2D')];
const IP_12 = [f('Black', '#25262A'), f('White', '#F5F2EE'), f('Blue', '#1E4466'), f('Green', '#D6EAD2'), f('Purple', '#B8AFE2'), f('Red', '#BA1C2C')];
const IP_11 = [f('Black', '#26272A'), f('White', '#F7F4EE'), f('Green', '#B5DECC'), f('Yellow', '#F8E27D'), f('Purple', '#D2CCE0'), f('Red', '#BA1C2C')];
const IP_XS = [f('Space Gray', '#4B4C4E'), f('Silver', '#ECEDEE'), f('Gold', '#F6DFC8')];

export const IPHONES: PhoneModel[] = [
  // 2026
  { name: 'iPhone 18 Pro Max', year: 2026, storage: [256, 512, 1024, 2048], colours: PRO_18, camera: 'plateau' },
  { name: 'iPhone 18 Pro', year: 2026, storage: [256, 512, 1024], colours: PRO_18, camera: 'plateau' },
  { name: 'iPhone 17e', year: 2026, storage: [256, 512], colours: [f('Black', '#2E2E30'), f('White', '#F4F4F2'), f('Soft Pink', '#F2D3D6')], camera: 'single' },
  // 2025
  { name: 'iPhone 17 Pro Max', year: 2025, storage: [256, 512, 1024, 2048], colours: PRO_17, camera: 'plateau' },
  { name: 'iPhone 17 Pro', year: 2025, storage: [256, 512, 1024], colours: PRO_17, camera: 'plateau' },
  { name: 'iPhone Air', year: 2025, storage: [256, 512, 1024], colours: [f('Space Black', '#2B2B2D'), f('Cloud White', '#F3F3F1'), f('Light Gold', '#EADCC2'), f('Sky Blue', '#C6DCEB')], camera: 'bar' },
  { name: 'iPhone 17', year: 2025, storage: [256, 512], colours: IP_17, camera: 'pill' },
  { name: 'iPhone 16e', year: 2025, storage: [128, 256, 512], colours: [f('Black', '#2E2E30'), f('White', '#F4F4F2')], camera: 'single' },
  // 2024
  { name: 'iPhone 16 Pro Max', year: 2024, storage: [256, 512, 1024], colours: PRO_16, camera: 'triple' },
  { name: 'iPhone 16 Pro', year: 2024, storage: [128, 256, 512, 1024], colours: PRO_16, camera: 'triple' },
  { name: 'iPhone 16 Plus', year: 2024, storage: [128, 256, 512], colours: IP_16, camera: 'pill' },
  { name: 'iPhone 16', year: 2024, storage: [128, 256, 512], colours: IP_16, camera: 'pill' },
  // 2023
  { name: 'iPhone 15 Pro Max', year: 2023, storage: [256, 512, 1024], colours: PRO_15, camera: 'triple' },
  { name: 'iPhone 15 Pro', year: 2023, storage: [128, 256, 512, 1024], colours: PRO_15, camera: 'triple' },
  { name: 'iPhone 15 Plus', year: 2023, storage: [128, 256, 512], colours: IP_15, camera: 'diagonal' },
  { name: 'iPhone 15', year: 2023, storage: [128, 256, 512], colours: IP_15, camera: 'diagonal' },
  // 2022
  { name: 'iPhone 14 Pro Max', year: 2022, storage: [128, 256, 512, 1024], colours: PRO_14, camera: 'triple' },
  { name: 'iPhone 14 Pro', year: 2022, storage: [128, 256, 512, 1024], colours: PRO_14, camera: 'triple' },
  { name: 'iPhone 14 Plus', year: 2022, storage: [128, 256, 512], colours: IP_14, camera: 'dual' },
  { name: 'iPhone 14', year: 2022, storage: [128, 256, 512], colours: IP_14, camera: 'dual' },
  { name: 'iPhone SE (3rd gen)', year: 2022, storage: [64, 128, 256], colours: [f('Midnight', '#232A31'), f('Starlight', '#F8F3EC'), f('Red', '#BF1E2D')], camera: 'single' },
  // 2021
  { name: 'iPhone 13 Pro Max', year: 2021, storage: [128, 256, 512, 1024], colours: PRO_13, camera: 'triple' },
  { name: 'iPhone 13 Pro', year: 2021, storage: [128, 256, 512, 1024], colours: PRO_13, camera: 'triple' },
  { name: 'iPhone 13', year: 2021, storage: [128, 256, 512], colours: IP_13, camera: 'diagonal' },
  { name: 'iPhone 13 mini', year: 2021, storage: [128, 256, 512], colours: IP_13, camera: 'diagonal' },
  // 2020
  { name: 'iPhone 12 Pro Max', year: 2020, storage: [128, 256, 512], colours: PRO_12, camera: 'triple' },
  { name: 'iPhone 12 Pro', year: 2020, storage: [128, 256, 512], colours: PRO_12, camera: 'triple' },
  { name: 'iPhone 12', year: 2020, storage: [64, 128, 256], colours: IP_12, camera: 'dual' },
  { name: 'iPhone 12 mini', year: 2020, storage: [64, 128, 256], colours: IP_12, camera: 'dual' },
  { name: 'iPhone SE (2nd gen)', year: 2020, storage: [64, 128, 256], colours: [f('Black', '#26272A'), f('White', '#F7F4EE'), f('Red', '#BA1C2C')], camera: 'single' },
  // 2019
  { name: 'iPhone 11 Pro Max', year: 2019, storage: [64, 256, 512], colours: PRO_11, camera: 'triple' },
  { name: 'iPhone 11 Pro', year: 2019, storage: [64, 256, 512], colours: PRO_11, camera: 'triple' },
  { name: 'iPhone 11', year: 2019, storage: [64, 128, 256], colours: IP_11, camera: 'dual' },
  // 2018
  { name: 'iPhone XS Max', year: 2018, storage: [64, 256, 512], colours: IP_XS, camera: 'pill' },
  { name: 'iPhone XS', year: 2018, storage: [64, 256, 512], colours: IP_XS, camera: 'pill' },
  { name: 'iPhone XR', year: 2018, storage: [64, 128, 256], colours: [f('Black', '#26272A'), f('White', '#F7F4EE'), f('Blue', '#5DB0E3'), f('Yellow', '#F8D047'), f('Coral', '#FF7A62'), f('Red', '#BA1C2C')], camera: 'single' },
  // 2017
  { name: 'iPhone X', year: 2017, storage: [64, 256], colours: [f('Space Gray', '#4B4C4E'), f('Silver', '#ECEDEE')], camera: 'pill' },
];

/** For a model that is not in the list (another brand). */
export const GENERIC_STORAGE = [64, 128, 256, 512, 1024];
export const GENERIC_COLOURS: Finish[] = [
  f('Black', '#2B2C2F'), f('White', '#F4F4F2'), f('Silver', '#E4E5E7'), f('Gray', '#8E9196'), f('Gold', '#EAD7B4'),
  f('Blue', '#7E9FC4'), f('Green', '#A9BF9F'), f('Purple', '#B9AEDD'), f('Pink', '#F0C2CC'), f('Red', '#C0283A'), f('Orange', '#E2793A'),
];

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const BY_NAME = new Map(IPHONES.map((m) => [norm(m.name), m]));
// Longest first, so "iPhone 15 Pro Max …" is not taken for "iPhone 15".
const BY_LENGTH = [...IPHONES].sort((a, b) => b.name.length - a.name.length);

/** The catalog entry for a model name, or for a full product name that starts with one. */
export function findModel(name: string | null | undefined): PhoneModel | undefined {
  if (!name) return undefined;
  const n = norm(name);
  return BY_NAME.get(n) ?? BY_LENGTH.find((m) => n.startsWith(norm(m.name)));
}

export const storageFor = (model: string) => findModel(model)?.storage ?? GENERIC_STORAGE;
export const coloursFor = (model: string) => findModel(model)?.colours ?? GENERIC_COLOURS;

export function cameraFor(model: string | null | undefined): Camera {
  const m = findModel(model);
  if (m) return m.camera;
  return /pro|ultra/i.test(model ?? '') ? 'triple' : 'dual';
}

// Last resort for colour names typed by hand or from older data.
const FALLBACK: [RegExp, string][] = [
  [/orange|coral/i, '#E2793A'],
  [/deep blue|blue titanium|midnight blue|navy|pacific/i, '#34425C'],
  [/ultramarine/i, '#7F90EE'],
  [/mist|sky|light blue|sierra|glacier/i, '#A9C0DA'],
  [/\bblue\b/i, '#7E9FC4'],
  [/teal/i, '#8CC3C0'],
  [/deep purple/i, '#594C66'],
  [/lavender|purple|violet/i, '#B9AEDD'],
  [/sage|green|alpine|mint/i, '#AFC3A6'],
  [/pink|rose/i, '#F0C2CC'],
  [/yellow/i, '#F1E19C'],
  [/burgundy|wine|cherry/i, '#6B2233'],
  [/red/i, '#B8232F'],
  [/desert/i, '#C7A887'],
  [/natural|titanium gr[ae]y|titanium/i, '#BDB6AB'],
  [/light gold|gold|starlight|cream/i, '#E9D9B8'],
  [/cloud white|white|silver/i, '#E8E8E6'],
  [/gr[ae]y/i, '#8E9196'],
  [/space black|black|midnight|graphite|space gr[ae]y/i, '#2C2F34'],
];

/**
 * A finish's colour. `colour` may be a finish name or a whole product name
 * ("iPhone 15 Pro 128GB Blue Titanium"); `model` narrows the search.
 */
export function colourHex(colour: string | null | undefined, model?: string | null): string {
  if (!colour) return '#9AA4B0';
  const c = norm(colour);
  const m = findModel(model ?? colour);
  const exact = m?.colours.find((x) => norm(x.name) === c);
  if (exact) return exact.hex;
  // A product name: the longest finish name it contains.
  const inName = m?.colours.filter((x) => c.includes(norm(x.name))).sort((a, b) => b.name.length - a.name.length)[0];
  if (inName) return inName.hex;
  for (const [re, hex] of FALLBACK) if (re.test(colour)) return hex;
  return '#9AA4B0';
}

/** Light finishes need a darker outline and a dark check mark. */
export function isLightHex(hex: string) {
  const [r, g, b] = hex.match(/\w\w/g)!.map((x) => parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 180;
}
