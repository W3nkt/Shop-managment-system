import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Check, Palette } from 'lucide-react';
import { useApp } from '../lib/app';
import { coloursFor, colourHex, isLightHex } from '../lib/iphones';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The finishes a model was sold in, as swatches. "Other colour" takes a typed
 * name for anything else (another brand, a special edition).
 */
export function ColourPicker({ model, value, onChange, error }: {
  model: string;
  value: string;
  onChange: (colour: string) => void;
  error?: string | null;
}) {
  const { t } = useApp();
  const labelId = useId();
  const finishes = coloursFor(model);
  const known = finishes.some((c) => same(c.name, value));
  const [other, setOther] = useState(!!value && !known);
  // A new model whose list has the typed name: show it as a swatch again.
  useEffect(() => { if (known) setOther(false); }, [known]);

  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    const next = buttons[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length];
    next.focus();
    next.click();
  };

  return (
    <div className="field">
      <span className="field-label" id={labelId}>{t('colour')}</span>
      <div className="swatches" role="radiogroup" aria-labelledby={labelId} aria-invalid={error ? true : undefined} onKeyDown={move}>
        {finishes.map((c) => {
          const on = !other && same(c.name, value);
          return (
            <button key={c.name} type="button" role="radio" aria-checked={on} tabIndex={on || (!value && c === finishes[0]) ? 0 : -1}
              className={`swatch-opt${on ? ' on' : ''}`} onClick={() => { setOther(false); onChange(c.name); }}>
              <span className={`swatch${isLightHex(c.hex) ? ' light' : ''}`} style={{ background: c.hex }}>
                {on && <Check size={13} strokeWidth={3} color={isLightHex(c.hex) ? '#0F172A' : '#FFFFFF'} aria-hidden />}
              </span>
              {c.name}
            </button>
          );
        })}
        <button type="button" role="radio" aria-checked={other} tabIndex={other ? 0 : -1} className={`swatch-opt${other ? ' on' : ''}`}
          onClick={() => { if (!other) { setOther(true); onChange(''); } }}>
          <span className="swatch other" style={other && value ? { background: colourHex(value) } : undefined}><Palette size={13} aria-hidden /></span>
          {t('otherColour')}
        </button>
      </div>
      {other && (
        <div className="control with-icon">
          <Palette className="control-icon" size={18} aria-hidden />
          <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('colourName')} aria-label={t('colourName')} autoFocus />
        </div>
      )}
      {error && <p className="field-hint is-error">{error}</p>}
    </div>
  );
}
