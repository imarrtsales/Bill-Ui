'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { formatCurrency, formatQuantity } from '@/lib/format';
import type { Item } from '@/types';

type Place = { left: number; width: number; top?: number; bottom?: number };

/**
 * Item column input for the sale form. Typing opens a card under the box listing matching items,
 * grouped by name with one row per batch (lot no.), so the right batch can be picked. Picking a row
 * fills the line (price, unit, HSN, tax, batch) through `onPick`.
 * The card is rendered over the page (portal) so the sideways-scrolling item table does not clip it.
 */
export default function ItemSearchInput({ value, catalog, ariaLabel, className, onType, onPick }: {
  value: string;
  catalog: Item[];
  ariaLabel: string;
  className?: string;
  onType: (text: string) => void;
  onPick: (item: Item) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const listId = useId();

  const term = value.trim().toLowerCase();
  const groups = useMemo(() => {
    if (!term) return [];
    const matches = catalog
      .filter((item) => [item.name, item.sku, item.lotNo, item.barcode, item.hsnSac, item.brand].some((field) => field?.toLowerCase().includes(term)))
      .slice(0, 40);
    const byName = new Map<string, Item[]>();
    for (const item of matches) {
      const key = item.name.trim().toLowerCase();
      byName.set(key, [...(byName.get(key) ?? []), item]);
    }
    return [...byName.values()];
  }, [catalog, term]);
  const options = groups.flat();
  const showCard = open && Boolean(term);

  const measure = useCallback(() => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.max(rect.width, 380);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    setPlace(spaceBelow < 280 && rect.top > spaceBelow ? { left, width, bottom: window.innerHeight - rect.top + 4 } : { left, width, top: rect.bottom + 4 });
  }, []);

  useLayoutEffect(() => {
    if (showCard) measure();
  }, [showCard, measure, value]);

  useEffect(() => {
    if (!showCard) return;
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [showCard, measure]);

  function pick(item: Item) {
    onPick(item);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!showCard) {
      if (event.key === 'ArrowDown' && term) setOpen(true);
      return;
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(index + 1, options.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
    else if (event.key === 'Enter' && options[active]) { event.preventDefault(); pick(options[active]); }
    else if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
  }

  return (
    <>
      <input
        ref={inputRef}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={showCard}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        className={className}
        maxLength={200}
        value={value}
        onChange={(event) => { onType(event.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showCard && place && createPortal(
        <div
          id={listId}
          role="listbox"
          aria-label="Matching items and batches"
          // Keep focus in the input so clicking a row does not close the card before it is picked.
          onMouseDown={(event) => event.preventDefault()}
          className="fixed z-[70] max-h-[320px] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-[0_12px_32px_rgba(15,23,42,0.18)]"
          style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom }}
        >
          {groups.length === 0 ? (
            <p className="px-3 py-3">No matching items. Use NEW ITEM to add it.</p>
          ) : groups.map((batches) => (
            <div key={batches[0].id} className="border-b border-slate-100 last:border-b-0">
              <p className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-1.5 font-bold">
                <span className="truncate">{batches[0].name}</span>
                {batches.length > 1 && <span className="shrink-0 font-semibold">{batches.length} batches</span>}
              </p>
              {batches.map((item) => {
                const index = options.indexOf(item);
                const details = [item.sku && `Code ${item.sku}`, item.hsnSac && `HSN ${item.hsnSac}`, item.brand, item.size].filter(Boolean).join(' · ');
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => pick(item)}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left ${index === active ? 'bg-blue-50' : ''}`}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">Batch: {item.lotNo || 'No batch'}</span>
                      {details && <span className="block truncate">{details}</span>}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-bold">{formatCurrency(Number(item.salePrice || 0))}</span>
                      <span className="block">Stock {formatQuantity(Number(item.stockQty || 0))} {(item.unit || '').toUpperCase()}{item.mrp ? ` · MRP ${formatCurrency(Number(item.mrp))}` : ''}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
