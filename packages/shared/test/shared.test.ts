import { describe, expect, it } from 'vitest';
import {
  canMove, findDistrict, findProvince, isCodLate, isValidImei, landedCosts, formatKip, placeLabel, DEVICE_STATUSES, DEVICE_TRANSITIONS, PROVINCES, TEXT,
} from '../src';

describe('IMEI', () => {
  it('accepts a valid IMEI and rejects a wrong check digit', () => {
    expect(isValidImei('490154203237518')).toBe(true);
    expect(isValidImei('4901 5420 3237 518')).toBe(true);
    expect(isValidImei('490154203237519')).toBe(false);
    expect(isValidImei('12345')).toBe(false);
  });
});

describe('lifecycle', () => {
  it('only allows listed moves', () => {
    expect(canMove('in_stock', 'sold')).toBe(true);
    expect(canMove('incoming', 'sold')).toBe(false);
    expect(canMove('sold', 'in_stock')).toBe(false);
  });
  it('every target is a real status', () => {
    for (const s of DEVICE_STATUSES) for (const to of DEVICE_TRANSITIONS[s]) expect(DEVICE_STATUSES).toContain(to);
  });
});

describe('COD', () => {
  it('is late one day after received by buyer', () => {
    const received = new Date('2026-12-17T10:00:00+07:00');
    expect(isCodLate(received, new Date('2026-12-18T09:59:00+07:00'))).toBe(false);
    expect(isCodLate(received, new Date('2026-12-18T10:00:00+07:00'))).toBe(true);
  });
});

describe('money', () => {
  it('splits shipping by unit price and adds up exactly', () => {
    const costs = landedCosts([30000, 20000, 20000], 700, 680); // THB, rate 680 kip
    expect(costs.reduce((a, b) => a + b, 0)).toBe(Math.round((70000 + 700) * 680));
    expect(costs[0]).toBe(Math.round((30000 + 300) * 680));
  });
  it('formats kip', () => {
    expect(formatKip(18400000)).toBe('₭ 18,400,000');
    expect(formatKip(18400000, true)).toBe('₭ 18.4M');
    expect(formatKip(612000000, true)).toBe('₭ 612M');
  });
});

describe('text', () => {
  it('has every key in Lao and English', () => {
    expect(Object.keys(TEXT.lo).sort()).toEqual(Object.keys(TEXT.en).sort());
  });
});

describe('Laos places', () => {
  it('has 18 provinces and 148 districts, each named in Lao and English', () => {
    expect(PROVINCES).toHaveLength(18);
    expect(PROVINCES.reduce((n, p) => n + p.districts.length, 0)).toBe(148);
    for (const p of PROVINCES) {
      expect(p.en && p.lo).toBeTruthy();
      expect(new Set(p.districts.map((d) => d.lo)).size).toBe(p.districts.length);
      for (const d of p.districts) expect(d.code.startsWith(`${p.code}-`) && d.en && d.lo && !d.lo.startsWith('ເມືອງ')).toBeTruthy();
    }
    expect(new Set(PROVINCES.map((p) => p.lo)).size).toBe(18);
  });
  it('finds a district only inside its own province', () => {
    const cap = findProvince('ນະຄອນຫຼວງວຽງຈັນ');
    expect(cap?.en).toBe('Vientiane Capital');
    expect(findProvince('champasak')?.lo).toBe('ຈຳປາສັກ');
    expect(findDistrict(cap, 'Xaysetha')?.lo).toBe('ໄຊເສດຖາ');
    expect(findDistrict(cap, 'Pakse')).toBeUndefined();
    // Same name, two provinces.
    expect(findDistrict(findProvince('Luang Prabang'), 'ໂພນທອງ')?.code).toBe('06-12');
    expect(findDistrict(findProvince('Champasak'), 'ໂພນທອງ')?.code).toBe('16-06');
  });
  it('labels a place in the reader\'s language', () => {
    expect(placeLabel('ນະຄອນຫຼວງວຽງຈັນ', 'ໄຊເສດຖາ', 'en')).toBe('Xaysetha, Vientiane Capital');
    expect(placeLabel('ນະຄອນຫຼວງວຽງຈັນ', 'ໄຊເສດຖາ', 'lo')).toBe('ໄຊເສດຖາ, ນະຄອນຫຼວງວຽງຈັນ');
    expect(placeLabel('Somewhere', null, 'en')).toBe('Somewhere');
  });
});
