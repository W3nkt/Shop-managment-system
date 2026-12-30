// Where staff get the app: Apple's App Store (published in Laos), and for Android
// the APK of the newest GitHub release. Used by the invitation email and Settings.
export const IOS_APP_URL = 'https://apps.apple.com/la/app/touvang-shop/id6851584826';
export const ANDROID_APP_URL = 'https://github.com/W3nkt/Shop-managment-system/releases/latest/download/touvang-shop.apk';

/** The message an admin sends to staff, in Lao, with both links. */
export function staffAppMessage(): string {
  return [
    'ແອັບ Touvang Shop',
    '',
    'iPhone ແລະ iPad (App Store):',
    IOS_APP_URL,
    '',
    'Android:',
    ANDROID_APP_URL,
    'ດາວໂຫຼດແລ້ວເປີດໄຟລ໌ ແລະ ກົດ Install. ຖ້າໂທລະສັບຖາມ, ໃຫ້ອະນຸຍາດຕິດຕັ້ງແອັບຈາກແຫຼ່ງນີ້.',
    '',
    'ເປີດແອັບ ແລ້ວເຂົ້າລະບົບດ້ວຍອີເມວທີ່ຮ້ານເຊີນທ່ານ.',
  ].join('\n');
}
