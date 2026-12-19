import { useState } from 'react';
import { ArrowLeft, Boxes, KeyRound, LoaderCircle, Mail, MapPinned, Moon, ScanBarcode, Smartphone, Sun, Truck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useTheme } from '../lib/theme';
import { PhoneArt } from '../components/PhoneArt';
import { Turnstile } from '../components/Turnstile';

// Email code sign-in. Only invited emails get into the shop. The code's length
// is a Supabase Auth setting (Email OTP length, 6 to 10 digits): the page takes
// whatever length the email has.
const MIN_CODE = 6;
const MAX_CODE = 10;
// With a Turnstile site key, "Send code" first checks that a person is asking
// (Supabase > Authentication > Attack Protection > CAPTCHA, provider Turnstile).
const CAPTCHA_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '';
export function Login() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const { resolved, toggle } = useTheme();

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: CAPTCHA_SITE_KEY ? { captchaToken: captcha ?? undefined } : undefined,
    });
    setBusy(false);
    setCaptchaRound((n) => n + 1); // a token works once
    if (error) setError(error.message);
    else setSent(true);
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setError(error.message);
  }

  return (
    <div className="login">
      <aside className="login-brand">
        <div className="brand">
          <span className="brand-mark"><Smartphone size={19} /></span>
          <span className="brand-name" style={{ color: '#e6edf3' }}>Touvang Shop</span>
        </div>
        <div className="login-art" aria-hidden="true">
          <PhoneArt colour="Cosmic Orange" pro size={230} />
          <PhoneArt colour="Deep Blue" pro size={190} />
        </div>
        <div>
          <h2>ສາງ, ການຂາຍ ແລະ COD ທຸກສາຂາ</h2>
          <p>Stock, sales and COD for every branch. Every phone tracked by IMEI from the supplier to the customer.</p>
        </div>
        <div className="login-points">
          <div><Boxes size={20} /> Stock by model and IMEI</div>
          <div><ScanBarcode size={20} /> Scan barcodes and QR codes</div>
          <div><Truck size={20} /> COD money from couriers</div>
          <div><MapPinned size={20} /> Branches on the map</div>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-card">
          <div className="login-top">
            <span className="brand-mark" style={{ width: 44, height: 44, borderRadius: 13 }}><Smartphone size={22} /></span>
            <button type="button" className="tool-btn" onClick={toggle} aria-label="Light or dark">
              {resolved === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
          <div>
            <h1>Touvang Shop</h1>
            <p className="muted" style={{ marginTop: 4 }}>ເຂົ້າສູ່ລະບົບ · Sign in</p>
          </div>
          {!sent ? (
            <form onSubmit={send} className="form">
              <div className="field">
                <label className="field-label" htmlFor="login-email">ອີເມວ · Email</label>
                <div className="control with-icon">
                  <Mail className="control-icon" size={18} aria-hidden />
                  <input id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </div>
              </div>
              {CAPTCHA_SITE_KEY && <Turnstile siteKey={CAPTCHA_SITE_KEY} round={captchaRound} onToken={setCaptcha} />}
              <button className="btn primary lg block" disabled={busy || (!!CAPTCHA_SITE_KEY && !captcha)}>
                {busy && <LoaderCircle className="spin" size={18} />} ສົ່ງລະຫັດ · Send code
              </button>
            </form>
          ) : (
            <form onSubmit={verify} className="form">
              <p className="muted small">ລະຫັດຖືກສົ່ງໄປ · Code sent to <b className="login-email">{email}</b></p>
              <div className="field">
                <label className="field-label" htmlFor="login-code">ລະຫັດຈາກອີເມວ · Code from the email</label>
                <div className="control with-icon">
                  <KeyRound className="control-icon" size={18} aria-hidden />
                  <input id="login-code" className="mono" inputMode="numeric" autoComplete="one-time-code" required value={code} maxLength={MAX_CODE}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, MAX_CODE))} style={{ letterSpacing: '0.3em', fontSize: 20 }} autoFocus />
                </div>
              </div>
              <button className="btn primary lg block" disabled={busy || code.length < MIN_CODE}>
                {busy && <LoaderCircle className="spin" size={18} />} ເຂົ້າສູ່ລະບົບ · Sign in
              </button>
              <button type="button" className="btn ghost login-back" onClick={() => { setSent(false); setCode(''); }}>
                <ArrowLeft size={18} /> <span className="ellipsis">{email}</span>
              </button>
            </form>
          )}
          {error && <div className="alert tone-danger" role="alert">{error}</div>}
        </div>
      </main>
    </div>
  );
}
