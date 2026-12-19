'use client';

import { useState } from 'react';

/**
 * Amount column of the sale form, editable. It shows the line's amount (with tax); typing an amount
 * sets the price per unit that gives it (see `priceForAmount`). The typed text is kept while editing.
 */
export default function LineAmountInput({ value, onChange, ariaLabel, className, readOnly, title }: {
  value: number | null;
  onChange: (amount: number) => void;
  ariaLabel: string;
  className?: string;
  readOnly?: boolean;
  title?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = value === null ? '' : value.toFixed(2);
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      className={className}
      readOnly={readOnly}
      title={title}
      placeholder="0.00"
      value={draft ?? shown}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        const text = event.target.value.replace(/[^\d.]/g, '');
        if (!/^\d{0,12}(\.\d{0,2})?$/.test(text)) return;
        setDraft(text);
        onChange(Number(text) || 0);
      }}
      onKeyDown={(event) => {
        // ↑ / ↓ change the amount by one rupee, like the other amount boxes.
        if (readOnly || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        const current = Number(draft ?? shown) || 0;
        const next = Math.max(0, Math.round((current + (event.key === 'ArrowUp' ? 1 : -1)) * 100) / 100);
        setDraft(next.toFixed(2));
        onChange(next);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

/**
 * The price per unit (2 decimals) whose line amount comes closest to `amount`, for `quantity` units
 * at `taxRate` (added on top unless `taxInclusive`). `lineTotal` is the form's own line total, so the
 * result matches the amount the form shows.
 */
export function priceForAmount(amount: number, quantity: number, taxRate: number, taxInclusive: boolean | undefined, lineTotal: (unitPrice: number) => number) {
  if (!(amount > 0) || !(quantity > 0)) return 0;
  const factor = taxInclusive ? 1 : 1 + (taxRate || 0) / 100;
  const guess = Math.round((amount / quantity / factor) * 100) / 100;
  const candidates = [guess - 0.02, guess - 0.01, guess, guess + 0.01, guess + 0.02].map((price) => Math.max(0, Math.round(price * 100) / 100));
  return candidates.reduce((best, price) => (Math.abs(lineTotal(price) - amount) < Math.abs(lineTotal(best) - amount) ? price : best), guess);
}
