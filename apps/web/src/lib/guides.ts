import type { Role, TextKey } from '@stock/shared';
import type { Tab } from './router';

// The in-app handbook: one guide per task, each shown to the roles that do it.
// A guide's steps are read in Settings → Handbook, and "Show me" walks through
// them on the real screens (components/Tour.tsx).
//
// Step text is Lao. {key} shows that screen label as a button chip, in the
// language in use, so a renamed button needs no change here; **x** is bold.
// A missing key shows as the raw {key}, so check new ones exist in i18n.ts.

/** What a step points at: a control or heading by its label, an input by its
 *  placeholder, or a CSS selector. `in` widens the hit to its closest container. */
export type Target = { key: TextKey; in?: string } | { ph: TextKey; in?: string } | { sel: string };

export interface Step {
  text: string;
  at?: Target;
  /** Open this screen first. */
  tab?: Tab;
  param?: string;
  /** Wait for the person to tap the target, then go on. */
  tap?: boolean;
  /** Only in these roles' handbooks. */
  roles?: Role[];
}

export type ChapterId = 'start' | 'overview' | 'stock' | 'sell' | 'cod' | 'manage';

export interface Guide {
  id: string;
  chapter: ChapterId;
  title: string;
  intro?: string;
  roles: Role[];
  steps: Step[];
}

export interface Fix {
  problem: string;
  fix: string[];
  roles: Role[];
}

export const CHAPTERS: { id: ChapterId; title: string }[] = [
  { id: 'start', title: 'ເລີ່ມຕົ້ນ' },
  { id: 'overview', title: 'ພາບລວມ ແລະ ລາຍງານ' },
  { id: 'stock', title: 'ສາງສິນຄ້າ' },
  { id: 'sell', title: 'ການຂາຍ ແລະ ຫຼັງການຂາຍ' },
  { id: 'cod', title: 'COD ແລະ ການສົ່ງ' },
  { id: 'manage', title: 'ການຈັດການ' },
];

const ALL: Role[] = ['staff', 'branch_admin', 'super_admin'];
const ADMINS: Role[] = ['branch_admin', 'super_admin'];
const SUPER: Role[] = ['super_admin'];
const BRANCH: Role[] = ['branch_admin'];
const NOT_SUPER: Role[] = ['staff', 'branch_admin'];

const nav = (tab: Tab): Target => ({ sel: `.nav a[href="#/${tab}"], .tabbar a[href="#/${tab}"]` });
const picker: Target = { sel: '.topbar .branch-select, .topbar .branch-static, .sidebar .branch-select, .sidebar .branch-static' };
const imeiBox: Target = { ph: 'scanImeiOrBill', in: '.card' };
const sellButton: Target = { sel: '.sell-foot .btn.primary' };

export const GUIDES: Guide[] = [
  // ------------------------------------------------------------ start
  {
    id: 'layout', chapter: 'start', roles: ALL,
    title: 'ຮູ້ຈັກໜ້າຈໍ',
    intro: 'ລະບົບມີ 5 ໜ້າຫຼັກ. ໃນຄອມພິວເຕີ ເມນູຢູ່ເບື້ອງຊ້າຍ; ໃນໂທລະສັບ ເມນູຢູ່ແຖບລຸ່ມຂອງໜ້າຈໍ.',
    steps: [
      { tab: 'dashboard', at: nav('dashboard'), text: '{dashboard}: ຕົວເລກຂອງຮ້ານ ໃນມື້ນີ້ ຫຼື ຊ່ວງທີ່ເລືອກ.' },
      { at: nav('stock'), text: '{stock}: ໂທລະສັບທຸກເຄື່ອງ ແລະ ອຸປະກອນເສີມ. ຊອກໄດ້ຕາມລຸ້ນ ຫຼື IMEI.' },
      { at: nav('scan'), text: '{scan}: ສະແກນ ຫຼື ພິມ IMEI ເພື່ອຂາຍ, ກວດ, ຮັບຄືນ ຫຼື ກວດບິນ. ເປັນໜ້າທີ່ໃຊ້ຫຼາຍທີ່ສຸດ.' },
      { at: nav('cod'), text: '{cod}: ພັດສະດຸທີ່ກຳລັງສົ່ງ ແລະ ເງິນທີ່ຍັງລໍຖ້າຈາກບໍລິສັດຂົນສົ່ງ.' },
      { at: nav('settings'), text: '{settings}: ບັນຊີຂອງທ່ານ, ການແຈ້ງເຕືອນ, ພາສາ ແລະ ຄູ່ມືນີ້.' },
      { at: picker, roles: NOT_SUPER, text: 'ຊື່ສາຂາຂອງທ່ານສະແດງຢູ່ບ່ອນນີ້. ທ່ານເຫັນສະເພາະຂໍ້ມູນຂອງສາຂານີ້.' },
      { at: picker, roles: SUPER, text: 'ເລືອກ {allBranches} ຫຼື ສາຂາດຽວ. ທຸກໜ້າຈະສະແດງຂໍ້ມູນຕາມສາຂາທີ່ເລືອກ.' },
      { at: { key: 'toggleTheme' }, text: 'ປຸ່ມນີ້ສະຫຼັບໂໝດແຈ້ງ ແລະ ມືດ. ປຸ່ມທາງຂ້າງປ່ຽນພາສາ ລາວ / English.' },
    ],
  },
  {
    id: 'signin', chapter: 'start', roles: ALL,
    title: 'ເຂົ້າສູ່ລະບົບ ແລະ ອອກຈາກລະບົບ',
    intro: 'ລະບົບບໍ່ມີລະຫັດຜ່ານ: ທຸກຄັ້ງທີ່ເຂົ້າ, ລະບົບສົ່ງລະຫັດ 6 ຕົວເລກໄປທີ່ອີເມວຂອງທ່ານ.',
    steps: [
      { text: 'ເປີດ **touvangshop.com**. ໃສ່ {email} ທີ່ໄດ້ຮັບຄຳເຊີນ ແລ້ວແຕະ {sendCode}.' },
      { text: 'ຖ້າມີກ່ອງກວດວ່າທ່ານບໍ່ແມ່ນໂປຣແກຣມອັດຕະໂນມັດ, ລໍຖ້າໃຫ້ມັນຂຶ້ນເຄື່ອງໝາຍຖືກກ່ອນ.' },
      { text: 'ເປີດອີເມວຈາກ Touvang Shop, ໃສ່ລະຫັດ 6 ຕົວເລກ ແລ້ວແຕະ {verify}. ລະຫັດໃຊ້ໄດ້ 10 ນາທີ.' },
      { roles: SUPER, text: 'ຜູ້ດູແລສູງສຸດ ຕ້ອງຢືນຢັນ 2 ຂັ້ນຕອນ: ເທື່ອທຳອິດ ສະແກນ QR ໂຄດດ້ວຍແອັບຢືນຢັນ (ເຊັ່ນ Google Authenticator), ແລ້ວໃສ່ລະຫັດ 6 ຕົວເລກຈາກແອັບ. ເທື່ອຕໍ່ໄປ ໃສ່ລະຫັດຈາກແອັບທຸກຄັ້ງທີ່ເຂົ້າ.' },
      { tab: 'settings', at: { key: 'signOut' }, text: 'ອອກຈາກລະບົບ: {settings} → {signOut}. ໃຊ້ໂທລະສັບຮ່ວມກັບຄົນອື່ນ ຕ້ອງອອກທຸກຄັ້ງ.' },
    ],
  },
  {
    id: 'install', chapter: 'start', roles: ALL,
    title: 'ຕິດຕັ້ງແອັບໃສ່ໜ້າຈໍຫຼັກ',
    intro: 'ຕິດຕັ້ງແລ້ວ ເປີດໄດ້ໄວຄືແອັບ ແລະ ຮັບການແຈ້ງເຕືອນໄດ້ (iPhone ຕ້ອງຕິດຕັ້ງກ່ອນຈຶ່ງຮັບແຈ້ງເຕືອນໄດ້).',
    steps: [
      { text: '**Android (Chrome):** ເປີດ touvangshop.com, ແຕະ ⋮ ມຸມຂວາເທິງ, ແລ້ວແຕະ **ຕິດຕັ້ງແອັບ** ຫຼື **ເພີ່ມໃສ່ໜ້າຈໍຫຼັກ**.' },
      { text: '**iPhone (Safari):** ເປີດ touvangshop.com, ແຕະປຸ່ມ **ແບ່ງປັນ** (Share) ລຸ່ມໜ້າຈໍ, ເລື່ອນລົງ ແລ້ວແຕະ **ເພີ່ມໃສ່ໜ້າຈໍຫຼັກ** (Add to Home Screen).' },
      { text: '**ຄອມພິວເຕີ (Chrome ຫຼື Edge):** ແຕະໄອຄອນຕິດຕັ້ງ ທາງຂວາຂອງແຖບທີ່ຢູ່ເວັບ.' },
      { text: 'ເປີດແອັບຈາກໄອຄອນ Touvang Shop. ຖ້າເຄີຍຕິດຕັ້ງຈາກທີ່ຢູ່ເກົ່າ shop.jongkalab.com, ລຶບອັນເກົ່າອອກ ແລ້ວຕິດຕັ້ງໃໝ່ຈາກ touvangshop.com.' },
    ],
  },
  {
    id: 'push', chapter: 'start', roles: ALL,
    title: 'ເປີດການແຈ້ງເຕືອນ',
    steps: [
      { tab: 'settings', at: { key: 'notifications', in: '.card' }, roles: NOT_SUPER, text: 'ບັດ {notifications} ຢູ່ໃນ {settings}. ທ່ານຈະໄດ້ຮັບແຈ້ງເຕືອນເມື່ອພັດສະດຸຂອງສາຂາທ່ານຊ້າ.' },
      { tab: 'settings', at: { key: 'notifications', in: '.card' }, roles: SUPER, text: 'ບັດ {notifications} ຢູ່ໃນ {settings}. ທ່ານຈະໄດ້ຮັບແຈ້ງເຕືອນພັດສະດຸຊ້າຂອງທຸກສາຂາ.' },
      { at: { key: 'notifTurnOn' }, tap: true, text: 'ແຕະ {notifTurnOn}, ແລ້ວແຕະ **ອະນຸຍາດ** (Allow) ເມື່ອເບຣົາເຊີຖາມ.' },
      { at: { key: 'notifTest' }, text: 'ແຕະ {notifTest} ເພື່ອກວດວ່າໄດ້ຮັບແທ້. ເປີດໃນທຸກເຄື່ອງທີ່ໃຊ້ເຮັດວຽກ.' },
    ],
  },

  // ------------------------------------------------------------ overview
  {
    id: 'dashboard', chapter: 'overview', roles: ALL,
    title: 'ອ່ານໜ້າພາບລວມ',
    steps: [
      { tab: 'dashboard', at: { sel: '.period-seg' }, text: 'ເລືອກຊ່ວງເວລາ: {today}, {d7}, {month}, {year} ຫຼື {customPeriod}. ທຸກຕົວເລກໃນໜ້ານີ້ປ່ຽນຕາມ.' },
      { at: { key: 'revenue', in: '.stat' }, roles: ADMINS, text: '{revenue}: ເງິນຂາຍທັງໝົດໃນຊ່ວງນີ້, ທຽບກັບຊ່ວງກ່ອນ. ນັບເຂົ້າລາຍຮັບ ແລະ ກຳໄລ ທັນທີທີ່ຮ້ານໄດ້ເງິນ: ຂາຍໜ້າຮ້ານ ແລະ ອອນລາຍທີ່ໂອນຄົບ ນັບທັນທີ. ມັດຈຳນັບທັນທີ, ສ່ວນ COD ນັບໃນມື້ທີ່ບັນທຶກເງິນໂອນຈາກຂົນສົ່ງ (ສຳເລັດ). ແຕະເພື່ອເບິ່ງລາຍລະອຽດແຕ່ລະບິນ.' },
      { at: { key: 'profit', in: '.stat' }, roles: SUPER, text: '{profit}: ລາຍຮັບ ລົບ ຕົ້ນທຶນ, ພ້ອມອັດຕາກຳໄລ ແລະ ກຳໄລຈາກອັດຕາບາດ. ແຕະເພື່ອເບິ່ງກຳໄລຂອງແຕ່ລະເຄື່ອງ.' },
      { at: { key: 'soldTile', in: '.stat' }, text: '{soldTile}: ຈຳນວນໂທລະສັບທີ່ຂາຍໄດ້ໃນຊ່ວງນີ້. ແຕະເພື່ອເບິ່ງລາຍການໃນໜ້າ {cod}.' },
      { at: { key: 'lateParcels', in: '.stat' }, text: '{lateParcels}: ພັດສະດຸທີ່ລູກຄ້າໄດ້ຮັບແລ້ວເກີນ 2 ມື້ (48 ຊົ່ວໂມງ) ແຕ່ຍັງບໍ່ໄດ້ບັນທຶກເງິນ. ຄວນເປັນ 0 ສະເໝີ.' },
      { at: { key: 'readyToSell', in: '.stat' }, text: '{readyToSell}: ເຄື່ອງທີ່ພ້ອມຂາຍຕອນນີ້. ແຕະເພື່ອໄປ {stock}.' },
      { at: { key: 'phonesInStock', in: '.card' }, roles: SUPER, text: '{phonesInStock}: ຈຳນວນເຄື່ອງ ແລະ {stockValue} ຕາມຕົ້ນທຶນ.' },
      { at: { key: 'phonesInStock', in: '.card' }, roles: NOT_SUPER, text: '{phonesInStock}: ຈຳນວນເຄື່ອງໃນສາງ ຕາມສະຖານະ.' },
      { at: { key: 'bestSellers', in: '.card' }, text: '{bestSellers}: ລຸ້ນທີ່ຂາຍດີທີ່ສຸດໃນຊ່ວງນີ້.' },
      { text: 'ລາຍການຂາຍທັງໝົດຢູ່ໃນໜ້າ {cod}: ແຕະກ່ອງ {salesLog}.' },
    ],
  },
  {
    id: 'compare', chapter: 'overview', roles: SUPER,
    title: 'ປຽບທຽບສາຂາ',
    steps: [
      { tab: 'dashboard', at: picker, text: 'ເລືອກ {allBranches} ກ່ອນ. ການປຽບທຽບສະແດງສະເພາະເມື່ອເບິ່ງທຸກສາຂາ.' },
      { at: { key: 'byBranch', in: '.card' }, text: 'ບັດ {byBranch}: ແຕະປຸ່ມເພື່ອເລືອກຕົວເລກທີ່ຈະທຽບ ເຊັ່ນ ກຳໄລ, ເຄື່ອງທີ່ຂາຍ, ພ້ອມຂາຍ ຫຼື ເງິນ COD ທີ່ລໍຖ້າ.' },
      { at: { key: 'compareBranches' }, tap: true, text: 'ແຕະ {compareBranches} ເພື່ອເບິ່ງລະອຽດ.' },
      { at: { key: 'rankBy', in: '.card' }, text: '{rankBy} ລາຍຮັບ, ກຳໄລ ຫຼື ຈຳນວນເຄື່ອງ. ແຕ່ລະສາຂາສະແດງສ່ວນແບ່ງຂອງທັງໝົດ ແລະ ການທຽບກັບຊ່ວງກ່ອນ.' },
      { at: { key: 'everyNumber', in: '.card' }, text: '{everyNumber}: ແຕະຫົວຖັນເພື່ອລຽງ. ສີຂຽວແມ່ນສາຂາດີທີ່ສຸດ, ສີສົ້ມຄວນກວດເບິ່ງ.' },
      { at: { key: 'topSellers', in: '.card' }, text: '{topSellers}: ພະນັກງານທຸກສາຂາ ລຽງຕາມລາຍຮັບ.' },
      { at: { key: 'stockBalance', in: '.card' }, text: '{stockBalance}: ເຄື່ອງພ້ອມຂາຍພໍຂາຍໄດ້ຈັກມື້. ເປົ້າໝາຍປະມານ 30 ມື້. ສາຂາທີ່ເກີນ 60 ມື້ ມີເຄື່ອງຄ້າງຫຼາຍ: ແຕະ {movePhones} ເພື່ອຍ້າຍໄປສາຂາທີ່ຂາຍໄວກວ່າ.' },
    ],
  },

  // ------------------------------------------------------------ stock
  {
    id: 'find', chapter: 'stock', roles: ALL,
    title: 'ຊອກຫາເຄື່ອງໃນສາງ',
    steps: [
      { tab: 'stock', at: { ph: 'search' }, text: 'ພິມຊື່ລຸ້ນ ເຊັ່ນ 15 Pro, ຫຼື ບາງສ່ວນຂອງ IMEI.' },
      { at: { key: 'scanCode' }, text: 'ຫຼື ແຕະ {scan} ແລ້ວສ່ອງກ້ອງໃສ່ບາໂຄດ IMEI ເທິງກ່ອງ.' },
      { at: { sel: '.stats' }, text: 'ແຕະຕົວເລກເພື່ອກັ່ນຕອງ: {readyToSell}, {reserved}, {delivering} ຫຼື {issues}.' },
      { at: { key: 'byModel' }, text: 'ສະແດງ {byModel} ຫຼື {byPhone}. ປຸ່ມ {sortBy} ປ່ຽນການຮຽງ ເຊັ່ນ {sortOldest} ເພື່ອເຫັນເຄື່ອງທີ່ຄ້າງດົນ.' },
      { at: { sel: '.model-card' }, roles: NOT_SUPER, text: 'ແຕະບັດລຸ້ນ ເພື່ອເບິ່ງທຸກເຄື່ອງຂອງລຸ້ນນັ້ນ. ແຕະເຄື່ອງໃດໜຶ່ງ ເພື່ອເປີດໃນ {scan}.' },
      { at: { sel: '.model-card' }, roles: SUPER, text: 'ບັດລຸ້ນສະແດງຈຳນວນ, {avgCost} ແລະ ຈຳນວນຕາມສາຂາ (ເມື່ອເລືອກ {allBranches}). ແຕະເພື່ອເບິ່ງທຸກເຄື່ອງ.' },
    ],
  },
  {
    id: 'intake', chapter: 'stock', roles: ALL,
    title: 'ກວດຮັບເຄື່ອງລີເຟີ ແລະ ເຄື່ອງເດີມ',
    intro: 'ເຄື່ອງລີເຟີ ແລະ ເຄື່ອງເດີມ ຕ້ອງກວດກ່ອນວາງຂາຍ. ເຄື່ອງໃໝ່ຊີນບໍ່ຕ້ອງກວດ.',
    steps: [
      { tab: 'scan', at: imeiBox, text: 'ສະແກນ ຫຼື ພິມ IMEI ຂອງເຄື່ອງທີ່ມີສະຖານະ {st_intake}, ແລ້ວແຕະ {find}.' },
      { at: { key: 'st_intake', in: 'form' }, text: 'ກວດເຄື່ອງ ແລ້ວໝາຍ {icloudOff} ແລະ {notBlacklisted}. ໃສ່ {battery} ແລະ ເລືອກ {grade}.' },
      { at: { key: 'st_intake', in: 'form' }, text: 'ແຕະ {save}. ຜ່ານທັງສອງຂໍ້ ເຄື່ອງຈະເປັນ {st_in_stock}; ບໍ່ຜ່ານ ເຄື່ອງຈະຖືກ {st_quarantine} ແລະ ຂາຍບໍ່ໄດ້.' },
    ],
  },
  {
    id: 'incoming', chapter: 'stock', roles: ADMINS,
    title: 'ຢືນຢັນຮັບສິນຄ້າທີ່ສົ່ງມາ',
    intro: 'ເຈົ້າຂອງຮ້ານສົ່ງສິນຄ້າໄປສາຂາ. ສາຂາຢືນຢັນເມື່ອມາຮອດແທ້, ຈຶ່ງວາງຂາຍໄດ້.',
    steps: [
      { tab: 'stock', at: { key: 'incomingStock' }, tap: true, roles: BRANCH, text: 'ແຕະ {incomingStock}. ຕົວເລກສີສົ້ມແມ່ນຈຳນວນທີ່ລໍຖ້າ.' },
      { tab: 'stock', at: { key: 'toConfirm' }, tap: true, roles: SUPER, text: 'ແຕະ {toConfirm} (ສະແດງເມື່ອມີສິນຄ້າລໍຖ້າ). ທ່ານເຫັນທຸກສາຂາ ແລະ ຢືນຢັນແທນສາຂາໄດ້.' },
      { tab: 'stock', param: 'incoming', at: { key: 'scanCode' }, text: 'ແຕະ {scan} ແລ້ວສະແກນ IMEI ຂອງແຕ່ລະເຄື່ອງທີ່ມາຮອດ. ເຄື່ອງທີ່ສະແກນຈະຖືກໝາຍ.' },
      { at: { key: 'tickAll' }, text: 'ຫຼື ແຕະ {tickAll} ເມື່ອນັບແລ້ວວ່າມາຮອດຄົບ.' },
      { at: { key: 'confirmReceived' }, text: 'ແຕະ {confirmReceived}. ເຄື່ອງໃໝ່ຊີນ ພ້ອມຂາຍທັນທີ; ເຄື່ອງລີເຟີ ແລະ ເຄື່ອງເດີມ ໄປທີ່ {st_intake}. ຢືນຢັນສະເພາະເຄື່ອງທີ່ຢູ່ໃນມືແທ້.' },
    ],
  },
  {
    id: 'prices', chapter: 'stock', roles: ADMINS,
    title: 'ແກ້ລາຄາຂາຍ',
    steps: [
      { tab: 'stock', at: { sel: '.model-card' }, tap: true, text: 'ແຕະບັດລຸ້ນທີ່ຈະແກ້ລາຄາ.' },
      { at: { key: 'pricesSection' }, tap: true, text: 'ແຕະ {pricesSection} ເພື່ອເປີດ.' },
      { at: { key: 'salePrice', in: '.field' }, text: 'ໃສ່ {salePrice} ໃໝ່. ພະນັກງານຂາຍໃນລາຄານີ້ ແລະ ຫຼຸດໄດ້ເຖິງ {floorPrice}.' },
      { at: { key: 'floorPrice', in: '.field' }, text: '{floorPrice}: ພະນັກງານຂາຍຕ່ຳກວ່ານີ້ບໍ່ໄດ້, ຮ້ານຈຶ່ງບໍ່ເສຍທຶນ.' },
      { at: { key: 'minStock', in: '.field' }, text: '{minStock}: ລະບົບເຕືອນເມື່ອລຸ້ນນີ້ເຫຼືອໜ້ອຍກວ່າຈຳນວນນີ້. ແລ້ວແຕະ {save}.' },
    ],
  },
  {
    id: 'status', chapter: 'stock', roles: ALL,
    title: 'ປ່ຽນສະຖານະເຄື່ອງ ແລະ ເບິ່ງປະຫວັດ',
    steps: [
      { tab: 'scan', at: imeiBox, text: 'ເປີດເຄື່ອງດ້ວຍ IMEI.' },
      { at: { key: 'status', in: '.card' }, text: 'ສ່ວນ {status}: ແຕະສະຖານະໃໝ່ ເຊັ່ນ ສົ່ງສ້ອມ, ສົ່ງຄືນຜູ້ສະໜອງ ຫຼື ກັບມາພ້ອມຂາຍ. ປຸ່ມທີ່ເຫັນຂຶ້ນກັບສະຖານະປັດຈຸບັນ ແລະ ໜ້າທີ່ຂອງທ່ານ.' },
      { at: { key: 'history', in: '.card' }, text: '{history}: ທຸກການປ່ຽນແປງຂອງເຄື່ອງນີ້ ພ້ອມວັນທີ ແລະ ໝາຍເຫດ.' },
    ],
  },
  {
    id: 'gadgets', chapter: 'stock', roles: ALL,
    title: 'ອຸປະກອນເສີມ',
    intro: 'ຟິມ, ເຄສ, ສາຍສາກ ແລະ ອື່ນໆ ນັບເປັນຈຳນວນ, ບໍ່ມີ IMEI.',
    steps: [
      { tab: 'stock', param: 'gadgets', at: { key: 'gadgetsTab' }, text: 'ໃນ {stock}, ແຕະ {gadgetsTab}.' },
      { at: { ph: 'gSearch' }, text: 'ຊອກດ້ວຍຊື່ ຫຼື ແຕະ {scan} ເພື່ອສະແກນບາໂຄດ.' },
      { at: { key: 'addGadgetStock' }, roles: SUPER, text: '{addGadgetStock}: ເພີ່ມອຸປະກອນເຂົ້າສາງ. ອຸປະກອນໃໝ່ ສ້າງໃນໜ້າດຽວກັນນັ້ນເລີຍ (ເບິ່ງຄູ່ມື ເພີ່ມສະຕັອກອຸປະກອນເສີມ).' },
      { at: { sel: '.g-tiles > *' }, tap: true, text: 'ແຕະອຸປະກອນ ເພື່ອເບິ່ງຈຳນວນ ແລະ ລາຄາ.' },
      { at: { key: 'sell' }, roles: ['staff'], text: 'ແຕະ {sell} ເພື່ອຂາຍອຸປະກອນນີ້.' },
      { at: { key: 'editGadget' }, roles: ADMINS, text: '{editGadget}: ປ່ຽນຊື່, ຮູບ ແລະ ລາຄາ. {gCount}: ໃຊ້ເມື່ອເສຍຫາຍ, ສູນຫາຍ ຫຼື ໃຊ້ເປັນຕົວໂຊ. ຂອງເສຍຫາຍ: ເປີດ {gBroken}, ເງິນທີ່ຈ່າຍໄປຍັງຢູ່ໃນສາງ ແລະ ຕົ້ນທຶນຂອງອັນທີ່ເຫຼືອຈະສູງຂຶ້ນ.' },
      { at: { key: 'moveBranch' }, roles: SUPER, text: '{moveBranch}: ເລືອກ {gFrom}, {gTo} ແລະ {qty}. ຕົ້ນທຶນຍ້າຍໄປນຳ. ຍ້າຍຫຼາຍລາຍການພ້ອມກັນ ແລະ ໃສ່ຄ່າຂົນສົ່ງ: ໃຊ້ {moveToBranch}.' },
    ],
  },
  {
    id: 'receive', chapter: 'stock', roles: SUPER,
    title: 'ເພີ່ມສະຕັອກໂທລະສັບ',
    intro: 'ໃຊ້ເມື່ອຊື້ໂທລະສັບລອບໃໝ່ຈາກຜູ້ສະໜອງ. ໜ້ານີ້ມີແຕ່ໂທລະສັບ: ອຸປະກອນເສີມມີໜ້າຂອງມັນເອງ (ເບິ່ງຄູ່ມື ເພີ່ມສະຕັອກອຸປະກອນເສີມ). ສິນຄ້າໃໝ່ເຂົ້າສາຂາ VTE ກ່ອນ, ແລ້ວໃຊ້ ຍ້າຍໄປສາຂາອື່ນ ສົ່ງຕໍ່.',
    steps: [
      { tab: 'stock', at: { key: 'addPhoneStock' }, tap: true, text: 'ໃນ {stock}, ແຕະ {addPhoneStock}.' },
      { at: { key: 'purchase', in: '.card' }, text: '{purchase}: {branch} ເລືອກ VTE ໄວ້ໃຫ້ແລ້ວ (ປ່ຽນໄດ້). ເລືອກ {supplier} (ບັງຄັບ). {invoiceNo} ບໍ່ບັງຄັບ: ໃສ່ຖ້າມີ. ແລ້ວໃສ່ {purchasedOn}.' },
      { at: { key: 'costsSection', in: '.card' }, text: 'ເລືອກ {currency} ບາດ ຫຼື ກີບ. ຖ້າເປັນບາດ ໃສ່ {fxRate} (ອັດຕາຂາຍຂອງ BCEL). ຄ່າຂົນສົ່ງບໍ່ໃສ່ຢູ່ນີ້: ໃສ່ເປັນ {moveFee} ຕອນ {moveToBranch}.' },
      { at: { key: 'model', in: '.field' }, text: 'ພິມ {model} ເຊັ່ນ 15 Pro Max. ລຸ້ນທີ່ຍັງບໍ່ມີ ລະບົບຈະສ້າງໃຫ້.' },
      { at: { key: 'storage', in: '.field' }, text: 'ເລືອກ {storage}, ສີ ແລະ {condition}: ໃໝ່, ເຄື່ອງລີເຟີ ຫຼື ເຄື່ອງເດີມ. {region} ບໍ່ບັງຄັບ.' },
      { at: { key: 'buyPrice', in: '.field' }, text: 'ໃສ່ {buyPrice} ຕໍ່ເຄື່ອງ, {salePrice} ແລະ {floorPrice}. ແຕະ {floorUseAuto} ເພື່ອໃຊ້ ຕົ້ນທຶນ + ກຳໄລທີ່ຕັ້ງໄວ້. ລາຄາຕ່ຳສຸດ ຕ່ຳກວ່າຄ່າທີ່ຄິດໄລ່ບໍ່ໄດ້.' },
      { at: { key: 'imeis', in: '.field' }, text: 'ໜຶ່ງກ່ອງ ຕໍ່ ໜຶ່ງເຄື່ອງ: ແຕະ {scanImeis} ເພື່ອສະແກນ IMEI ແລະ IMEI2 ຂອງເຄື່ອງນັ້ນ, ຫຼື ພິມແລ້ວກົດ Enter. ແຕະ “ເພີ່ມເຄື່ອງອື່ນ” ສຳລັບເຄື່ອງຕໍ່ໄປ. ບັນທຶກແຕ່ IMEI ທຳອິດຂອງແຕ່ລະເຄື່ອງ. ເຄື່ອງສະແກນບາໂຄດ (USB/Bluetooth) ເພີ່ມເປັນເຄື່ອງໃໝ່ໃນລຸ້ນສຸດທ້າຍ. ແຕະ ✕ ເພື່ອລຶບ. IMEI ທີ່ຜິດຈະຖືກໝາຍ, IMEI ທີ່ຊ້ຳຈະບໍ່ຖືກຮັບ.' },
      { at: { key: 'addLine' }, text: 'ມີລຸ້ນອື່ນໃນລອບດຽວກັນ: ແຕະ {addLine} ແລ້ວເຮັດຄືເກົ່າ. ລຸ້ນທີ່ປະໄວ້ຫວ່າງ ບໍ່ຖືກນັບ.' },
      { at: { key: 'summary', in: '.card' }, text: 'ກວດ {summary}: ຈຳນວນເຄື່ອງ, ລາຄາຊື້ ແລະ ຕົ້ນທຶນລວມ.' },
      { at: { key: 'sendToBranch' }, text: 'ແຕະ {sendToBranch}. ສາຂາຈະຢືນຢັນເມື່ອເຄື່ອງມາຮອດ. ເບິ່ງສິ່ງທີ່ຍັງບໍ່ຢືນຢັນໃນ {toConfirm}.' },
    ],
  },
  {
    id: 'receive-gadgets', chapter: 'stock', roles: SUPER,
    title: 'ເພີ່ມສະຕັອກອຸປະກອນເສີມ',
    intro: 'ໜ້າດຽວ ເຮັດຄົບ: ອຸປະກອນທີ່ມີແລ້ວ ແລະ ອຸປະກອນໃໝ່ ເພີ່ມພ້ອມກັນໄດ້ຫຼາຍອັນ, ບໍ່ຕ້ອງສ້າງລາຍການກ່ອນ. ໜ້ານີ້ມີແຕ່ອຸປະກອນເສີມ, ບໍ່ມີໂທລະສັບ.',
    steps: [
      { tab: 'stock', param: 'gadgets', at: { key: 'addGadgetStock' }, tap: true, text: 'ໃນ {stock}, ແຕະ {gadgetsTab} ແລ້ວແຕະ {addGadgetStock}.' },
      { at: { key: 'purchase', in: '.card' }, text: '{branch} ເປັນ VTE ໄວ້ແລ້ວ. {supplier} ແລະ {invoiceNo} ບໍ່ບັງຄັບ. ຊື້ເປັນບາດ: ເລືອກ {currency} ແລ້ວໃສ່ {fxRate}.' },
      { at: { key: 'gScanOne' }, text: 'ແຕ່ລະແຖວມີປຸ່ມ {gScanOne} ຂອງມັນ: ແຕະ ແລ້ວສະແກນ 1 ອຸປະກອນ ເຂົ້າແຖວນັ້ນ. ຫຼື ໃຊ້ເຄື່ອງສະແກນບາໂຄດ (USB/Bluetooth) ໄດ້ເລີຍ. ອຸປະກອນທີ່ມີໃນແຖວອື່ນແລ້ວ: ແຖວນັ້ນ ຈຳນວນ +1. ບາໂຄດທີ່ຍັງບໍ່ມີ: ແຖວນັ້ນກາຍເປັນ {gNewBadge} ພ້ອມບາໂຄດ, ໃສ່ພຽງຊື່.' },
      { at: { key: 'pickGadget' }, text: 'ອຸປະກອນທີ່ບໍ່ມີບາໂຄດ: ເລືອກຈາກລາຍການ. ອຸປະກອນທີ່ຍັງບໍ່ມີໃນສາງ: ແຕະ {gNewTitle} ແລ້ວໃສ່ລາຍລະອຽດເອງ, ບາໂຄດບໍ່ບັງຄັບ. ຫຼື ພິມຊື່ທີ່ຍັງບໍ່ມີ ແລ້ວເພີ່ມ.' },
      { text: 'ອຸປະກອນໃໝ່: ໃສ່ {name}, {gCategory}, {gBrand}, {gFits}, {gBarcode}, {minStock} ແລະ ຮູບ ({addPhoto}) ໃນແຖວນັ້ນເລີຍ. ບໍ່ຕ້ອງໄປສ້າງຢູ່ບ່ອນອື່ນ.' },
      { at: { key: 'buyPrice', in: '.field' }, text: 'ແຕ່ລະແຖວ: ໃສ່ {qty}, {buyPrice}, {salePrice} ແລະ {floorPrice}. {gCostEach} ແລະ {floorPrice} ຄິດໄລ່ເອງ (ຕົ້ນທຶນ + ກຳໄລທີ່ຕັ້ງໄວ້).' },
      { at: { key: 'gAddLine' }, text: 'ອຸປະກອນອື່ນໃນລອບດຽວກັນ: ແຕະ {gAddLine}.' },
      { at: { key: 'sendToBranch' }, text: 'ກວດ {summary} ແລ້ວແຕະ {sendToBranch}. ອຸປະກອນໃໝ່ຖືກສ້າງ ແລະ ເຂົ້າສາງໃນເທື່ອດຽວ.' },
    ],
  },
  {
    id: 'move', chapter: 'stock', roles: SUPER,
    title: 'ຍ້າຍສິນຄ້າລະຫວ່າງສາຂາ',
    intro: 'ໂທລະສັບ ແລະ ອຸປະກອນເສີມ ຍ້າຍພ້ອມກັນໃນເທື່ອດຽວ. ຄ່າຂົນສົ່ງບວກເຂົ້າຕົ້ນທຶນຂອງສິນຄ້າທີ່ຍ້າຍ.',
    steps: [
      { tab: 'stock', at: { key: 'moveToBranch' }, tap: true, text: 'ໃນ {stock}, ແຕະ {moveToBranch}.' },
      { at: { key: 'toBranch', in: '.card' }, text: 'ເລືອກ {fromBranch} (VTE ໄວ້ແລ້ວ) ແລະ {toBranch}.' },
      { at: { ph: 'moveScan', in: '.card' }, text: 'ສະແກນ IMEI ຂອງໂທລະສັບ ຫຼື ບາໂຄດຂອງອຸປະກອນເສີມ: ພິມແລ້ວກົດ Enter, ແຕະ {scan} ເພື່ອໃຊ້ກ້ອງ, ຫຼື ໃຊ້ເຄື່ອງສະແກນບາໂຄດໄດ້ເລີຍ.' },
      { at: { key: 'movePick' }, text: 'ຫຼື {movePick}: ແຕະລຸ້ນໂທລະສັບ ຫຼື ອຸປະກອນເສີມ, 1 ເທື່ອ = 1 ອັນ, ແຕະ − ເພື່ອຫຼຸດ. ໂທລະສັບເລືອກເຄື່ອງເກົ່າສຸດກ່ອນ: ສົ່ງເຄື່ອງທີ່ມີ IMEI ຕົງກັບໃນລາຍການ.' },
      { at: { key: 'moveItems', in: '.card' }, text: 'ສິ່ງທີ່ສະແກນ ຫຼື ເລືອກ ສະແດງເປັນປ້າຍພ້ອມຊື່. {moveTapRemove}: ໂທລະສັບອອກທັງເຄື່ອງ, ອຸປະກອນເສີມຫຼຸດເທື່ອລະ 1. ຍ້າຍໄດ້ສະເພາະເຄື່ອງທີ່ບໍ່ໄດ້ຈອງ, ບໍ່ໄດ້ກຳລັງສົ່ງ ແລະ ຍັງບໍ່ຂາຍ.' },
      { at: { key: 'moveFee', in: '.field' }, text: '{moveFee} (ກີບ, ບໍ່ບັງຄັບ): ລະບົບແບ່ງໃສ່ແຕ່ລະອັນຕາມມູນຄ່າ ແລະ ບວກເຂົ້າຕົ້ນທຶນ, ລາຄາຕ່ຳສຸດຈຶ່ງກວມຄ່າຂົນສົ່ງນຳ.' },
      { at: { sel: '.summary .btn.primary' }, text: 'ແຕະປຸ່ມ {moveToBranch} ລຸ່ມສຸດ. ສິນຄ້າຍ້າຍໄປສາຂາປາຍທາງທັນທີ.' },
    ],
  },

  // ------------------------------------------------------------ sell
  {
    id: 'sell-store', chapter: 'sell', roles: ALL,
    title: 'ຂາຍໜ້າຮ້ານ',
    steps: [
      { tab: 'scan', at: imeiBox, text: 'ສະແກນບາໂຄດ IMEI ເທິງກ່ອງ ຫຼື ພິມ IMEI ແລ້ວແຕະ {find}. ໃຊ້ກ້ອງ: {useCamera}.' },
      { at: { key: 'inStore' }, text: 'ເຄື່ອງທີ່ {st_in_stock} ຈະມີແບບຟອມ {sellPhone}. ເລືອກ {inStore}: ລູກຄ້າຮັບເຄື່ອງເລີຍ.' },
      { at: { key: 'price', in: '.field' }, text: 'ລາຄາຂາຍໃສ່ໄວ້ແລ້ວ. ປ່ຽນໄດ້ ແຕ່ຕ່ຳກວ່າ {floorPrice} ບໍ່ໄດ້.' },
      { at: { key: 'payment', in: '.field' }, text: 'ເລືອກ {payment}. ລູກຄ້າຈ່າຍເປັນບາດໄດ້: ລະບົບຄິດໄລ່ຈຳນວນບາດໃຫ້ຕາມອັດຕາຂອງຮ້ານ.' },
      { at: { key: 'warranty', in: '.field' }, text: 'ເລືອກ {warranty}: 0, 7, 14, 30, 90, 180 ຫຼື 365 ມື້. ປົກກະຕິ 30 ມື້.' },
      { at: { key: 'gWithPhone', in: '.line-section' }, text: 'ຂາຍອຸປະກອນເສີມໄປພ້ອມໃນບິນດຽວກັນໄດ້ (ບໍ່ບັງຄັບ). ແຖມໃຫ້ຟຣີ: ແຕະ {free} ໃນແຖວນັ້ນ. ລາຄາເປັນ 0, ບໍ່ນັບເປັນລາຍຮັບ, ແລະ ຕົ້ນທຶນຂອງມັນຫັກອອກຈາກກຳໄລຂອງການຂາຍໂທລະສັບນີ້.' },
      { at: { key: 'buyerPhone', in: '.field' }, text: '{buyerPhone} ແລະ {buyerName} ບໍ່ບັງຄັບ ແຕ່ຊ່ວຍເວລາລູກຄ້າມາເຄມປະກັນ.' },
      { at: sellButton, text: 'ແຕະ {sell}. ລະບົບອອກບິນ ແລະ ເປີດໜ້າພິມໃບບິນໃຫ້ທັນທີ.' },
    ],
  },
  {
    id: 'sell-online', chapter: 'sell', roles: ALL,
    title: 'ຂາຍອອນລາຍ ແລະ ສົ່ງພັດສະດຸ',
    steps: [
      { tab: 'scan', at: imeiBox, text: 'ເປີດເຄື່ອງດ້ວຍ IMEI.' },
      { at: { key: 'online' }, tap: true, text: 'ເລືອກ {online}: ສົ່ງຜ່ານບໍລິສັດຂົນສົ່ງ.' },
      { at: { key: 'payment', in: '.field' }, text: 'ເລືອກ {payment}. COD: ບໍລິສັດຂົນສົ່ງເກັບເງິນຈາກລູກຄ້າ ແລ້ວໂອນໃຫ້ຮ້ານ.' },
      { at: { key: 'orderDeposit', in: '.field' }, text: 'ລູກຄ້າຈ່າຍ{orderDeposit}ກ່ອນ (ເຊັ່ນ 500,000 ກີບ): ໃສ່ຈຳນວນນີ້. ສ່ວນທີ່ເຫຼືອ ບໍລິສັດຂົນສົ່ງເກັບແບບ COD. ມີສະເພາະເມື່ອເລືອກ COD.' },
      { at: { key: 'reserveOrder', in: '.switch-row' }, text: '{reserveOrder}: ລູກຄ້າຈອງໄວ້ ແຕ່ຍັງບໍ່ສົ່ງ. ເຄື່ອງຢູ່ຮ້ານເປັນ {reserved}, ຂາຍໃຫ້ຄົນອື່ນບໍ່ໄດ້.' },
      { at: { key: 'courier', in: '.line-section' }, text: 'ເລືອກ {courier}.' },
      { at: { key: 'buyerPhone', in: '.field' }, text: 'ໃສ່ {buyerPhone} (ບັງຄັບ) ແລະ {buyerName}.' },
      { at: { key: 'province', in: '.field' }, text: 'ເລືອກ {province}, {district} ແລະ ໃສ່ {courierBranch} ທີ່ລູກຄ້າໄປຮັບເຄື່ອງ: ພິມຊື່ບາງສ່ວນ ແລ້ວເລືອກຈາກລາຍການທີ່ຂຶ້ນມາ. {trackingNo} ແລະ {courierFee} ບໍ່ບັງຄັບ.' },
      { at: sellButton, text: 'ແຕະປຸ່ມສົ່ງລຸ່ມສຸດ. ເຄື່ອງຈະເປັນ {st_out_for_delivery}. ຖ້າຈອງ: ປຸ່ມເປັນ {reserveBtn}; ເມື່ອພ້ອມສົ່ງ ແຕະ {shipNow} ໃນ {cod} ຫຼື {scan}. ລູກຄ້າຍົກເລີກ: {cancelReserve}, ເຄື່ອງກັບເຂົ້າ {st_in_stock}.' },
      { text: 'ຕໍ່ໄປ: ຖ່າຍ {parcelPhotos} ທີ່ແພັກແລ້ວ ແລະ ພິມ {printLabel} ຕິດພັດສະດຸ. ເບິ່ງຄູ່ມື COD.' },
    ],
  },
  {
    id: 'sell-gadgets', chapter: 'sell', roles: ALL,
    title: 'ຂາຍອຸປະກອນເສີມຢ່າງດຽວ',
    steps: [
      { tab: 'scan', at: { key: 'sellGadgets' }, tap: true, text: 'ແຕະ {sellGadgets} (ມີໃນ {scan} ແລະ ໃນໜ້າ {gadgetsTab}).' },
      { roles: SUPER, text: 'ຖ້າເລືອກ {allBranches} ຢູ່, ເລືອກສາຂາທີ່ຂາຍກ່ອນ.' },
      { text: 'ແຕະອຸປະກອນເພື່ອໃສ່ບິນ, ຫຼື ສະແກນບາໂຄດດ້ວຍກ້ອງ ຫຼື ເຄື່ອງສະແກນບາໂຄດ (USB/Bluetooth). ແຕະ ຫຼື ສະແກນອີກຄັ້ງເພື່ອເພີ່ມຈຳນວນ.' },
      { at: { key: 'inStore' }, text: 'ເລືອກ {inStore} ຫຼື {online}, {payment} ແລະ ຂໍ້ມູນລູກຄ້າ ຄືກັບຂາຍໂທລະສັບ, ແລ້ວແຕະ {sell}. ອອນລາຍ COD: ໃສ່ {orderDeposit} ແລະ {reserveOrder} ໄດ້ຄືກັນ.' },
    ],
  },
  {
    id: 'print', chapter: 'sell', roles: ALL,
    title: 'ພິມໃບບິນ ແລະ ປ້າຍພັດສະດຸ',
    steps: [
      { tab: 'scan', at: imeiBox, text: 'ເປີດເຄື່ອງທີ່ຂາຍແລ້ວ ດ້ວຍ IMEI ຫຼື ເລກບິນ.' },
      { at: { key: 'printReceipt' }, tap: true, text: 'ແຕະ {printReceipt}. ຂາຍອອນລາຍ: {printLabel} ສຳລັບຕິດພັດສະດຸ.' },
      { at: { key: 'paperSize', in: '.row' }, text: 'ເລືອກ {paperSize} ໃຫ້ກົງກັບເຄື່ອງພິມ.' },
      { at: { key: 'print' }, text: 'ແຕະ {print}. ສາຂາທີ່ມີ {receiptPrinter} ຜ່ານ Wi-Fi: ໃບບິນອອກມາເລີຍ. ເຄື່ອງພິມ Bluetooth: ເລືອກໃນ {choosePrinter} (ໃຊ້ Chrome ໃນ Android). {saveImage}: ບັນທຶກເປັນຮູບເພື່ອສົ່ງໃຫ້ລູກຄ້າທາງ WhatsApp.' },
      { text: 'ລຸ່ມໃບບິນມີບ່ອນ {signCustomer} ແລະ {signSeller}. ໃບບິນທີ່ພິມ: ໃຫ້ລູກຄ້າ ແລະ ຜູ້ຂາຍເຊັນທັງສອງ.' },
    ],
  },
  {
    id: 'return', chapter: 'sell', roles: ALL,
    title: 'ຮັບເຄື່ອງຄືນຈາກລູກຄ້າ',
    steps: [
      { tab: 'scan', at: imeiBox, text: 'ເປີດເຄື່ອງທີ່ຂາຍແລ້ວ ດ້ວຍ IMEI ຫຼື ສະແກນ QR ໂຄດໃນໃບບິນ.' },
      { at: { key: 'buyerReturned' }, tap: true, text: 'ແຕະ {buyerReturned}.' },
      { at: { key: 'returnKind', in: '.field' }, text: 'ເລືອກ {returnHasProblem} ຫຼື {returnNoProblem}. ເຄື່ອງມີບັນຫາ: ຄືນເງິນເຕັມ.' },
      { at: { key: 'shopKeeps', in: '.field' }, text: '{returnNoProblem} (ລູກຄ້າປ່ຽນໃຈ): ເລືອກ {shopKeeps} 15, 20 ຫຼື 30% (ເງື່ອນໄຂໃນບິນແມ່ນ 30%). ລະບົບສະແດງ {refundBuyer}.' },
      { at: { key: 'reason', in: '.field' }, text: 'ເລືອກ ຫຼື ຂຽນ {reason}.' },
      { at: { key: 'confirmReturn' }, text: 'ແຕະ {confirmReturn}. ລາຄາຂາຍອອກຈາກລາຍຮັບ; ເງິນທີ່ຮ້ານເກັບ ({feeKept}) ນັບເປັນລາຍຮັບ ແລະ ກຳໄລໃນມື້ນັ້ນ. ເຄື່ອງກັບເຂົ້າສາງເປັນ {st_returned} ເພື່ອກວດ.' },
      { text: 'ອຸປະກອນເສີມໃນບິນ: ແຕະ {takeBack} ທີ່ລາຍການນັ້ນ.' },
    ],
  },
  {
    id: 'warranty', chapter: 'sell', roles: ALL,
    title: 'ກວດບິນ ແລະ ບັນທຶກການເຄມປະກັນ',
    steps: [
      { tab: 'scan', at: imeiBox, text: 'ສະແກນ QR ໂຄດໃນໃບບິນ ຫຼື ພິມເລກບິນ.' },
      { at: { key: 'warrantyCheck', in: '.card' }, text: '{warrantyCheck}: ເຄື່ອງ, ວັນຂາຍ ແລະ ມື້ປະກັນທີ່ເຫຼືອ. ຖ້າຊອກບໍ່ພົບ ຫຼື ຂໍ້ມູນບໍ່ກົງ, ບິນນັ້ນບໍ່ແມ່ນຂອງຮ້ານ.' },
      { at: { key: 'claims', in: '.card' }, text: 'ໃນ {claims}: ແຕະ {newClaim}, ຂຽນ {claimIssue} ແລ້ວບັນທຶກ.' },
      { text: 'ເມື່ອແກ້ແລ້ວ: ແຕະ {markDone} ແລະ ຂຽນ {resolution}. ການເຄມທີ່ຍັງຄ້າງສະແດງໃນ {openClaims}.' },
    ],
  },

  // ------------------------------------------------------------ cod
  {
    id: 'cod', chapter: 'cod', roles: ALL,
    title: 'ຕິດຕາມພັດສະດຸ ແລະ ເງິນ COD',
    intro: 'ພັດສະດຸ: ກຳລັງສົ່ງ → ລູກຄ້າໄດ້ຮັບ → ສຳເລັດ (ເມື່ອບັນທຶກເງິນໂອນ). ໂອນຄົບ ແລະ ມັດຈຳ ນັບເຂົ້າລາຍຮັບ ແລະ ກຳໄລ ທັນທີ; ເງິນ COD ນັບເມື່ອສຳເລັດເທົ່ານັ້ນ.',
    steps: [
      { tab: 'cod', at: { sel: '.stats' }, text: 'ແຕະກ່ອງເທິງສຸດເພື່ອເລືອກລາຍການ: {reserved}, {delivering}, {waitingCod} ຫຼື {salesLog}.' },
      { tab: 'cod', param: 'reserved', at: { key: 'reservedOrders', in: '.card' }, text: '{reservedOrders}: ລູກຄ້າຈ່າຍມັດຈຳແລ້ວ, ເຄື່ອງຍັງຢູ່ຮ້ານ. ພ້ອມສົ່ງ: ແຕະພັດສະດຸ, ໃສ່ {trackingNo} (ບໍ່ບັງຄັບ) ແລ້ວແຕະ {shipNow}. ລູກຄ້າຍົກເລີກ: {cancelReserve}.' },
      { tab: 'cod', param: 'delivering', at: { sel: '.parcel-list, .card' }, text: 'ພັດສະດຸທີ່ {delivering}: ແຕະພັດສະດຸເພື່ອເປີດ. ໃນໂທລະສັບ ແຕະໄອຄອນຂັ້ນຕອນເພື່ອເບິ່ງຊື່ ແລະ ວັນທີ. ເມື່ອລູກຄ້າໄດ້ຮັບແລ້ວ ແຕະ {receivedByBuyer}. ຮູບບໍ່ບັງຄັບ. ລູກຄ້າບໍ່ຮັບ: {markFailed}. ມັດຈຳເປັນກຳໄລຂອງຮ້ານ, ແລະ ຄິດເພີ່ມໄດ້ 15, 20 ຫຼື 30% ຂອງມູນຄ່າໂທລະສັບ (ນັບລວມມັດຈຳ). ທວງລູກຄ້າໃຫ້ໂອນ, ແລ້ວແຕະ {bouncedFinish}: ເຄື່ອງບໍ່ມີບັນຫາກັບເຂົ້າສາງ, ມີບັນຫາເຂົ້າສ້ອມແປງ.' },
      { tab: 'cod', param: 'waiting', at: { key: 'waitingCod', in: '.card' }, text: '{waitingCod}: ລູກຄ້າໄດ້ຮັບແລ້ວ, ລໍຖ້າເງິນຈາກບໍລິສັດຂົນສົ່ງ. ເກີນ 2 ມື້ ຈະເປັນ {lateTitle}.' },
      { at: { key: 'recordTransfer', in: '.card' }, text: 'ເມື່ອໄດ້ຮັບເງິນໂອນ: {pickParcels}, ໃສ່ {amountReceived} ແລ້ວແຕະ {save}. ພັດສະດຸເຫຼົ່ານັ້ນຈະສຳເລັດ ແລະ ນັບເຂົ້າລາຍຮັບ.' },
      { tab: 'cod', param: 'sales', at: { key: 'salesLog', in: '.card' }, text: '{salesLog}: ທຸກບິນໃນຊ່ວງທີ່ເລືອກ, ໜ້າລະ 10 ລາຍການ. ແຕະ {pageNext} ຫຼື {pagePrev} ເພື່ອເບິ່ງໜ້າອື່ນ. ເຄື່ອງທີ່ລູກຄ້າສົ່ງຄືນຍັງຢູ່ໃນລາຍການ ແຕ່ບໍ່ນັບເຂົ້າລາຍຮັບ.' },
    ],
  },

  // ------------------------------------------------------------ manage
  {
    id: 'suppliers', chapter: 'manage', roles: ADMINS,
    title: 'ຜູ້ສະໜອງ',
    steps: [
      { tab: 'settings', at: { key: 'suppliers' }, tap: true, text: 'ແຕະ {suppliers}.' },
      { at: { key: 'addSupplier', in: '.card' }, text: '{addSupplier}: ໃສ່ {name}, ເລືອກ {country}, {phone} ບໍ່ບັງຄັບ, ແລ້ວແຕະ {save}.' },
      { at: { key: 'suppliers', in: '.card' }, text: 'ລາຍຊື່ຜູ້ສະໜອງທັງໝົດ. ເລືອກໄດ້ຕອນຮັບສິນຄ້າເຂົ້າ.' },
    ],
  },
  {
    id: 'people', chapter: 'manage', roles: BRANCH,
    title: 'ເຊີນ ແລະ ຈັດການພະນັກງານ',
    steps: [
      { tab: 'settings', at: { key: 'people' }, tap: true, text: 'ແຕະ {people}.' },
      { at: { key: 'invitePerson', in: 'form' }, text: '{invitePerson}: ໃສ່ {email}, ເລືອກ {role} ແລ້ວແຕະ {invite}. ເຂົາຈະໄດ້ຮັບອີເມວເຊີນຈາກ noreply@touvangshop.com.' },
      { at: { key: 'people', in: '.card' }, text: 'ຄົນທີ່ຍັງບໍ່ເຄີຍເຂົ້າ ສະແດງ {invited}: ແຕະ {resendInvite} ຖ້າເຂົາບໍ່ໄດ້ຮັບອີເມວ. ເອົາຄົນອອກໄດ້ທຸກຄົນ ຍົກເວັ້ນຕົວເອງ.' },
    ],
  },
  {
    id: 'branches', chapter: 'manage', roles: SUPER,
    title: 'ສາຂາ: ເພີ່ມ ແລະ ແກ້ໄຂ',
    steps: [
      { tab: 'settings', at: { key: 'branches' }, tap: true, text: 'ແຕະ {branches}.' },
      { at: { key: 'addBranch' }, text: '{addBranch}: ໃສ່ຊື່ສາຂາ. ທີ່ຢູ່ ແລະ ເບີໂທ ບໍ່ບັງຄັບ.' },
      { at: { sel: '.branch-card' }, tap: true, text: 'ແຕະບັດສາຂາ ເພື່ອເປີດລາຍລະອຽດ.' },
      { at: { key: 'location', in: '.card' }, text: '{location}: ແຕະ {chooseOnMap} ແລ້ວແຕະແຜນທີ່ ຫຼື ລາກໝຸດໄປວາງທີ່ຮ້ານ. ຢູ່ຮ້ານແລ້ວ: {useMyLocation}.' },
      { at: { key: 'contacts', in: '.card' }, text: '{contacts}: ເບີໂທ, WhatsApp, ເພຈ Facebook ແລະ {openingHours}.' },
      { at: { key: 'branchOpen', in: '.switch-row' }, text: 'ປິດ {branchOpen} ເມື່ອສາຂາເຊົາເຮັດວຽກ: ສາຂາຈະບໍ່ສະແດງໃນການເລືອກສາຂາ ແລະ ການຍ້າຍສິນຄ້າ.' },
      { at: { key: 'contract', in: '.card' }, text: '{contract}: ເຈົ້າຂອງສະຖານທີ່, ວັນເລີ່ມ ແລະ ວັນໝົດ, ຄ່າເຊົ່າ, ເງິນມັດຈຳ ແລະ {contractFile} (PDF ຫຼື ຮູບ).' },
      { text: 'ເມື່ອແກ້ໄຂແລ້ວ ແຖບລຸ່ມຈະຂຶ້ນ {unsavedChanges}: ແຕະ {saveChanges}.' },
      { at: { key: 'people', in: '.card' }, text: 'ບັດ {people} ຂອງສາຂານີ້: ເຊີນ {branchAdmin} ຫຼື {staffRole} ດ້ວຍອີເມວ.' },
    ],
  },
  {
    id: 'super-admins', chapter: 'manage', roles: SUPER,
    title: 'ເຊີນຜູ້ດູແລສູງສຸດ',
    steps: [
      { tab: 'settings', at: { key: 'branches' }, tap: true, text: 'ແຕະ {branches}.' },
      { at: { key: 'superAdmin', in: 'button' }, tap: true, text: 'ແຕະບັດ {superAdmin}.' },
      { at: { key: 'invitePerson', in: 'form' }, text: 'ໃສ່ {email} ແລ້ວແຕະ {invite}. ຜູ້ດູແລສູງສຸດເຫັນທຸກສາຂາ ແລະ ຕົ້ນທຶນ: ເຊີນສະເພາະຄົນທີ່ໄວ້ໃຈ. ເຂົາຕ້ອງຕັ້ງການຢືນຢັນ 2 ຂັ້ນຕອນ ເມື່ອເຂົ້າເທື່ອທຳອິດ.' },
      { text: '{mainAdmin}: ເຈົ້າຂອງຮ້ານ, ບໍ່ມີໃຜລຶບອອກໄດ້. ຜູ້ດູແລສູງສຸດຄົນອື່ນ ລຶບອອກໄດ້ ລວມທັງລຶບຕົວເອງ (ທ່ານຈະອອກຈາກລະບົບ).' },
    ],
  },
  {
    id: 'printer', chapter: 'manage', roles: ADMINS,
    title: 'ຕັ້ງຄ່າເຄື່ອງພິມໃບບິນ',
    intro: 'ຕັ້ງເທື່ອດຽວຕໍ່ສາຂາ. ພິມໄດ້ຈາກແອັບ Touvang Shop ໃນ iPad ແລະ iPhone ທີ່ໃຊ້ Wi-Fi ດຽວກັບເຄື່ອງພິມ.',
    steps: [
      { tab: 'settings', at: { key: 'receiptPrinter' }, tap: true, text: 'ແຕະ {receiptPrinter}.' },
      { at: { key: 'rpAddress', in: '.field' }, text: 'ໃສ່ {rpAddress} ຂອງເຄື່ອງພິມ ແລ້ວແຕະ {save}. ວິທີເບິ່ງ: ປິດເຄື່ອງພິມ, ກົດ FEED ຄ້າງໄວ້ ແລ້ວເປີດເຄື່ອງ. ເບິ່ງແຖວ WIFI IP. ເຄື່ອງພິມທີ່ໃຊ້ສາຍ USB: ເລືອກ {rpUsb} ແລ້ວເຮັດຕາມຂັ້ນຕອນໃນໜ້ານີ້.' },
      { text: 'ໃນແອັບ, ແຕະ {rpTestPrint}. ເທື່ອທຳອິດ iPad ຈະຖາມເລື່ອງ Local Network: ແຕະ **Allow**.' },
    ],
  },
  {
    id: 'activity', chapter: 'manage', roles: SUPER,
    title: 'ບັນທຶກການເຄື່ອນໄຫວ',
    intro: 'ທຸກການປ່ຽນແປງໃນຮ້ານ ພ້ອມຊື່ຜູ້ເຮັດ. ສະເພາະຜູ້ດູແລສູງສຸດເຫັນ.',
    steps: [
      { tab: 'settings', at: { key: 'activity' }, tap: true, text: 'ແຕະ {activity}.' },
      { at: { key: 'today' }, text: 'ເລືອກຊ່ວງເວລາ.' },
      { at: { key: 'actEveryone' }, text: 'ກັ່ນຕອງຕາມຄົນ. ປຸ່ມເລືອກສາຂາຢູ່ເທິງສຸດ ກໍ່ກັ່ນຕອງໄດ້ຄືກັນ.' },
      { at: { key: 'actAll' }, text: 'ກັ່ນຕອງຕາມໝວດ ເຊັ່ນ ການຂາຍ, ສາງ ຫຼື COD.' },
      { text: 'ແຕ່ລະລາຍການບອກວ່າໃຜເຮັດຫຍັງ ເມື່ອໃດ. ແຕະ ສິ່ງທີ່ປ່ຽນ ເພື່ອເບິ່ງຄ່າເກົ່າ ແລະ ຄ່າໃໝ່. ລຸ່ມສຸດ: {actOlder}.' },
    ],
  },
  {
    id: 'pricing', chapter: 'manage', roles: SUPER,
    title: 'ລາຄາຕ່ຳສຸດ ແລະ ອັດຕາແລກປ່ຽນບາດ',
    steps: [
      { tab: 'settings', at: { key: 'floorPrice', in: '.card' }, text: 'ບັດ {floorPrice}: ໃສ່ {floorMargin} (%). ລາຄາຕ່ຳສຸດຂອງແຕ່ລະເຄື່ອງ = ຕົ້ນທຶນ (ລາຄາຊື້ + ຄ່າຂົນສົ່ງລະຫວ່າງສາຂາ) ບວກກຳໄລນີ້.' },
      { at: { key: 'fxTitle', in: '.card' }, text: 'ບັດ {fxTitle}: {shopRate} = ອັດຕາຂາຍ BCEL ລົບ {fxExtra}. ລະບົບອ່ານ BCEL ເອງທຸກຊົ່ວໂມງ.' },
      { at: { key: 'readBcel' }, text: '{readBcel}: ອ່ານອັດຕາທັນທີ.' },
      { at: { key: 'fxExtra', in: '.field' }, text: '{fxExtra}: ກີບທີ່ຫັກອອກຕໍ່ 1 ບາດ, ປົກກະຕິ 10 ຫາ 15. ແລ້ວແຕະ {save}. ຖ້າອ່ານ BCEL ບໍ່ໄດ້ຫຼາຍມື້, ໃສ່ອັດຕາເອງໄດ້ໃນບັດດຽວກັນ.' },
    ],
  },
];

export const FIXES: Fix[] = [
  { roles: ALL, problem: 'ບໍ່ໄດ້ຮັບລະຫັດທາງອີເມວ', fix: [
    'ກວດກ່ອງ Spam ຫຼື Junk. ອີເມວມາຈາກ Touvang Shop.',
    'ກວດວ່າພິມອີເມວຖືກ ແລະ ເປັນອີເມວດຽວກັບທີ່ໄດ້ຮັບຄຳເຊີນ.',
    'ລໍຖ້າ 1 ນາທີ ແລ້ວຂໍລະຫັດໃໝ່.',
  ] },
  { roles: ALL, problem: 'ລະຫັດບໍ່ຖືກ', fix: [
    'ລະຫັດໃຊ້ໄດ້ 10 ນາທີ. ຖ້າເກີນ ໃຫ້ຂໍລະຫັດໃໝ່.',
    'ຂໍຫຼາຍຄັ້ງ: ໃຊ້ລະຫັດຈາກອີເມວລ່າສຸດເທົ່ານັ້ນ.',
  ] },
  { roles: ALL, problem: 'ກ່ອງກວດໂປຣແກຣມອັດຕະໂນມັດ ບໍ່ຜ່ານ', fix: [
    'ໂຫຼດໜ້າໃໝ່ ແລ້ວລອງອີກຄັ້ງ.',
    'ປິດ VPN ຫຼື ໂປຣແກຣມບລັອກໂຄສະນາ, ຫຼື ລອງເບຣົາເຊີອື່ນ.',
  ] },
  { roles: SUPER, problem: 'ເສຍໂທລະສັບທີ່ມີແອັບຢືນຢັນ 2 ຂັ້ນຕອນ', fix: [
    'ເຂົ້າລະບົບບໍ່ໄດ້ຖ້າບໍ່ມີລະຫັດຈາກແອັບ. ຕິດຕໍ່ຜູ້ພັດທະນາລະບົບ ເພື່ອລຶບການຢືນຢັນເກົ່າອອກ.',
    'ແລ້ວເຂົ້າລະບົບ ແລະ ຕັ້ງການຢືນຢັນໃໝ່ໃນໂທລະສັບເຄື່ອງໃໝ່.',
  ] },
  { roles: ALL, problem: 'ສະແກນແລ້ວຂຶ້ນວ່າ ບໍ່ແມ່ນ IMEI ຫຼື ເລກບິນ', fix: [
    'ສະແກນບາໂຄດ IMEI (15 ໂຕເລກ) ເທິງກ່ອງ ຫຼື ຫຼັງເຄື່ອງ, ບໍ່ແມ່ນບາໂຄດອື່ນ.',
    'ຫຼື ກົດ *#06# ໃນໂທລະສັບເພື່ອເບິ່ງ IMEI ແລ້ວພິມເອງ.',
  ] },
  { roles: ALL, problem: 'ກ້ອງບໍ່ເປີດ', fix: [
    'ອະນຸຍາດໃຫ້ເບຣົາເຊີໃຊ້ກ້ອງ ໃນການຕັ້ງຄ່າຂອງເບຣົາເຊີ ຫຼື ໂທລະສັບ, ແລ້ວໂຫຼດໜ້າໃໝ່.',
  ] },
  { roles: ALL, problem: 'ຊອກບໍ່ພົບເຄື່ອງ', fix: [
    'ເຄື່ອງອາດຍັງລໍຖ້າສາຂາຢືນຢັນຮັບ, ຫຼື ຢູ່ສາຂາອື່ນ.',
    'ໃນ ສາງສິນຄ້າ ລອງກັ່ນຕອງ ທັງໝົດ ແທນ ພ້ອມຂາຍ.',
  ] },
  { roles: SUPER, problem: 'ຊອກບໍ່ພົບເຄື່ອງ (ຜູ້ດູແລສູງສຸດ)', fix: [
    'ກວດສາຂາທີ່ເລືອກຢູ່ເທິງສຸດ, ຫຼື ເລືອກ ທຸກສາຂາ.',
  ] },
  { roles: ALL, problem: 'ຂາຍບໍ່ໄດ້ ເພາະລາຄາຕ່ຳກວ່າລາຄາຕ່ຳສຸດ', fix: [
    'ລະບົບບໍ່ໃຫ້ຂາຍຕ່ຳກວ່າລາຄາຕ່ຳສຸດ ເພື່ອບໍ່ໃຫ້ຮ້ານເສຍທຶນ. ຂາຍໃນລາຄາເທົ່າ ຫຼື ສູງກວ່າ.',
    'ຖ້າຈຳເປັນຕ້ອງຫຼຸດ, ຖາມຜູ້ດູແລ.',
  ] },
  { roles: NOT_SUPER, problem: 'ຂຶ້ນວ່າ ຍັງບໍ່ມີອັດຕາບາດ', fix: [
    'ລູກຄ້າຈ່າຍເປັນກີບໄປກ່ອນ, ແລະ ແຈ້ງເຈົ້າຂອງຮ້ານໃຫ້ຕັ້ງອັດຕາ.',
  ] },
  { roles: SUPER, problem: 'ຂຶ້ນວ່າ ຍັງບໍ່ມີອັດຕາບາດ', fix: [
    'ເປີດ ການຕັ້ງຄ່າ → ອັດຕາແລກປ່ຽນບາດ, ແຕະ ອ່ານຈາກ BCEL ດຽວນີ້ ຫຼື ໃສ່ອັດຕາເອງ.',
  ] },
  { roles: ALL, problem: 'ລູກຄ້າເອົາບິນມາຂໍປະກັນ ແຕ່ບໍ່ແນ່ໃຈວ່າແທ້', fix: [
    'ສະແກນ QR ໂຄດ ຫຼື ພິມເລກບິນໃນ ສະແກນ ທຸກຄັ້ງ.',
    'ຖ້າຊອກບໍ່ພົບ ຫຼື ເຄື່ອງ, IMEI, ວັນຂາຍ ບໍ່ກົງກັບບິນໃນມືລູກຄ້າ: ຢ່າຮັບ ແລະ ແຈ້ງຜູ້ດູແລ.',
  ] },
  { roles: ALL, problem: 'ແຕະ ໝາຍວ່າລູກຄ້າໄດ້ຮັບແລ້ວ ບໍ່ໄດ້', fix: [
    'ຕ້ອງມີຮູບຕອນແພັກແລ້ວ ຫຼື ຕອນກຳລັງສົ່ງກ່ອນ. ເປີດເຄື່ອງໃນ ສະແກນ, ຖ່າຍຮູບໃນ ຮູບພັດສະດຸ, ແລ້ວລອງອີກຄັ້ງ.',
  ] },
  { roles: ALL, problem: 'ມີ COD ຊ້າ', fix: [
    'ໂທຫາບໍລິສັດຂົນສົ່ງ ເພື່ອຖາມເງິນໂອນ.',
    'ເມື່ອໄດ້ຮັບເງິນແລ້ວ, ບັນທຶກເງິນໃນ COD ທັນທີ.',
  ] },
  { roles: ALL, problem: 'ເຄື່ອງສະແກນບາໂຄດ (USB ຫຼື Bluetooth) ສະແກນແລ້ວບໍ່ເພີ່ມ', fix: [
    'ແຕະບ່ອນຫວ່າງໃນໜ້າກ່ອນ ເພື່ອບໍ່ໃຫ້ເຄີເຊີຢູ່ໃນຊ່ອງພິມອື່ນ, ແລ້ວສະແກນໃໝ່.',
    'ເຄື່ອງສະແກນຕ້ອງຕັ້ງໃຫ້ກົດ Enter ຫຼັງລະຫັດ (ປົກກະຕິຕັ້ງໄວ້ແລ້ວ).',
    'ບາໂຄດທີ່ລະບົບບໍ່ຮູ້ຈັກ: ຜູ້ດູແລໃສ່ບາໂຄດໃຫ້ອຸປະກອນນັ້ນໃນ ແກ້ໄຂອຸປະກອນ.',
  ] },
  { roles: SUPER, problem: 'ຍ້າຍສິນຄ້າບໍ່ໄດ້', fix: [
    'ບໍ່ໄດ້ຢູ່ໃນສາຂານີ້: ກວດ ຈາກສາຂາ ໃຫ້ກົງກັບບ່ອນທີ່ເຄື່ອງຢູ່ແທ້.',
    'ຍ້າຍບໍ່ໄດ້ຕອນນີ້: ເຄື່ອງທີ່ຈອງ, ກຳລັງສົ່ງ, ຂາຍແລ້ວ ຫຼື ຍັງລໍຖ້າສາຂາຢືນຢັນຮັບ ຍ້າຍບໍ່ໄດ້.',
  ] },
  { roles: ADMINS, problem: 'ການຂາຍ COD ບໍ່ຂຶ້ນໃນລາຍຮັບ', fix: [
    'ເງິນ COD ນັບເມື່ອບັນທຶກເງິນໂອນຈາກບໍລິສັດຂົນສົ່ງແລ້ວ (ສຳເລັດ); ມັດຈຳ ນັບແລ້ວຕັ້ງແຕ່ມື້ຂາຍ. ບັນທຶກເງິນໃນ ຂາຍ & COD → ບັນທຶກເງິນໂອນຈາກຂົນສົ່ງ.',
  ] },
  { roles: ALL, problem: 'ລູກຄ້າຈອງແລ້ວ ຂໍຍົກເລີກ', fix: [
    'ເປີດ ຂາຍ & COD ຫຼື ສະແກນເຄື່ອງ, ແຕະ ຍົກເລີກການຈອງ. ເຄື່ອງກັບເຂົ້າສາງພ້ອມຂາຍ.',
    'ເງິນມັດຈຳ (ຫຼື ເງິນໂອນຄົບ): ຕອນຍົກເລີກ ໃສ່ % ທີ່ຮ້ານຫັກ (ເຊັ່ນ 15, 30, 50 ຫຼື 100%). ສ່ວນທີ່ຫັກ ນັບເຂົ້າລາຍຮັບມື້ນັ້ນ, ສ່ວນທີ່ເຫຼືອ ຄືນໃຫ້ລູກຄ້າ. ໃສ່ 0 ເພື່ອຄືນທັງໝົດ.',
  ] },
  { roles: ALL, problem: 'ເຄື່ອງພິມໃບບິນ Wi-Fi ບໍ່ພິມ', fix: [
    'ໃຊ້ແອັບ Touvang Shop, ບໍ່ແມ່ນ Safari. ກວດວ່າ iPad ແລະ ເຄື່ອງພິມໃຊ້ Wi-Fi ດຽວກັນ.',
    'ໃນ Settings ຂອງ iPad → Privacy & Security → Local Network: ເປີດ Touvang Shop.',
    'ປິດເຄື່ອງພິມ, ກົດ FEED ຄ້າງໄວ້ ແລ້ວເປີດ ເພື່ອພິມລາຍລະອຽດ. WIFI IP ຕ້ອງກົງກັບໃນ ການຕັ້ງຄ່າ → ເຄື່ອງພິມໃບບິນ.',
  ] },
  { roles: ALL, problem: 'ຊອກບໍ່ພົບເຄື່ອງພິມ Bluetooth', fix: [
    'ໃຊ້ Chrome ໃນໂທລະສັບ Android. Safari ແລະ iPhone ຍັງບໍ່ຮອງຮັບ Bluetooth ຈາກເວັບ: ໃຊ້ ບັນທຶກຮູບ ແທນ.',
    'ເປີດ Bluetooth, ເປີດເຄື່ອງພິມ ແລະ ວາງໃກ້ກັນ. ກວດວ່າເຄື່ອງພິມບໍ່ໄດ້ເຊື່ອມກັບໂທລະສັບເຄື່ອງອື່ນຢູ່.',
  ] },
  { roles: ALL, problem: 'ບໍ່ໄດ້ຮັບການແຈ້ງເຕືອນ', fix: [
    'ກວດວ່າເປີດແລ້ວໃນ ການຕັ້ງຄ່າ → ການແຈ້ງເຕືອນ, ແລ້ວແຕະ ສົ່ງທົດລອງ.',
    'ຖ້າເບຣົາເຊີບລັອກໄວ້: ອະນຸຍາດການແຈ້ງເຕືອນສຳລັບ touvangshop.com ໃນການຕັ້ງຄ່າຂອງເບຣົາເຊີ ຫຼື ໂທລະສັບ.',
    'iPhone: ຕິດຕັ້ງແອັບໃສ່ໜ້າຈໍຫຼັກກ່ອນ, ແລ້ວເປີດຈາກໄອຄອນນັ້ນ.',
  ] },
  { roles: ADMINS, problem: 'ຂຶ້ນວ່າ ເຊີນແລ້ວ ແຕ່ອີເມວບໍ່ໄດ້ສົ່ງ', fix: [
    'ການເຊີນຖືກບັນທຶກແລ້ວ. ແຕະ ສົ່ງຄຳເຊີນອີກຄັ້ງ ທີ່ຊື່ຂອງຄົນນັ້ນ.',
    'ຫຼື ບອກໃຫ້ເຂົາເປີດ touvangshop.com ແລະ ເຂົ້າລະບົບດ້ວຍອີເມວທີ່ຖືກເຊີນ.',
  ] },
  { roles: ALL, problem: 'ທີ່ຢູ່ເກົ່າ shop.jongkalab.com', fix: [
    'ທີ່ຢູ່ເກົ່າຈະຖືກປິດ. ໃຊ້ touvangshop.com ສະເໝີ.',
    'ຖ້າຕິດຕັ້ງແອັບຈາກທີ່ຢູ່ເກົ່າ: ລຶບໄອຄອນເກົ່າ, ຕິດຕັ້ງໃໝ່ຈາກ touvangshop.com ແລ້ວເປີດການແຈ້ງເຕືອນອີກຄັ້ງ.',
  ] },
];

/** The steps of a guide that a role sees. */
export function stepsFor(g: Guide, role: Role): Step[] {
  return g.steps.filter((s) => !s.roles || s.roles.includes(role));
}
