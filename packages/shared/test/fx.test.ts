import { describe, expect, it } from 'vitest';
import { formatThb, parseBcelThb, thbFor } from '../src';

// The THB row as BCEL's exchange-rate page has it (December 2026), trimmed.
const PAGE = `
  <label class=""><strong>ປະຈໍາວັນທີ: 2026-12-18</strong></label>
  <tr>
    <td data-title="ລະຫັດສະກຸນເງິນ" align="left">USD 1-20 </td>
    <td data-title="NOTE" align="right" >22,409</td><td data-title="BILL" align="right" >22,410</td>
    <td data-title="EFT" align="right" >22,412</td><td data-title="ອັດຕາຂາຍ" align="right" >22,729</td>
  </tr>
  <tr>
    <td data-title="ປະເພດສະກຸນເງິນ" align="left">Thai Baht</td>
    <td data-title="ປະເທດ" align="left"><img src="resources/imgs/flag/THB.png" class="ccy-logo"/></td>
    <td data-title="ລະຫັດສະກຸນເງິນ" align="left">THB </td>
    <td data-title="NOTE" align="right" >665.63</td>
    <td data-title="BILL" align="right" >665.63</td>
    <td data-title="EFT" align="right" >665.68</td>
    <td data-title="ອັດຕາຂາຍ" align="right" >678.91</td>
  </tr>`;

describe('BCEL page', () => {
  it('reads the THB selling and buying rates and the date', () => {
    expect(parseBcelThb(PAGE)).toEqual({ date: '2026-12-18', sell: 678.91, buy_note: 665.63, buy_eft: 665.68 });
  });
  it('gives up when the page changed shape', () => {
    expect(parseBcelThb('<html>maintenance</html>')).toBeNull();
    expect(parseBcelThb(PAGE.replace('678.91', '6.79'))).toBeNull(); // not a kip-per-baht number
    expect(parseBcelThb(PAGE.replace('678.91', '600.00'))).toBeNull(); // buying above selling: columns moved
  });
});

describe('baht payment', () => {
  it('rounds up to a whole baht at the shop rate', () => {
    // BCEL 678.91 − 10 = 668.91: the buyer pays more baht than at the BCEL rate.
    expect(thbFor(20_000_000, 668.91)).toBe(29_900); // 29,899.39… → 29,900
    expect(thbFor(20_000_000, 678.91)).toBe(29_459); // 29,458.99… → 29,459
    expect(thbFor(66_891, 668.91)).toBe(100); // exactly 100 baht stays 100
    expect(thbFor(0, 668.91)).toBe(0);
  });
  it('formats baht', () => {
    expect(formatThb(29_900)).toBe('฿ 29,900');
  });
});
