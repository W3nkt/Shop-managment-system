// Provinces and districts of Laos (18 provinces, 148 districts), for delivery
// addresses. The database keeps the Lao name, as couriers write it; English is
// for showing it in English. Source: Wikipedia "Districts of Laos" and the Lao
// Wikipedia list of districts (checked December 2026).
export interface Place {
  code: string; // province "01", district "01-03"
  en: string;
  lo: string;
}
export interface Province extends Place {
  districts: Place[];
}

type Raw = [en: string, lo: string, districts: [en: string, lo: string][]];

const RAW: Raw[] = [
  ['Vientiane Capital', 'ນະຄອນຫຼວງວຽງຈັນ', [
    ['Chanthabuly', 'ຈັນທະບູລີ'], ['Sikhottabong', 'ສີໂຄດຕະບອງ'], ['Xaysetha', 'ໄຊເສດຖາ'], ['Sisattanak', 'ສີສັດຕະນາກ'],
    ['Naxaithong', 'ນາຊາຍທອງ'], ['Xaythany', 'ໄຊທານີ'], ['Hadxayfong', 'ຫາດຊາຍຟອງ'], ['Sangthong', 'ສັງທອງ'], ['Pak Ngum', 'ປາກງື່ມ'],
  ]],
  ['Phongsaly', 'ຜົ້ງສາລີ', [
    ['Phongsaly', 'ຜົ້ງສາລີ'], ['Mai', 'ໃໝ່'], ['Khoua', 'ຂວາ'], ['Samphan', 'ສຳພັນ'], ['Boun Neua', 'ບຸນເໜືອ'],
    ['Yot Ou', 'ຍອດອູ'], ['Boun Tai', 'ບຸນໃຕ້'],
  ]],
  ['Luang Namtha', 'ຫຼວງນໍ້າທາ', [
    ['Namtha', 'ຫຼວງນໍ້າທາ'], ['Sing', 'ສີງ'], ['Long', 'ລອງ'], ['Viengphoukha', 'ວຽງພູຄາ'], ['Nale', 'ນາແລ'],
  ]],
  ['Oudomxay', 'ອຸດົມໄຊ', [
    ['Xay', 'ໄຊ'], ['La', 'ຫຼາ'], ['Namor', 'ນາໝໍ້'], ['Nga', 'ງາ'], ['Beng', 'ແບ່ງ'], ['Houn', 'ຮຸນ'], ['Pakbeng', 'ປາກແບ່ງ'],
  ]],
  ['Bokeo', 'ບໍ່ແກ້ວ', [
    ['Houayxay', 'ຫ້ວຍຊາຍ'], ['Tonpheung', 'ຕົ້ນເຜິ້ງ'], ['Meung', 'ເມິງ'], ['Pha Oudom', 'ຜາອຸດົມ'], ['Paktha', 'ປາກທາ'],
  ]],
  ['Luang Prabang', 'ຫຼວງພະບາງ', [
    ['Luang Prabang', 'ຫຼວງພະບາງ'], ['Xiengngeun', 'ຊຽງເງິນ'], ['Nan', 'ນານ'], ['Pak Ou', 'ປາກອູ'], ['Nambak', 'ນ້ຳບາກ'],
    ['Ngoy', 'ງອຍ'], ['Pakseng', 'ປາກແຊງ'], ['Phonxay', 'ໂພນໄຊ'], ['Chomphet', 'ຈອມເພັດ'], ['Viengkham', 'ວຽງຄຳ'],
    ['Phoukhoun', 'ພູຄູນ'], ['Phonthong', 'ໂພນທອງ'],
  ]],
  ['Houaphanh', 'ຫົວພັນ', [
    ['Xam Neua', 'ຊຳເໜືອ'], ['Xiengkhor', 'ຊຽງຄໍ້'], ['Hiam', 'ຮ້ຽມ'], ['Viengxay', 'ວຽງໄຊ'], ['Houameuang', 'ຫົວເມືອງ'],
    ['Xamtay', 'ຊຳໃຕ້'], ['Sopbao', 'ສົບເບົາ'], ['Et', 'ແອດ'], ['Kuan', 'ກວັນ'], ['Xon', 'ຊ່ອນ'],
  ]],
  ['Xayaboury', 'ໄຊຍະບູລີ', [
    ['Xayaboury', 'ໄຊຍະບູລີ'], ['Khop', 'ຄອບ'], ['Hongsa', 'ຫົງສາ'], ['Ngeun', 'ເງິນ'], ['Xienghone', 'ຊຽງຮ່ອນ'],
    ['Phiang', 'ພຽງ'], ['Paklai', 'ປາກລາຍ'], ['Kenthao', 'ແກ່ນທ້າວ'], ['Botene', 'ບໍ່ແຕນ'], ['Thongmixay', 'ທົ່ງມີໄຊ'],
    ['Xaysathan', 'ໄຊສະຖານ'],
  ]],
  ['Xiengkhouang', 'ຊຽງຂວາງ', [
    ['Pek', 'ແປກ'], ['Kham', 'ຄຳ'], ['Nonghet', 'ໜອງແຮດ'], ['Khoun', 'ຄູນ'], ['Mok May', 'ໝອກໃໝ່'], ['Phoukout', 'ພູກູດ'],
    ['Phaxay', 'ຜາໄຊ'],
  ]],
  ['Vientiane Province', 'ແຂວງວຽງຈັນ', [
    ['Phonhong', 'ໂພນໂຮງ'], ['Thoulakhom', 'ທຸລະຄົມ'], ['Keo Oudom', 'ແກ້ວອຸດົມ'], ['Kasy', 'ກາສີ'], ['Vangvieng', 'ວັງວຽງ'],
    ['Feuang', 'ເຟືອງ'], ['Xanakham', 'ຊະນະຄາມ'], ['Mad', 'ແມດ'], ['Viengkham', 'ວຽງຄຳ'], ['Hinheup', 'ຫີນເຫີບ'], ['Meun', 'ໝື່ນ'],
  ]],
  ['Bolikhamxay', 'ບໍລິຄຳໄຊ', [
    ['Pakxan', 'ປາກຊັນ'], ['Thaphabat', 'ທ່າພະບາດ'], ['Pakkading', 'ປາກກະດິງ'], ['Bolikhan', 'ບໍລິຄັນ'], ['Khamkeut', 'ຄຳເກີດ'],
    ['Viengthong', 'ວຽງທອງ'], ['Xaychamphon', 'ໄຊຈຳພອນ'],
  ]],
  ['Khammouane', 'ຄຳມ່ວນ', [
    ['Thakhek', 'ທ່າແຂກ'], ['Mahaxay', 'ມະຫາໄຊ'], ['Nongbok', 'ໜອງບົກ'], ['Hinboun', 'ຫີນບູນ'], ['Yommalath', 'ຍົມມະລາດ'],
    ['Boualapha', 'ບົວລະພາ'], ['Nakai', 'ນາກາຍ'], ['Xebangfai', 'ເຊບັ້ງໄຟ'], ['Xaybouathong', 'ໄຊບົວທອງ'], ['Khounkham', 'ຄູນຄຳ'],
  ]],
  ['Savannakhet', 'ສະຫວັນນະເຂດ', [
    ['Kaysone Phomvihane', 'ໄກສອນ ພົມວິຫານ'], ['Outhoumphone', 'ອຸທຸມພອນ'], ['Atsaphangthong', 'ອາດສະພັງທອງ'], ['Phin', 'ພີນ'],
    ['Xepon', 'ເຊໂປນ'], ['Nong', 'ນອງ'], ['Thapangthong', 'ທ່າປາງທອງ'], ['Songkhon', 'ສອງຄອນ'], ['Champhone', 'ຈຳພອນ'],
    ['Xonbuly', 'ຊົນນະບູລີ'], ['Xaybuly', 'ໄຊບູລີ'], ['Vilabuly', 'ວີລະບູລີ'], ['Atsaphone', 'ອາດສະພອນ'], ['Xayphouthong', 'ໄຊພູທອງ'],
    ['Phalanxay', 'ພະລານໄຊ'],
  ]],
  ['Salavan', 'ສາລະວັນ', [
    ['Salavan', 'ສາລະວັນ'], ['Ta Oy', 'ຕະໂອ້ຍ'], ['Toumlan', 'ຕຸ້ມລານ'], ['Lakhonepheng', 'ລະຄອນເພັງ'], ['Vapy', 'ວາປີ'],
    ['Khongxedone', 'ຄົງເຊໂດນ'], ['Lao Ngam', 'ເລົ່າງາມ'], ['Samouay', 'ສະມ້ວຍ'],
  ]],
  ['Sekong', 'ເຊກອງ', [
    ['Lamam', 'ລະມາມ'], ['Kaleum', 'ກະເລິມ'], ['Dakcheung', 'ດາກຈຶງ'], ['Thateng', 'ທ່າແຕງ'],
  ]],
  ['Champasak', 'ຈຳປາສັກ', [
    ['Pakse', 'ປາກເຊ'], ['Sanasomboun', 'ຊະນະສົມບູນ'], ['Bachiangchaleunsouk', 'ບາຈຽງຈະເລີນສຸກ'], ['Paksong', 'ປາກຊ່ອງ'],
    ['Pathoumphone', 'ປະທຸມພອນ'], ['Phonthong', 'ໂພນທອງ'], ['Champasak', 'ຈຳປາສັກ'], ['Soukhouma', 'ສຸຂຸມາ'],
    ['Mounlapamok', 'ມູນລະປະໂມກ'], ['Khong', 'ໂຂງ'],
  ]],
  ['Attapeu', 'ອັດຕະປື', [
    ['Xaysetha', 'ໄຊເສດຖາ'], ['Samakkhixay', 'ສາມັກຄີໄຊ'], ['Sanamxay', 'ສະໜາມໄຊ'], ['Sanxay', 'ສານໄຊ'], ['Phouvong', 'ພູວົງ'],
  ]],
  ['Xaysomboun', 'ໄຊສົມບູນ', [
    ['Anouvong', 'ອະນຸວົງ'], ['Longchaeng', 'ລ້ອງແຈ້ງ'], ['Longxan', 'ລ້ອງຊານ'], ['Hom', 'ຮົ່ມ'], ['Thathom', 'ທ່າໂທມ'],
  ]],
];

const pad = (n: number) => String(n).padStart(2, '0');

export const PROVINCES: Province[] = RAW.map(([en, lo, ds], i) => ({
  code: pad(i + 1),
  en,
  lo,
  districts: ds.map(([den, dlo], j) => ({ code: `${pad(i + 1)}-${pad(j + 1)}`, en: den, lo: dlo })),
}));

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A province by its Lao or English name, or its code. */
export function findProvince(name: string | null | undefined): Province | undefined {
  if (!name) return undefined;
  return PROVINCES.find((p) => p.code === name || same(p.lo, name) || same(p.en, name));
}

/** A district of a province by its Lao or English name, or its code. */
export function findDistrict(province: Province | undefined, name: string | null | undefined): Place | undefined {
  if (!province || !name) return undefined;
  return province.districts.find((d) => d.code === name || same(d.lo, name) || same(d.en, name));
}

/** "Xaysetha, Vientiane Capital" in the reader's language; unknown names are shown as written. */
export function placeLabel(province: string | null | undefined, district: string | null | undefined, lang: 'lo' | 'en'): string {
  const p = findProvince(province);
  const d = findDistrict(p, district);
  const name = (x: Place | undefined, raw: string | null | undefined) => (x ? (lang === 'lo' ? x.lo : x.en) : raw ?? '');
  return [name(d, district), name(p, province)].filter(Boolean).join(', ');
}
