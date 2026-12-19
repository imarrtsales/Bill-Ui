'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { parseTaxPercent } from './EditorParts';

type Place = { left: number; width: number; top?: number; bottom?: number };

/** GST rates notified in India, including the special rates (0.1% merchant export, 0.25% rough diamonds, 1.5% cut diamonds, 3% gold…). */
export const INDIAN_GST_RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];

/** The label for a tax rate, e.g. "GST@18%". */
export const taxLabel = (rate: number) => `GST@${rate}%`;

/**
 * Tax dropdown for the sale form: one row per GST rate ("GST@18%"). Opened by its arrow button or by
 * clicking the box; typing filters the rates, and a number not in the list can be used as its own rate.
 */
export default function TaxSelect({ value, onChange, ariaLabel, className, placeholder = 'GST@0%', disabled }: {
  value: number | null;
  onChange: (rate: number) => void;
  ariaLabel: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const listId = useId();

  const shown = value === null ? '' : taxLabel(value);
  const term = (draft ?? '').toLowerCase().replace(/gst|@|%|\s/g, '');

  const rates = useMemo(() => {
    const listed = INDIAN_GST_RATES.filter((rate) => !term || String(rate).startsWith(term));
    // A typed number that is not a listed rate is offered first, so any rate can still be used.
    const typed = term ? parseTaxPercent(term) : null;
    return typed !== null && !INDIAN_GST_RATES.includes(typed) ? [typed, ...listed] : listed;
  }, [term]);
  const showCard = open && !disabled;

  const measure = useCallback(() => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.max(rect.width, 140);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    setPlace(spaceBelow < 300 && rect.top > spaceBelow ? { left, width, bottom: window.innerHeight - rect.top + 4 } : { left, width, top: rect.bottom + 4 });
  }, []);

  useLayoutEffect(() => {
    if (showCard) measure();
  }, [showCard, measure, draft]);

  useEffect(() => {
    if (!showCard) return;
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [showCard, measure]);

  function pick(rate: number) {
    onChange(rate);
    setDraft(null);
    setOpen(false);
  }

  function openCard() {
    if (disabled) return;
    setOpen(true);
    // Start on the rate already chosen, so Enter keeps it.
    const current = value === null ? -1 : INDIAN_GST_RATES.indexOf(value);
    setActive(current >= 0 ? current : 0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!showCard) {
      if (event.key === 'ArrowDown' || event.key === 'Enter') { event.preventDefault(); openCard(); }
      return;
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(index + 1, rates.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
    else if (event.key === 'Enter' && rates[active] !== undefined) { event.preventDefault(); pick(rates[active]); }
    else if (event.key === 'Escape') { event.preventDefault(); setDraft(null); setOpen(false); }
  }

  return (
    <span style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%' }}>
      <input
        ref={inputRef}
        type="text"
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={showCard}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        className={className}
        style={{ cursor: disabled ? undefined : 'pointer', flex: 1, minWidth: 0, paddingRight: 22 }}
        maxLength={12}
        placeholder={placeholder}
        disabled={disabled}
        value={draft ?? shown}
        onChange={(event) => { setDraft(event.target.value); setActive(0); setOpen(true); }}
        onFocus={(event) => { event.target.select(); openCard(); }}
        onClick={openCard}
        onBlur={() => { setDraft(null); setOpen(false); }}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Open ${ariaLabel} list`}
        disabled={disabled}
        // Keep focus in the input, so the list stays open and blur does not close it.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (showCard) { setDraft(null); setOpen(false); return; }
          inputRef.current?.focus();
          openCard();
        }}
        style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', display: 'grid', placeItems: 'center', width: 20, height: 24, border: 0, background: 'transparent', color: '#475569', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.4 : 1 }}
      >
        <ChevronDown size={15} aria-hidden="true" style={{ transition: 'transform 0.15s', transform: showCard ? 'rotate(180deg)' : undefined }} />
      </button>
      {showCard && place && createPortal(
        <div
          id={listId}
          role="listbox"
          aria-label="GST rates"
          // Keep focus in the input so clicking a row does not close the list before it is picked.
          onMouseDown={(event) => event.preventDefault()}
          className="fixed z-[70] max-h-[300px] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-[0_12px_32px_rgba(15,23,42,0.18)]"
          style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom }}
        >
          {rates.length === 0 ? (
            <p className="px-3 py-2">No matching rate.</p>
          ) : rates.map((rate, index) => (
            <button
              key={rate}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(rate)}
              className={`block w-full px-3 py-1.5 text-left font-semibold ${index === active ? 'bg-blue-50' : ''} ${rate === value ? 'text-blue-700' : ''}`}
            >
              {taxLabel(rate)}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}
