import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { findDistrict, findProvince, type Province } from '@stock/shared';
import { useApp } from '../lib/app';
import { loadBranches, searchBranches, type BranchIndex, type BranchMatch } from '../lib/branches';

/** A courier's branch list; null while it loads, or when the courier has none. */
export function useBranches(courier: string | undefined) {
  const [got, setGot] = useState<{ courier?: string; index: BranchIndex | null }>({ index: null });
  useEffect(() => {
    let live = true;
    // Without the list (offline) the branch is typed as before.
    loadBranches(courier).then((index) => { if (live) setGot({ courier, index }); }, () => {});
    return () => { live = false; };
  }, [courier]);
  return got.courier === courier ? got.index : null;
}

/**
 * The courier's branch, typed freely. While typing, the courier's branches with a
 * similar name show below to choose from: in the buyer's district first, and only
 * in their province once it is picked.
 */
export function BranchInput({ value, onChange, onPick, index, known, courier, province, district, ...field }: {
  value: string; onChange: (v: string) => void; onPick: (b: BranchMatch) => void;
  index: BranchIndex | null; known: boolean; courier: string; province?: Province; district?: string;
  id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean;
}) {
  const { t, lang } = useApp();
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = useMemo(
    () => (index ? searchBranches(index, value, { province: province?.code, district }) : []),
    [index, value, province, district],
  );
  const open = focused && !dismissed && !known && matches.length > 0;

  const where = (b: BranchMatch) => {
    const p = findProvince(b.province);
    const d = findDistrict(p, b.district);
    return [b.village && `${t('village')} ${b.village}`, d?.[lang], p?.code !== province?.code && p?.[lang]].filter(Boolean).join(' · ');
  };
  const pick = (b: BranchMatch) => { onPick(b); setDismissed(true); setActive(-1); };
  const onKey = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // -1 is the field itself, before the first and after the last.
      const n = matches.length + 1;
      setActive((a) => ((a + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1);
    } else if (e.key === 'Enter' && matches[active]) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setDismissed(true);
    }
  };

  const title = t('courierBranchLike').replace('{courier}', courier);
  return (
    <>
      <input {...field} autoComplete="off" value={value} role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={open ? listId : undefined} aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => { setDismissed(false); setActive(-1); onChange(e.target.value); }}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onKeyDown={onKey} />
      {open && (
        // Keeps the focus in the field, so a tap is not lost to its blur.
        <div className="suggest" onMouseDown={(e) => e.preventDefault()}>
          <div className="suggest-head">{title}</div>
          <div id={listId} role="listbox" aria-label={title} className="select-list">
            {matches.map((b, i) => (
              <div key={`${b.province}-${b.name}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                className={i === active ? 'select-opt active' : 'select-opt'} onPointerMove={() => i !== active && setActive(i)} onClick={() => pick(b)}>
                <b>{b.name}</b>
                <small>{where(b)}</small>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
