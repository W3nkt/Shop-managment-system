// The invitation email: sent through Resend (https://resend.com) when a person
// is invited. Lao first, English under it, like the sign-in screen.
// Needs the RESEND_API_KEY secret and a sender on a domain verified in Resend
// (EMAIL_FROM); without them the invite still works and the person signs in
// from the shop's address as before.
import { ANDROID_APP_URL, IOS_APP_URL } from '@stock/shared';

export interface InviteEmail {
  to: string;
  name: string | null;
  role: 'super_admin' | 'branch_admin' | 'staff';
  branch: string | null;
  invitedBy: string | null;
  /** The shop's address, where they sign in. */
  appUrl: string;
}

const SHOP = 'Touvang Shop';
const LOGO = 'https://touvangshop.com/apple-touch-icon.png';
const DEVELOPER_URL = 'https://jongkalab.com/';
const INK = '#0D1217';
const LIME = '#A3E635';
const FONT = "'Noto Sans Lao','Phetsarath OT','Saysettha OT','Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const ROLE: Record<InviteEmail['role'], { lo: string; en: string }> = {
  super_admin: { lo: 'ຜູ້ດູແລສູງສຸດ', en: 'Super admin' },
  branch_admin: { lo: 'ຜູ້ດູແລສາຂາ', en: 'Branch admin' },
  staff: { lo: 'ພະນັກງານ', en: 'Staff' },
};

// What each position does in the shop, one line each.
const DOES: Record<InviteEmail['role'], { lo: string; en: string }> = {
  super_admin: { lo: 'ເບິ່ງ ແລະ ຈັດການທຸກສາຂາ, ສິນຄ້າ, ລາຄາ ແລະ ຄົນ.', en: 'Sees and runs every branch, the stock, prices and people.' },
  branch_admin: { lo: 'ຢືນຢັນສິນຄ້າທີ່ສົ່ງມາ, ຂາຍ, ແລະ ດູແລທີມງານຂອງສາຂາ.', en: 'Confirms stock sent to the branch, sells, and looks after its team.' },
  staff: { lo: 'ກວດເຄື່ອງ, ຂາຍໜ້າຮ້ານ ແລະ ສົ່ງເຄື່ອງ.', en: 'Checks phones, sells at the counter and sends parcels.' },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** The sign-in link: the shop's address with the email filled in. */
export function signInLink(appUrl: string, email: string) {
  return `${appUrl.replace(/\/$/, '')}/?email=${encodeURIComponent(email)}`;
}

export function inviteSubject() {
  return `ທ່ານໄດ້ຮັບເຊີນເຂົ້າ ${SHOP} · You're invited to ${SHOP}`;
}

export function inviteHtml(m: InviteEmail): string {
  const link = signInLink(m.appUrl, m.to);
  const role = ROLE[m.role];
  const does = DOES[m.role];
  const hello = m.name ? esc(m.name) : '';
  const by = m.invitedBy ? esc(m.invitedBy) : null;
  const row = (labelLo: string, labelEn: string, value: string) => `
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#6B7280;font-size:13px;width:42%;vertical-align:top;">${labelLo}<br><span style="font-size:12px;">${labelEn}</span></td>
                <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:${INK};font-size:15px;font-weight:600;vertical-align:top;">${value}</td>
              </tr>`;
  const steps = (list: string[][]) => list.map(([lo, en], i) => `<tr>
                  <td style="width:30px;vertical-align:top;padding:6px 0;"><div style="width:22px;height:22px;border-radius:11px;background:${INK};color:${LIME};font-size:12px;font-weight:700;text-align:center;line-height:22px;">${i + 1}</div></td>
                  <td style="vertical-align:top;padding:6px 0;color:#374151;font-size:14px;line-height:1.55;">${lo}<br><span style="color:#6B7280;font-size:13px;">${en}</span></td>
                </tr>`).join('');
  return `<!DOCTYPE html>
<html lang="lo">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${esc(inviteSubject())}</title>
</head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:${FONT};-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${by ? `${by} ເຊີນທ່ານເປັນ${role.lo}` : `ທ່ານໄດ້ຮັບເຊີນເປັນ${role.lo}`} · ${by ? `${by} invited you as ${role.en}` : `You're invited as ${role.en}`}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
          <!-- the shop's band -->
          <tr>
            <td style="background:${INK};border-radius:20px 20px 0 0;padding:28px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;"><img src="${LOGO}" width="52" height="52" alt="${SHOP}" style="display:block;border:0;border-radius:13px;"></td>
                  <td style="vertical-align:middle;padding-left:14px;">
                    <div style="color:#FFFFFF;font-size:20px;font-weight:700;line-height:1.2;">${SHOP}</div>
                    <div style="color:${LIME};font-size:13px;line-height:1.5;">ລະບົບຈັດການຮ້ານ · Shop management</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- the invitation -->
          <tr>
            <td style="background:#FFFFFF;padding:32px;border-radius:0 0 20px 20px;">
              <h1 style="margin:0 0 6px;color:${INK};font-size:22px;line-height:1.4;">ສະບາຍດີ${hello ? ` ${hello}` : ''} 👋</h1>
              <p style="margin:0 0 4px;color:#374151;font-size:15px;line-height:1.7;">
                ${by ? `<b>${by}</b> ເຊີນທ່ານເຂົ້າຮ່ວມທີມ ${SHOP}.` : `ທ່ານໄດ້ຮັບເຊີນເຂົ້າຮ່ວມທີມ ${SHOP}.`}
              </p>
              <p style="margin:0 0 24px;color:#6B7280;font-size:14px;line-height:1.6;">
                ${hello ? `Hello ${hello}, ` : 'Hello, '}${by ? `<b>${by}</b> invited you to join the ${SHOP} team.` : `you're invited to join the ${SHOP} team.`}
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;border:1px solid #E5E7EB;border-radius:14px;">
                <tr>
                  <td style="padding:8px 20px 12px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row('ຕຳແໜ່ງ', 'Position', `${role.lo}<br><span style="font-weight:400;color:#6B7280;font-size:13px;">${role.en}</span>`)}${row('ສາຂາ', 'Branch', m.branch ? esc(m.branch) : 'ທຸກສາຂາ<br><span style="font-weight:400;color:#6B7280;font-size:13px;">Every branch</span>')}${row('ອີເມວເຂົ້າລະບົບ', 'Sign-in email', `<span style="word-break:break-all;">${esc(m.to)}</span>`)}
                    </table>
                    <p style="margin:12px 0 0;color:#374151;font-size:13px;line-height:1.6;">${does.lo}<br><span style="color:#6B7280;">${does.en}</span></p>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:28px 0 8px;">
                <tr>
                  <td align="center">
                    <a href="${esc(link)}" style="display:inline-block;background:${LIME};color:${INK};text-decoration:none;font-size:16px;font-weight:700;line-height:1.3;padding:15px 34px;border-radius:12px;">ເຂົ້າສູ່ລະບົບ · Sign in</a>
                  </td>
                </tr>
              </table>

              <p style="margin:24px 0 8px;color:${INK};font-size:14px;font-weight:700;">ວິທີເຂົ້າລະບົບ · How to sign in</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                ${steps([
                  ['ກົດປຸ່ມຂ້າງເທິງ (ອີເມວຂອງທ່ານຖືກໃສ່ໃຫ້ແລ້ວ).', 'Tap the button above (your email is filled in).'],
                  ['ກົດ "ສົ່ງລະຫັດ": ພວກເຮົາຈະສົ່ງລະຫັດໄປທີ່ອີເມວນີ້.', 'Tap “Send code”: we email a sign-in code to this address.'],
                  ['ໃສ່ລະຫັດ ແລ້ວທ່ານກໍ່ເຂົ້າໃຊ້ໄດ້. ບໍ່ຕ້ອງມີລະຫັດຜ່ານ.', 'Type the code and you are in. No password needed.'],
                ])}
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:28px 0 0;background:#F8FAFC;border:1px solid #E5E7EB;border-radius:14px;">
                <tr>
                  <td style="padding:20px;">
                    <p style="margin:0 0 8px;color:${INK};font-size:14px;font-weight:700;">ດາວໂຫຼດແອັບ · Get the app</p>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                ${steps([
                  ['ກົດປຸ່ມຂອງໂທລະສັບທ່ານ ແລ້ວຕິດຕັ້ງແອັບ.', 'Tap the button for your phone and install the app.'],
                  ['Android: ເປີດໄຟລ໌ທີ່ດາວໂຫຼດ ແລະ ອະນຸຍາດໃຫ້ຕິດຕັ້ງ ຖ້າໂທລະສັບຖາມ.', 'Android: open the downloaded file, and allow the install if your phone asks.'],
                  ['ເປີດແອັບ ແລ້ວເຂົ້າລະບົບດ້ວຍອີເມວນີ້.', 'Open the app and sign in with this email address.'],
                ])}
                    </table>
                    <p style="margin:14px 0 4px;text-align:center;"><a href="${IOS_APP_URL}" style="display:inline-block;background:${INK};color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;line-height:1.3;padding:13px 28px;border-radius:12px;">iPhone · iPad</a></p>
                    <p style="margin:14px 0 4px;text-align:center;"><a href="${ANDROID_APP_URL}" style="display:inline-block;background:${INK};color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:700;line-height:1.3;padding:13px 28px;border-radius:12px;">Android</a></p>
                  </td>
                </tr>
              </table>

              <p style="margin:24px 0 0;color:#6B7280;font-size:12px;line-height:1.6;">
                ຖ້າປຸ່ມບໍ່ເຮັດວຽກ, ເປີດລິ້ງນີ້ · If the button does not work, open this link:<br>
                ເຂົ້າສູ່ລະບົບ · Sign in: <a href="${esc(link)}" style="color:#4D7C0F;word-break:break-all;">${esc(link)}</a><br>
                iPhone · iPad: <a href="${IOS_APP_URL}" style="color:#4D7C0F;word-break:break-all;">${IOS_APP_URL}</a><br>
                Android: <a href="${ANDROID_APP_URL}" style="color:#4D7C0F;word-break:break-all;">${ANDROID_APP_URL}</a>
              </p>
            </td>
          </tr>
          <!-- footer -->
          <tr>
            <td style="padding:20px 32px;text-align:center;color:#94A3B8;font-size:12px;line-height:1.7;">
              ຖ້າທ່ານບໍ່ໄດ້ຄາດຫວັງອີເມວນີ້, ທ່ານສາມາດລຶບມັນໄດ້.<br>
              If you did not expect this email, you can ignore it.<br>
              ${SHOP} · ພັດທະນາໂດຍ · Developed by <a href="${DEVELOPER_URL}" style="color:#64748B;">Jongka Lab</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function inviteText(m: InviteEmail): string {
  const role = ROLE[m.role];
  const link = signInLink(m.appUrl, m.to);
  return [
    `ສະບາຍດີ${m.name ? ` ${m.name}` : ''} · Hello${m.name ? ` ${m.name}` : ''}`,
    '',
    m.invitedBy ? `${m.invitedBy} ເຊີນທ່ານເຂົ້າຮ່ວມທີມ ${SHOP}.` : `ທ່ານໄດ້ຮັບເຊີນເຂົ້າຮ່ວມທີມ ${SHOP}.`,
    m.invitedBy ? `${m.invitedBy} invited you to join the ${SHOP} team.` : `You're invited to join the ${SHOP} team.`,
    '',
    `ຕຳແໜ່ງ · Position: ${role.lo} · ${role.en}`,
    `ສາຂາ · Branch: ${m.branch ?? 'ທຸກສາຂາ · Every branch'}`,
    `ອີເມວເຂົ້າລະບົບ · Sign-in email: ${m.to}`,
    '',
    `ເຂົ້າສູ່ລະບົບ · Sign in: ${link}`,
    'ໃສ່ລະຫັດທີ່ພວກເຮົາສົ່ງໄປອີເມວນີ້. ບໍ່ຕ້ອງມີລະຫັດຜ່ານ.',
    'Type the code we email to this address. No password needed.',
    '',
    'ດາວໂຫຼດແອັບ · Get the app',
    `iPhone · iPad: ${IOS_APP_URL}`,
    `Android: ${ANDROID_APP_URL}`,
    'ເຂົ້າລະບົບດ້ວຍອີເມວນີ້ · Sign in with this email address.',
    '',
    `${SHOP} · Developed by Jongka Lab (${DEVELOPER_URL})`,
  ].join('\n');
}

export type SendResult = { sent: true } | { sent: false; reason: string };

/** Sends the invitation. Never throws: the invite stands whether or not the email goes. */
export async function sendInviteEmail(env: { RESEND_API_KEY?: string; EMAIL_FROM?: string }, m: InviteEmail): Promise<SendResult> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return { sent: false, reason: 'email is not set up (RESEND_API_KEY, EMAIL_FROM)' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [m.to],
        subject: inviteSubject(),
        html: inviteHtml(m),
        text: inviteText(m),
        tags: [{ name: 'kind', value: 'invite' }],
      }),
    });
    if (res.ok) return { sent: true };
    const body = await res.json().catch(() => null) as { message?: string } | null;
    console.error('resend', res.status, body?.message);
    return { sent: false, reason: body?.message ?? `email service answered ${res.status}` };
  } catch (e) {
    console.error('resend', (e as Error).message);
    return { sent: false, reason: 'the email service could not be reached' };
  }
}
