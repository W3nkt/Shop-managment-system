// Where staff get the iPhone and iPad app: Apple's TestFlight first, then the
// shop's app in it. Used by the invitation email and the Settings page.
export const TESTFLIGHT_URL = 'https://apps.apple.com/app/testflight/id899247664';
export const IOS_APP_URL = 'https://testflight.apple.com/join/4kWfevmr';

/** The message an admin sends to staff, in Lao, with both links. */
export function iosAppMessage(): string {
  return [
    'ແອັບ Touvang Shop ສຳລັບ iPhone ແລະ iPad',
    '',
    '1. ຕິດຕັ້ງ TestFlight ຂອງ Apple ກ່ອນ (ຟຣີ):',
    TESTFLIGHT_URL,
    '',
    '2. ເປີດລິ້ງນີ້ໃນ iPhone ຫຼື iPad ແລ້ວກົດ Accept ແລະ Install:',
    IOS_APP_URL,
    '',
    '3. ເປີດແອັບ ແລ້ວເຂົ້າລະບົບດ້ວຍອີເມວທີ່ຮ້ານເຊີນທ່ານ.',
  ].join('\n');
}
