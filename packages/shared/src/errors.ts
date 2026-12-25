// Error messages in Lao. The database, the API and the sign-in service answer in
// English; errorText() turns that into the person's language just before it is shown.
// {} stands for a value inside the message, {1}, {2}... for where it goes in Lao.
// test/errors.test.ts fails when a migration or the API has a message missing here.
import { TEXT, type Lang } from './i18n';

const LO: Record<string, string> = {
  // General
  'something went wrong, please try again': 'ມີບັນຫາເກີດຂຶ້ນ, ກະລຸນາລອງໃໝ່',
  'this already exists': 'ມີຂໍ້ມູນນີ້ຢູ່ແລ້ວ',
  'a value is not valid': 'ມີຂໍ້ມູນທີ່ບໍ່ຖືກຕ້ອງ',
  'too many requests, wait a minute and try again': 'ໃຊ້ງານຖີ່ເກີນໄປ, ລໍຖ້າ 1 ນາທີ ແລ້ວລອງໃໝ່',
  'not found': 'ບໍ່ພົບຂໍ້ມູນ',
  'nothing to change': 'ບໍ່ມີຫຍັງປ່ຽນແປງ',
  'unknown status': 'ສະຖານະບໍ່ຖືກຕ້ອງ',
  // Signing in and rights
  'sign in first': 'ກະລຸນາເຂົ້າສູ່ລະບົບກ່ອນ',
  'not signed in': 'ຍັງບໍ່ໄດ້ເຂົ້າສູ່ລະບົບ',
  'not a member of this shop': 'ບັນຊີນີ້ບໍ່ແມ່ນພະນັກງານຂອງຮ້ານ',
  'sign in with the code sent to your email': 'ເຂົ້າສູ່ລະບົບດ້ວຍລະຫັດທີ່ສົ່ງໄປອີເມວຂອງທ່ານ',
  'this email is not invited to the shop': 'ອີເມວນີ້ຍັງບໍ່ໄດ້ຖືກເຊີນເຂົ້າຮ້ານ',
  'only an admin can do this': 'ສະເພາະຜູ້ດູແລເຮັດໄດ້',
  'only an admin can add or change gadgets': 'ສະເພາະຜູ້ດູແລເພີ່ມ ຫຼື ແກ້ໄຂອຸປະກອນເສີມໄດ້',
  "only an admin can change a gadget's photo": 'ສະເພາະຜູ້ດູແລປ່ຽນຮູບອຸປະກອນເສີມໄດ້',
  'only an admin can change prices': 'ສະເພາະຜູ້ດູແລປ່ຽນລາຄາໄດ້',
  'only an admin can correct a count': 'ສະເພາະຜູ້ດູແລແກ້ຈຳນວນໄດ້',
  'only an admin can move phones between branches': 'ສະເພາະຜູ້ດູແລຍ້າຍໂທລະສັບລະຫວ່າງສາຂາໄດ້',
  'only an admin can move stock between branches': 'ສະເພາະຜູ້ດູແລຍ້າຍສິນຄ້າລະຫວ່າງສາຂາໄດ້',
  'only an admin can receive stock': 'ສະເພາະຜູ້ດູແລຮັບສິນຄ້າເຂົ້າໄດ້',
  'only an admin can write off or return a phone': 'ສະເພາະຜູ້ດູແລຕັດອອກ ຫຼື ສົ່ງໂທລະສັບຄືນໄດ້',
  'only an admin confirms stock': 'ສະເພາະຜູ້ດູແລຢືນຢັນຮັບສິນຄ້າໄດ້',
  'only an admin of this branch can set up its printer': 'ສະເພາະຜູ້ດູແລຂອງສາຂານີ້ຕັ້ງຄ່າເຄື່ອງພິມໄດ້',
  'only an admin sees this': 'ສະເພາະຜູ້ດູແລເບິ່ງໄດ້',
  'only the owner receives stock; a branch confirms what it is sent': 'ສະເພາະເຈົ້າຂອງຮັບສິນຄ້າເຂົ້າໄດ້; ສາຂາຢືນຢັນສິ່ງທີ່ສົ່ງມາ',
  'only the super admin can change a branch': 'ສະເພາະຜູ້ດູແລສູງສຸດແກ້ໄຂສາຂາໄດ້',
  'only the super admin can change the baht rate': 'ສະເພາະຜູ້ດູແລສູງສຸດປ່ຽນອັດຕາເງິນບາດໄດ້',
  'only the super admin can change the margin': 'ສະເພາະຜູ້ດູແລສູງສຸດປ່ຽນອັດຕາກຳໄລໄດ້',
  'only the admins see the money': 'ສະເພາະຜູ້ດູແລເບິ່ງລາຍຮັບໄດ້',
  'only the super admin can compare branches': 'ສະເພາະຜູ້ດູແລສູງສຸດປຽບທຽບສາຂາໄດ້',
  'only the super admin can refresh the baht rate': 'ສະເພາະຜູ້ດູແລສູງສຸດອັບເດດອັດຕາເງິນບາດໄດ້',
  'only the super admin can see every branch': 'ສະເພາະຜູ້ດູແລສູງສຸດເບິ່ງທຸກສາຂາໄດ້',
  'only the super admin sees the activity log': 'ສະເພາະຜູ້ດູແລສູງສຸດເບິ່ງບັນທຶກການເຄື່ອນໄຫວໄດ້',
  'the activity log cannot be changed': 'ບັນທຶກການເຄື່ອນໄຫວແກ້ໄຂບໍ່ໄດ້',
  'you can only see your own branch': 'ທ່ານເບິ່ງໄດ້ສະເພາະສາຂາຂອງຕົນ',
  // People and branches
  'email is not valid': 'ອີເມວບໍ່ຖືກຕ້ອງ',
  'no invitation for this email': 'ບໍ່ມີຄຳເຊີນສຳລັບອີເມວນີ້',
  'no one with this email': 'ບໍ່ມີຜູ້ໃຊ້ອີເມວນີ້',
  'the main super admin cannot be removed': 'ລຶບຜູ້ດູແລສູງສຸດຫຼັກບໍ່ໄດ້',
  'they are already in that branch': 'ຄົນນີ້ຢູ່ສາຂານັ້ນແລ້ວ',
  'you cannot remove this person': 'ທ່ານລຶບຄົນນີ້ບໍ່ໄດ້',
  'you cannot remove yourself': 'ທ່ານລຶບຕົນເອງບໍ່ໄດ້',
  'you cannot see these people': 'ທ່ານເບິ່ງລາຍຊື່ຄົນເຫຼົ່ານີ້ບໍ່ໄດ້',
  'branch not found': 'ບໍ່ພົບສາຂາ',
  'branch name is needed': 'ໃສ່ຊື່ສາຂາ',
  'pick a branch': 'ເລືອກສາຂາ',
  'choose the branch': 'ເລືອກສາຂາ',
  'choose the branch that receives this stock': 'ເລືອກສາຂາທີ່ຮັບສິນຄ້ານີ້',
  'choose the branch that sells': 'ເລືອກສາຂາທີ່ຂາຍ',
  'choose the branch they go to': 'ເລືອກສາຂາປາຍທາງ',
  'choose the branch they leave': 'ເລືອກສາຂາຕົ້ນທາງ',
  'email is not set up (RESEND_API_KEY, EMAIL_FROM)': 'ຍັງບໍ່ໄດ້ຕັ້ງຄ່າການສົ່ງອີເມວ (RESEND_API_KEY, EMAIL_FROM)',
  'the email service could not be reached': 'ຕິດຕໍ່ລະບົບສົ່ງອີເມວບໍ່ໄດ້',
  'email service answered {}': 'ລະບົບສົ່ງອີເມວຕອບກັບ {1}',
  // Phones
  'no phone with this IMEI': 'ບໍ່ພົບໂທລະສັບ IMEI ນີ້',
  'no phone with IMEI {} in your branch': 'ບໍ່ພົບໂທລະສັບ IMEI {1} ໃນສາຂາຂອງທ່ານ',
  'phone not found': 'ບໍ່ພົບໂທລະສັບ',
  'IMEI is not valid': 'IMEI ບໍ່ຖືກຕ້ອງ',
  'IMEI {} is not valid': 'IMEI {1} ບໍ່ຖືກຕ້ອງ',
  'IMEI {} is already on another phone': 'IMEI {1} ມີຢູ່ໃນໂທລະສັບອື່ນແລ້ວ',
  'a phone cannot go from {} to {}': 'ປ່ຽນສະຖານະໂທລະສັບຈາກ “{1}” ເປັນ “{2}” ບໍ່ໄດ້',
  'use a sale or delivery to move a phone to {}': 'ຕ້ອງເຮັດຜ່ານການຂາຍ ຫຼື ການສົ່ງ ຈຶ່ງປ່ຽນເປັນ “{1}” ໄດ້',
  'a phone that is {} cannot change branch': 'ໂທລະສັບສະຖານະ “{1}” ຍ້າຍສາຂາບໍ່ໄດ້',
  'phone {} cannot change branch now ({})': 'ໂທລະສັບ {1} ຍ້າຍສາຂາຕອນນີ້ບໍ່ໄດ້ ({2})',
  'phone {} is not in {}': 'ໂທລະສັບ {1} ບໍ່ໄດ້ຢູ່ {2}',
  'phone {} is not waiting to be confirmed': 'ໂທລະສັບ {1} ບໍ່ໄດ້ລໍຖ້າການຢືນຢັນ',
  'the phone is already in that branch': 'ໂທລະສັບຢູ່ສາຂານັ້ນແລ້ວ',
  'this phone belongs to another branch': 'ໂທລະສັບນີ້ເປັນຂອງສາຂາອື່ນ',
  'this phone is reserved for a buyer: send that order or cancel it first': 'ໂທລະສັບນີ້ຖືກຈອງໃຫ້ລູກຄ້າແລ້ວ: ສົ່ງ ຫຼື ຍົກເລີກລາຍການນັ້ນກ່ອນ',
  'confirm this phone on the incoming stock screen': 'ຢືນຢັນໂທລະສັບນີ້ໃນໜ້າສິນຄ້າກຳລັງມາ',
  'model not found': 'ບໍ່ພົບລຸ້ນນີ້',
  'model, storage and colour are needed': 'ໃສ່ລຸ້ນ, ຄວາມຈຳ ແລະ ສີ',
  // Receiving, moving and counting stock
  'each phone line needs its IMEIs': 'ໂທລະສັບແຕ່ລະແຖວຕ້ອງມີ IMEI',
  'phones need the supplier': 'ໂທລະສັບຕ້ອງມີຜູ້ສະໜອງ',
  'supplier name is needed': 'ໃສ່ຊື່ຜູ້ສະໜອງ',
  'supplier not found': 'ບໍ່ພົບຜູ້ສະໜອງ',
  'add phones or gadgets': 'ເພີ່ມໂທລະສັບ ຫຼື ອຸປະກອນເສີມ',
  'receive fewer at a time': 'ຈຳນວນຫຼາຍເກີນໄປ, ແບ່ງຮັບເປັນຫຼາຍເທື່ອ',
  'move fewer at a time': 'ຈຳນວນຫຼາຍເກີນໄປ, ແບ່ງຍ້າຍເປັນຫຼາຍເທື່ອ',
  'record one transfer per branch': 'ບັນທຶກການຍ້າຍເທື່ອລະສາຂາ',
  'scan what goes': 'ສະແກນສິນຄ້າທີ່ຈະສົ່ງໄປ',
  'tick what arrived': 'ໝາຍສິນຄ້າທີ່ມາຮອດ',
  'that delivery is already confirmed': 'ຢືນຢັນຮັບສິນຄ້າຊຸດນັ້ນແລ້ວ',
  'that delivery is not for your branch': 'ສິນຄ້າຊຸດນັ້ນບໍ່ແມ່ນຂອງສາຂາທ່ານ',
  'the count is 0 or more': 'ຈຳນວນຕ້ອງເປັນ 0 ຂຶ້ນໄປ',
  'the minimum stock is 0 or more': 'ຈຳນວນຕ່ຳສຸດໃນສາງຕ້ອງເປັນ 0 ຂຶ້ນໄປ',
  'write why the count changes': 'ຂຽນເຫດຜົນທີ່ແກ້ຈຳນວນ',
  'keeping the money is for broken ones: the count goes down': 'ການເກັບມູນຄ່າໄວ້ໃຊ້ກັບຂອງເສຍເທົ່ານັ້ນ: ຈຳນວນຕ້ອງຫຼຸດລົງ',
  'none left to carry the money: count them as lost instead': 'ບໍ່ມີຂອງເຫຼືອໃຫ້ຮັບມູນຄ່າ: ໃຫ້ນັບເປັນຂອງເສຍຫາຍແທນ',
  // Gadgets
  'gadget not found': 'ບໍ່ພົບອຸປະກອນເສີມ',
  'gadget sale not found': 'ບໍ່ພົບລາຍການຂາຍອຸປະກອນເສີມ',
  'add at least one gadget': 'ເພີ່ມອຸປະກອນເສີມຢ່າງໜ້ອຍ 1 ລາຍການ',
  'pick the gadget on each line': 'ເລືອກອຸປະກອນເສີມໃນແຕ່ລະແຖວ',
  'pick the kind of gadget': 'ເລືອກປະເພດອຸປະກອນເສີມ',
  "write the gadget's name": 'ໃສ່ຊື່ອຸປະກອນເສີມ',
  'the gadget list is not valid': 'ລາຍການອຸປະກອນເສີມບໍ່ຖືກຕ້ອງ',
  'the quantity is 1 or more': 'ຈຳນວນຕ້ອງເປັນ 1 ຂຶ້ນໄປ',
  'only {} left of {}': '{2} ເຫຼືອພຽງ {1}',
  'a free gift goes with a phone': 'ຂອງແຖມຕ້ອງໄປພ້ອມກັບໂທລະສັບ',
  // Prices and money
  'write the price': 'ໃສ່ລາຄາ',
  'write the price of {}': 'ໃສ່ລາຄາຂອງ {1}',
  'write the price of each gadget': 'ໃສ່ລາຄາຂອງອຸປະກອນເສີມແຕ່ລະອັນ',
  'write the buying price': 'ໃສ່ລາຄາຊື້',
  'write the exchange rate': 'ໃສ່ອັດຕາແລກປ່ຽນ',
  'price is below the floor price set by the admin': 'ລາຄາຕ່ຳກວ່າລາຄາຕ່ຳສຸດທີ່ຜູ້ດູແລຕັ້ງໄວ້',
  'the price of {} is below the floor price set by the admin': 'ລາຄາຂອງ {1} ຕ່ຳກວ່າລາຄາຕ່ຳສຸດທີ່ຜູ້ດູແລຕັ້ງໄວ້',
  "the price is below this phone's lowest price ({} kip)": 'ລາຄາຕ່ຳກວ່າລາຄາຕ່ຳສຸດຂອງເຄື່ອງນີ້ ({1} ກີບ)',
  'the lowest price of {} is above its selling price': 'ລາຄາຕ່ຳສຸດຂອງ {1} ສູງກວ່າລາຄາຂາຍ',
  'the floor price is above the selling price': 'ລາຄາຕ່ຳສຸດສູງກວ່າລາຄາຂາຍ',
  'the margin is 0 to 100%': 'ອັດຕາກຳໄລຕ້ອງຢູ່ລະຫວ່າງ 0 ຫາ 100%',
  'shipping cannot be below 0': 'ຄ່າຂົນສົ່ງຕ່ຳກວ່າ 0 ບໍ່ໄດ້',
  'the fee cannot be below 0': 'ຄ່າຂົນສົ່ງຕ່ຳກວ່າ 0 ບໍ່ໄດ້',
  'the fee is not valid': 'ຄ່າຂົນສົ່ງບໍ່ຖືກຕ້ອງ',
  'the currency is LAK or THB': 'ສະກຸນເງິນຕ້ອງເປັນ LAK ຫຼື THB',
  'the payment is in kip or baht': 'ຈ່າຍເປັນເງິນກີບ ຫຼື ເງິນບາດ',
  'COD is paid in kip': 'COD ຈ່າຍເປັນເງິນກີບ',
  'in-store payment is cash or bank transfer': 'ຂາຍໜ້າຮ້ານຈ່າຍເປັນເງິນສົດ ຫຼື ໂອນ',
  'walk-in payment is cash or transfer': 'ຂາຍໜ້າຮ້ານຈ່າຍເປັນເງິນສົດ ຫຼື ໂອນ',
  'online payment is bank transfer or COD': 'ຂາຍອອນລາຍຈ່າຍເປັນເງິນໂອນ ຫຼື COD',
  'payment is cash, transfer or COD': 'ຈ່າຍເປັນເງິນສົດ, ໂອນ ຫຼື COD',
  'the baht rate is missing: reload the page': 'ບໍ່ມີອັດຕາເງິນບາດ: ໂຫຼດໜ້ານີ້ໃໝ່',
  'the baht rate is not set right: ask the owner': 'ອັດຕາເງິນບາດຕັ້ງບໍ່ຖືກ: ແຈ້ງເຈົ້າຂອງຮ້ານ',
  'the baht rate is now {} kip: check the amount with the buyer and sell again': 'ດຽວນີ້ອັດຕາເງິນບາດແມ່ນ {1} ກີບ: ກວດຍອດເງິນກັບລູກຄ້າ ແລ້ວຂາຍໃໝ່',
  'there is no baht rate yet: ask the owner to set it': 'ຍັງບໍ່ມີອັດຕາເງິນບາດ: ໃຫ້ເຈົ້າຂອງຮ້ານຕັ້ງກ່ອນ',
  'the BCEL rate does not look right': 'ອັດຕາຂອງ BCEL ເບິ່ງຄືບໍ່ຖືກຕ້ອງ',
  'could not read the rate from bcel.com.la; try again later or type it by hand': 'ອ່ານອັດຕາຈາກ bcel.com.la ບໍ່ໄດ້; ລອງໃໝ່ພາຍຫຼັງ ຫຼື ພິມໃສ່ເອງ',
  'the extra is 0 to 200 kip for each baht': 'ສ່ວນບວກເພີ່ມຕ້ອງຢູ່ລະຫວ່າງ 0 ຫາ 200 ກີບ ຕໍ່ 1 ບາດ',
  'the rate is kip for 1 baht, e.g. 678.91': 'ໃສ່ອັດຕາເປັນກີບຕໍ່ 1 ບາດ ເຊັ່ນ 678.91',
  // Deposits
  'a deposit goes with COD: the courier collects the rest': 'ມັດຈຳໃຊ້ກັບ COD ເທົ່ານັ້ນ: ຂົນສົ່ງເກັບສ່ວນທີ່ເຫຼືອ',
  'the deposit cannot be below 0': 'ເງິນມັດຈຳຕ່ຳກວ່າ 0 ບໍ່ໄດ້',
  'the deposit is not valid': 'ເງິນມັດຈຳບໍ່ຖືກຕ້ອງ',
  'the deposit must be less than the total': 'ມັດຈຳຕ້ອງໜ້ອຍກວ່າຍອດລວມ',
  'nothing was paid before sending: there is nothing to keep': 'ບໍ່ມີການຈ່າຍເງິນກ່ອນສົ່ງ: ບໍ່ມີເງິນໃຫ້ຫັກໄວ້',
  'the shop keeps 0 to 100%': 'ຮ້ານຫັກໄວ້ໄດ້ 0 ຫາ 100%',
  'the shop keeps 15, 20 or 30%': 'ຮ້ານຫັກໄວ້ໄດ້ 15, 20 ຫຼື 30%',
  // Parcels
  'delivery not found': 'ບໍ່ພົບລາຍການສົ່ງ',
  'delivery is already {}': 'ລາຍການສົ່ງນີ້ “{1}” ແລ້ວ',
  'the parcel is already {}': 'ພັດສະດຸນີ້ “{1}” ແລ້ວ',
  'the buyer does not have it yet: mark the parcel as failed instead': 'ລູກຄ້າຍັງບໍ່ໄດ້ຮັບເຄື່ອງ: ໃຫ້ໝາຍພັດສະດຸວ່າສົ່ງບໍ່ສຳເລັດແທນ',
  'courier not found': 'ບໍ່ພົບບໍລິສັດຂົນສົ່ງ',
  'pick a courier': 'ເລືອກບໍລິສັດຂົນສົ່ງ',
  'pick the province and district': 'ເລືອກແຂວງ ແລະ ເມືອງ',
  'write the courier branch': 'ໃສ່ສາຂາຂົນສົ່ງ',
  "the courier needs the buyer's phone number": 'ຂົນສົ່ງຕ້ອງການເບີໂທຂອງລູກຄ້າ',
  'every parcel must belong to this courier, your branch, and be waiting for COD': 'ທຸກພັດສະດຸຕ້ອງເປັນຂອງຂົນສົ່ງນີ້, ຂອງສາຂາທ່ານ ແລະ ກຳລັງລໍຖ້າເງິນ COD',
  'take the photo of the packed parcel first': 'ຖ່າຍຮູບພັດສະດຸທີ່ແພັກແລ້ວກ່ອນ',
  'a parcel keeps 12 photos at most': 'ພັດສະດຸໜຶ່ງເກັບຮູບໄດ້ສູງສຸດ 12 ຮູບ',
  'the photo is of the packed parcel or of the delivery': 'ຮູບຕ້ອງເປັນຮູບຕອນແພັກ ຫຼື ຕອນສົ່ງ',
  "the photo is not in the parcel's folder": 'ຮູບນີ້ບໍ່ແມ່ນຂອງພັດສະດຸນີ້',
  "the photo is not in the gadget's folder": 'ຮູບນີ້ບໍ່ແມ່ນຂອງອຸປະກອນນີ້',
  'upload the photo first': 'ອັບໂຫຼດຮູບກ່ອນ',
  'choose a photo': 'ເລືອກໄຟລ໌ຮູບພາບ',
  'the photo could not be read': 'ອ່ານຮູບນີ້ບໍ່ໄດ້',
  // Bills, returns and warranty
  'bill not found': 'ບໍ່ພົບໃບບິນ',
  'this bill is not genuine': 'ໃບບິນນີ້ບໍ່ແມ່ນຂອງແທ້',
  'this was already taken back': 'ລາຍການນີ້ຮັບຄືນແລ້ວ',
  'write why it came back': 'ຂຽນເຫດຜົນທີ່ສົ່ງຄືນ',
  'write why the phone came back': 'ຂຽນເຫດຜົນທີ່ສົ່ງໂທລະສັບຄືນ',
  'claim not found': 'ບໍ່ພົບລາຍການເຄມ',
  'this claim is already done': 'ການເຄມນີ້ປິດແລ້ວ',
  'write what is wrong with the phone': 'ຂຽນອາການເສຍຂອງໂທລະສັບ',
  'write what the shop did': 'ຂຽນສິ່ງທີ່ຮ້ານໄດ້ເຮັດ',
  'the warranty is {}': 'ການຮັບປະກັນ: {1}',
  'the warranty is 0 to 3650 days': 'ໄລຍະຮັບປະກັນຕ້ອງຢູ່ລະຫວ່າງ 0 ຫາ 3650 ມື້',
  // Dates and lists
  'dates look like 2026-12-31': 'ຮູບແບບວັນທີ: 2026-12-31',
  'period must be today, 7d, month or year': 'ໄລຍະເວລາບໍ່ຖືກຕ້ອງ',
  'period must be today, 7d, month, year or custom': 'ໄລຍະເວລາບໍ່ຖືກຕ້ອງ',
  'pick the first and the last day': 'ເລືອກມື້ທຳອິດ ແລະ ມື້ສຸດທ້າຍ',
  'the last day is before the first day': 'ມື້ສຸດທ້າຍຢູ່ກ່ອນມື້ທຳອິດ',
  'pick 2 years at most': 'ເລືອກໄດ້ສູງສຸດ 2 ປີ',
  'area is not valid': 'ໝວດບໍ່ຖືກຕ້ອງ',
  'area must be sale, money, stock, people, setup or access': 'ໝວດບໍ່ຖືກຕ້ອງ',
  'before is not valid': 'ຂໍ້ມູນທີ່ຂໍບໍ່ຖືກຕ້ອງ',
  // Printer
  'the printer needs a name': 'ໃສ່ຊື່ເຄື່ອງພິມ',
  "type the printer's Wi-Fi address, like 192.168.1.100": 'ໃສ່ທີ່ຢູ່ (IP) ຂອງເຄື່ອງພິມ ເຊັ່ນ 192.168.1.100',
  'save the printer first': 'ບັນທຶກເຄື່ອງພິມກ່ອນ',
  'this printer belongs to another branch': 'ເຄື່ອງພິມນີ້ເປັນຂອງສາຂາອື່ນ',
  'this branch has no receipt printer yet': 'ສາຂານີ້ຍັງບໍ່ມີເຄື່ອງພິມໃບບິນ',
  "the printer's computer is off or not connected": 'ຄອມພິວເຕີຂອງເຄື່ອງພິມປິດຢູ່ ຫຼື ບໍ່ໄດ້ເຊື່ອມຕໍ່',
  'too many receipts are waiting to print': 'ມີໃບບິນລໍຖ້າພິມຫຼາຍເກີນໄປ',
  'this receipt cannot be printed': 'ພິມໃບບິນນີ້ບໍ່ໄດ້',
  'no such print job': 'ບໍ່ພົບວຽກພິມນີ້',
  // Notifications
  'notifications are not set up on the server yet': 'ເຊີບເວີຍັງບໍ່ໄດ້ຕັ້ງຄ່າການແຈ້ງເຕືອນ',
  'this app cannot get notifications': 'ແອັບນີ້ຮັບການແຈ້ງເຕືອນບໍ່ໄດ້',
  'this browser cannot get notifications': 'ບຣາວເຊີນີ້ຮັບການແຈ້ງເຕືອນບໍ່ໄດ້',
  "this browser's notification address is not accepted": 'ບຣາວເຊີນີ້ໃຊ້ຮັບການແຈ້ງເຕືອນບໍ່ໄດ້',
  'which browser?': 'ບໍ່ຮູ້ວ່າແມ່ນບຣາວເຊີໃດ',
  // The internet and the sign-in service (Supabase)
  'no internet': 'ເຊື່ອມຕໍ່ບໍ່ໄດ້. ກວດອິນເຕີເນັດ ແລ້ວລອງໃໝ່.',
  'Token has expired or is invalid': 'ລະຫັດບໍ່ຖືກຕ້ອງ ຫຼື ໝົດອາຍຸແລ້ວ. ຂໍລະຫັດໃໝ່.',
  'Invalid login credentials': 'ອີເມວ ຫຼື ລະຫັດຜ່ານບໍ່ຖືກຕ້ອງ',
  'Invalid TOTP code entered': 'ລະຫັດຈາກແອັບບໍ່ຖືກຕ້ອງ. ໃສ່ລະຫັດທີ່ສະແດງຢູ່ຕອນນີ້.',
  'For security purposes, you can only request this after {} seconds.': 'ເພື່ອຄວາມປອດໄພ, ລໍຖ້າອີກ {1} ວິນາທີ ແລ້ວລອງໃໝ່',
  'email rate limit exceeded': 'ສົ່ງອີເມວຫຼາຍເກີນໄປ, ລໍຖ້າຈັກໜ້ອຍ ແລ້ວລອງໃໝ່',
  'Request rate limit reached': 'ລອງຫຼາຍເທື່ອເກີນໄປ, ລໍຖ້າຈັກໜ້ອຍ ແລ້ວລອງໃໝ່',
  'Signups not allowed for otp': 'ອີເມວນີ້ຍັງບໍ່ໄດ້ຖືກເຊີນເຂົ້າຮ້ານ',
  'Signups not allowed for this instance': 'ອີເມວນີ້ຍັງບໍ່ໄດ້ຖືກເຊີນເຂົ້າຮ້ານ',
  'Unable to validate email address: invalid format': 'ອີເມວບໍ່ຖືກຕ້ອງ',
  'Email address {} is invalid': 'ອີເມວ {1} ບໍ່ຖືກຕ້ອງ',
  'Error sending {} email': 'ສົ່ງອີເມວບໍ່ໄດ້, ກະລຸນາລອງໃໝ່',
  'captcha protection: {}': 'ກວດສອບວ່າທ່ານບໍ່ແມ່ນບອທບໍ່ຜ່ານ. ໂຫຼດໜ້ານີ້ໃໝ່ ແລ້ວລອງອີກ.',
};

// States that come inside a message as the database writes them.
const DEVICE_STATES = ['incoming', 'intake', 'in_stock', 'reserved', 'out_for_delivery', 'sold', 'quarantine', 'returned', 'in_repair', 'supplier_return', 'written_off'] as const;
const STATES: Record<string, string> = {
  ...Object.fromEntries(DEVICE_STATES.map((s) => [s, TEXT.lo[`st_${s}`]])),
  packed: 'ແພັກແລ້ວ', received_by_buyer: 'ລູກຄ້າຮັບແລ້ວ', completed: 'ສຳເລັດ', failed: 'ສົ່ງບໍ່ສຳເລັດ', returning: 'ກຳລັງສົ່ງຄືນ', delivered: 'ສົ່ງຮອດແລ້ວ',
  none: 'ບໍ່ມີ', expired: 'ໝົດອາຍຸແລ້ວ', pending: 'ຍັງບໍ່ທັນເລີ່ມ', void: 'ໃຊ້ບໍ່ໄດ້ແລ້ວ', cancelled: 'ຍົກເລີກແລ້ວ',
};

const PATTERNS = Object.entries(LO).filter(([en]) => en.includes('{}')).map(([en, lo]) => ({
  re: new RegExp(`^${en.split('{}').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)')}$`, 's'), lo,
}));

// How each browser says that the internet did not answer.
const OFFLINE = /^(Failed to fetch|Load failed|Network ?Error.*|NetworkError when.*|The Internet connection appears.*|The network connection was lost.*|fetch failed)$/i;

/** The Lao for a known message, or null. */
export function laoError(message: string): string | null {
  if (Object.hasOwn(LO, message)) return LO[message];
  if (OFFLINE.test(message)) return LO['no internet'];
  for (const { re, lo } of PATTERNS) {
    const m = re.exec(message);
    if (m) return lo.replace(/\{(\d)\}/g, (_, n) => (Object.hasOwn(STATES, m[n]) ? STATES[m[n]] : m[n]));
  }
  return null;
}

/** An error in the person's language. One nobody foresaw keeps its own words, after a Lao sentence. */
export function errorText(message: string, lang: Lang): string {
  if (lang === 'en') return message ? (OFFLINE.test(message) ? 'No connection. Check the internet and try again.' : message) : 'something went wrong, please try again';
  if (/[\u0e80-\u0eff]/.test(message) && laoError(message) === null) return message; // already Lao
  return laoError(message) ?? `${LO['something went wrong, please try again']}${message ? ` (${message})` : ''}`;
}
