import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { errorText, laoError } from '../src';

const root = new URL('../../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const missing = (list: string[]) => [...new Set(list)].filter((m) => !/[\u0e80-\u0eff]/.test(laoError(m) ?? ''));

describe('errors in Lao', () => {
  it('has every message of the database', () => {
    const sql = readdirSync(new URL('supabase/migrations/', root)).map((f) => read(`supabase/migrations/${f}`)).join('\n');
    const found = [...sql.matchAll(/raise exception\s+'((?:[^']|'')*)'/gi)]
      .map((m) => m[1].replace(/''/g, "'").replace(/%%/g, '\0').replace(/%/g, 'X1').replace(/\0/g, '%'));
    expect(found.length).toBeGreaterThan(100);
    expect(missing(found)).toEqual([]);
  });
  it('has every message of the API', () => {
    const api = read('apps/api/src/index.ts');
    const q = `(?:'((?:[^'\\\\]|\\\\.)*)'|"([^"]*)")`;
    const found = [`bad\\(${q}`, `error: ${q}`, `return ${q};`]
      .flatMap((p) => [...api.matchAll(new RegExp(p, 'g'))]).map((m) => m[1] ?? m[2]).filter((m) => m.includes(' '));
    expect(found.length).toBeGreaterThan(80);
    expect(missing(found)).toEqual([]);
  });
  it('fills in the values, and names states in Lao', () => {
    expect(errorText('no phone with IMEI 490154203237518 in your branch', 'lo')).toBe('ບໍ່ພົບໂທລະສັບ IMEI 490154203237518 ໃນສາຂາຂອງທ່ານ');
    expect(errorText('only 2 left of Anker 20W (USB-C)', 'lo')).toBe('Anker 20W (USB-C) ເຫຼືອພຽງ 2');
    expect(errorText('a phone cannot go from sold to in_stock', 'lo')).toBe('ປ່ຽນສະຖານະໂທລະສັບຈາກ “ຂາຍແລ້ວ” ເປັນ “ໃນສາງ” ບໍ່ໄດ້');
    expect(errorText('the warranty is 0 to 3650 days', 'lo')).toContain('3650');
  });
  it('explains the unknown, and leaves Lao and English alone', () => {
    expect(errorText('kaboom', 'lo')).toMatch(/^[\u0e80-\u0eff].*\(kaboom\)$/);
    expect(errorText('Load failed', 'lo')).toContain('ອິນເຕີເນັດ');
    expect(errorText('ບໍ່ມີ', 'lo')).toBe('ບໍ່ມີ');
    expect(errorText('bill not found', 'en')).toBe('bill not found');
  });
});
