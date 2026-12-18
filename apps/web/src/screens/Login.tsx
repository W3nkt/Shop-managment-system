import { useState } from 'react';
import { supabase } from '../lib/supabase';

// Email code sign-in. Only invited emails get into the shop.
export function Login() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase() });
    setBusy(false);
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
      <h1>Touvang Shop</h1>
      <p className="muted">ເຂົ້າສູ່ລະບົບ · Sign in</p>
      {!sent ? (
        <form onSubmit={send} className="col gap">
          <label className="field">
            <span>ອີເມວ · Email</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button className="btn primary" disabled={busy}>ສົ່ງລະຫັດ · Send code</button>
        </form>
      ) : (
        <form onSubmit={verify} className="col gap">
          <label className="field">
            <span>ລະຫັດ 6 ຕົວ · 6-digit code</span>
            <input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <button className="btn primary" disabled={busy}>ເຂົ້າສູ່ລະບົບ · Sign in</button>
          <button type="button" className="btn ghost" onClick={() => setSent(false)}>← {email}</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
