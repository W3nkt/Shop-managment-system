import { useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { isValidImei, normalizeImei } from '@stock/shared';
import { useApp } from '../lib/app';

const SEP = /[\s,;]+/;

/**
 * IMEIs as tags, each with an ✕ to take it out. Type, paste or use a barcode
 * scanner in the box: 15 valid digits, Enter, a space or a comma makes a tag,
 * and so does leaving the box. Backspace in the empty box brings the last tag
 * back to fix. With `max`, the box takes no more once full.
 */
export function ImeiTags({ value, onChange, id, placeholder, max = Infinity, labels, 'aria-label': ariaLabel, 'aria-describedby': describedBy, 'aria-invalid': invalid }: {
  value: string[];
  onChange: (imeis: string[]) => void;
  id?: string;
  placeholder?: string;
  max?: number;
  /** A small name in front of each tag, by position, e.g. IMEI and IMEI2. */
  labels?: string[];
  'aria-label'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  const { t } = useApp();
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const add = (text: string) => {
    const fresh = [...new Set(text.split(SEP).map(normalizeImei).filter((x) => x && !value.includes(x)))];
    if (fresh.length) onChange([...value, ...fresh].slice(0, max));
  };
  const commit = () => {
    if (draft.trim()) add(draft);
    setDraft('');
  };

  const type = (e: ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    if (/[\s,;]/.test(text)) {
      const parts = text.split(SEP);
      const rest = /[\s,;]$/.test(text) ? '' : parts.pop() ?? '';
      add(parts.join(' '));
      setDraft(rest);
      return;
    }
    const digits = normalizeImei(text);
    if (digits.length === 15 && isValidImei(digits)) { add(digits); setDraft(''); return; }
    setDraft(text);
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); return; } // never submits the form
    if (e.key === 'Backspace' && !draft && value.length) {
      e.preventDefault();
      setDraft(value[value.length - 1]);
      onChange(value.slice(0, -1));
    }
  };
  // A pasted list keeps its line breaks, which a one-line box would drop.
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!SEP.test(text.trim())) return;
    e.preventDefault();
    add(`${draft} ${text}`);
    setDraft('');
  };

  return (
    <div className="tag-input" onClick={(e) => { if (e.target === e.currentTarget) input.current?.focus(); }}>
      {value.map((x, i) => {
        const ok = isValidImei(x);
        return (
          <span key={x} className={`tag mono${ok ? '' : ' bad'}`} title={ok ? undefined : t('invalidImei')}>
            {labels?.[i] && <small className="tag-kind">{labels[i]}</small>}
            {x}{!ok && <small>{t('notValid')}</small>}
            <button type="button" className="tag-x" aria-label={`${t('remove')} ${x}`}
              onClick={() => { onChange(value.filter((y) => y !== x)); input.current?.focus(); }}>
              <X size={14} strokeWidth={2.5} />
            </button>
          </span>
        );
      })}
      {value.length < max && <input ref={input} id={id} className="tag-draft mono" value={draft} inputMode="numeric" autoComplete="off" enterKeyHint="enter"
        aria-label={ariaLabel} aria-describedby={describedBy} aria-invalid={invalid || undefined} placeholder={value.length ? undefined : placeholder}
        onChange={type} onKeyDown={key} onPaste={paste} onBlur={commit} />}
    </div>
  );
}
