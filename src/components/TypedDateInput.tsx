'use client';

import { useState, type CSSProperties } from 'react';

/** YYYY-MM-DD → DD-MM-YYYY (empty when not a full date). */
const toDisplay = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '');

/** DD-MM-YYYY → YYYY-MM-DD, or '' when incomplete or not a real day (e.g. 31-02-2026). */
function toIso(text: string) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(text);
  if (!match) return '';
  const [, day, month, year] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  const real = date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day);
  return real ? `${year}-${month}-${day}` : '';
}

/** Keeps only digits and puts the dashes in as you type: 16122026 → 16-12-2026. */
function mask(raw: string) {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('-');
}

/**
 * A date typed as DD-MM-YYYY, without a calendar. `value` and `onChange` use YYYY-MM-DD, like
 * `<input type="date">`. onChange fires once a complete, real date is typed; leaving the field with an
 * incomplete or impossible date puts the last good date back.
 */
export default function TypedDateInput({ value, onChange, className, style, 'aria-label': ariaLabel }: {
  value: string;
  onChange: (iso: string) => void;
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
}) {
  const [text, setText] = useState(() => toDisplay(value));
  const [shown, setShown] = useState(value);
  // The date changed from outside (a period preset was picked): show it.
  if (value !== shown) {
    setShown(value);
    setText(toDisplay(value));
  }
  const invalid = text.length === 10 && !toIso(text);

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="DD-MM-YYYY"
      maxLength={10}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      title={invalid ? 'Not a real date. Type it as DD-MM-YYYY.' : 'Type the date as DD-MM-YYYY'}
      className={className}
      style={{ ...style, ...(invalid ? { borderColor: '#dc2626', boxShadow: '0 0 0 1px #dc2626' } : null) }}
      value={text}
      onChange={(event) => {
        const next = mask(event.target.value);
        setText(next);
        const iso = toIso(next);
        if (iso && iso !== value) {
          setShown(iso);
          onChange(iso);
        }
      }}
      onBlur={() => { if (!toIso(text)) setText(toDisplay(value)); }}
    />
  );
}
