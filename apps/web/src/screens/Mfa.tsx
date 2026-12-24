import { useEffect, useRef, useState } from 'react';
import { Copy, KeyRound, LoaderCircle, LogOut, ShieldCheck } from 'lucide-react';
import { say, supabase } from '../lib/supabase';

// The super admin's second sign-in step: a 6-digit code from an authenticator
// app (Google Authenticator, Microsoft Authenticator, 1Password…). The database
// refuses every super-admin action until this step is done (aal2), so this
// screen stands between sign-in and the app. The first time, it sets the app up.

type Step =
  | { kind: 'loading' }
  | { kind: 'enroll'; factorId: string; qr: string; secret: string }
  | { kind: 'verify'; factorId: string }
  | { kind: 'failed'; message: string };

export function MfaGate({ email, onDone }: { email: string; onDone: () => Promise<void> }) {
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const list = await supabase.auth.mfa.listFactors();
      if (list.error) return setStep({ kind: 'failed', message: say(list.error.message) });
      const ready = list.data.totp.find((f) => f.status === 'verified');
      if (ready) return setStep({ kind: 'verify', factorId: ready.id });
      // A set-up that was never finished: start again with a new key.
      for (const f of list.data.all.filter((x) => x.factor_type === 'totp' && x.status !== 'verified')) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const r = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'Touvang Shop' });
      if (r.error) return setStep({ kind: 'failed', message: say(r.error.message) });
      setStep({ kind: 'enroll', factorId: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret });
    })().catch((e: Error) => setStep({ kind: 'failed', message: say(e.message) }));
  }, []);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (step.kind !== 'enroll' && step.kind !== 'verify') return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: step.factorId, code });
    if (error) {
      setBusy(false);
      setCode('');
      return setError(say(error.message));
    }
    await onDone().catch((x: Error) => setError(x.message));
    setBusy(false);
  }

  async function copySecret(secret: string) {
    await navigator.clipboard?.writeText(secret).catch(() => undefined);
    setCopied(true);
  }

  return (
    <div className="center-screen">
      <div className="login-card" style={{ textAlign: 'left' }}>
        <div className="login-top">
          <span className="brand-mark" style={{ width: 44, height: 44, borderRadius: 13 }}><ShieldCheck size={22} /></span>
          <button type="button" className="btn ghost sm" onClick={() => supabase.auth.signOut()}>
            <LogOut size={16} /> ອອກຈາກລະບົບ · Sign out
          </button>
        </div>
        <div>
          <h1>ຢືນຢັນສອງຂັ້ນ · Two-step sign-in</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            ບັນຊີຜູ້ດູແລສູງສຸດ ຕ້ອງໃສ່ລະຫັດຈາກແອັບໃນໂທລະສັບ ທຸກຄັ້ງທີ່ເຂົ້າສູ່ລະບົບ.
            <br />The super admin account also needs a code from an app on your phone.
          </p>
          <p className="muted small" style={{ marginTop: 6 }}><b className="login-email">{email}</b></p>
        </div>

        {step.kind === 'loading' && <p className="muted"><LoaderCircle className="spin" size={18} /> …</p>}
        {step.kind === 'failed' && <div className="alert tone-danger" role="alert">{step.message}</div>}

        {(step.kind === 'enroll' || step.kind === 'verify') && (
          <form onSubmit={confirm} className="form">
            {step.kind === 'enroll' && (
              <div className="field">
                <p className="small">
                  1. ສະແກນ QR ນີ້ດ້ວຍແອັບ Google Authenticator, Microsoft Authenticator ຫຼື 1Password.
                  <br />Scan this QR code with an authenticator app.
                </p>
                <img src={step.qr} alt="QR code for the authenticator app" width={184} height={184}
                  style={{ background: '#fff', padding: 8, borderRadius: 12, alignSelf: 'center' }} />
                <p className="muted small">ຫຼື ໃສ່ລະຫັດນີ້ໃນແອັບ · Or type this key into the app:</p>
                <div className="control" style={{ alignItems: 'center', gap: 8 }}>
                  <code className="mono small" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', padding: '10px 12px' }}>{step.secret}</code>
                  <button type="button" className="btn ghost sm" onClick={() => copySecret(step.secret)}>
                    <Copy size={16} /> {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="small" style={{ marginTop: 6 }}>2. ໃສ່ລະຫັດ 6 ໂຕ ທີ່ແອັບສະແດງ · Enter the 6-digit code the app shows.</p>
              </div>
            )}
            <div className="field">
              <label className="field-label" htmlFor="mfa-code">ລະຫັດຈາກແອັບ · Code from the app</label>
              <div className="control with-icon">
                <KeyRound className="control-icon" size={18} aria-hidden />
                <input id="mfa-code" className="mono" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ letterSpacing: '0.3em', fontSize: 20 }} autoFocus />
              </div>
            </div>
            <button className="btn primary lg block" disabled={busy || code.length !== 6}>
              {busy && <LoaderCircle className="spin" size={18} />} ຢືນຢັນ · Confirm
            </button>
          </form>
        )}
        {error && <div className="alert tone-danger" role="alert">{error}</div>}
        <p className="muted small">
          ເສຍໂທລະສັບ? ລຶບແອັບເກົ່າໄດ້ໃນ Supabase (Authentication → Users), ແລ້ວຕັ້ງໃໝ່.
          <br />Lost your phone? Remove the old app in Supabase (Authentication → Users), then set it up again here.
        </p>
      </div>
    </div>
  );
}
