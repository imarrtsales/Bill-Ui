'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { formatQuantity } from '@/lib/format';
import type { Item, ItemBatch } from '@/types';

type Place = { left: number; width: number; top?: number; bottom?: number };

/**
 * Batch column of the sale form. Clicking the box opens a card listing the line item's batches with
 * their stock; picking one sets the line's batch. Text that is not one of the item's batches is kept
 * as a plain lot no., as before.
 */
export default function BatchSelect({ id, item, value, ariaLabel, className, onChange }: {
  id?: string;
  item?: Item;
  value: string;
  ariaLabel: string;
  className?: string;
  onChange: (batch: { batchId?: string; lotNo: string }) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const listId = useId();

  const batches = item?.batches ?? [];
  const term = value.trim().toLowerCase();
  // An exact batch no. (the one already picked) lists every batch, so another can be chosen.
  const exact = batches.some((batch) => batch.batchNo.toLowerCase() === term);
  const options = !term || exact ? batches : batches.filter((batch) => batch.batchNo.toLowerCase().includes(term));
  const showCard = open && Boolean(item);

  const measure = useCallback(() => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.max(rect.width, 240);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    setPlace(spaceBelow < 240 && rect.top > spaceBelow ? { left, width, bottom: window.innerHeight - rect.top + 4 } : { left, width, top: rect.bottom + 4 });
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

  function pick(batch: ItemBatch) {
    onChange({ batchId: batch.id, lotNo: batch.batchNo });
    setOpen(false);
  }

  function type(text: string) {
    const match = batches.find((batch) => batch.batchNo.toLowerCase() === text.trim().toLowerCase());
    onChange(match ? { batchId: match.id, lotNo: match.batchNo } : { batchId: undefined, lotNo: text });
    setActive(0);
    setOpen(true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!showCard) {
      if (event.key === 'ArrowDown' && item) setOpen(true);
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
        id={id}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={showCard}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={batches.length ? 'Select' : undefined}
        className={className}
        maxLength={100}
        value={value}
        onChange={(event) => type(event.target.value)}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showCard && place && createPortal(
        <div
          id={listId}
          role="listbox"
          aria-label={`Batches of ${item?.name ?? 'item'}`}
          // Keep focus in the input so clicking a row does not close the card before it is picked.
          onMouseDown={(event) => event.preventDefault()}
          className="fixed z-[70] max-h-[280px] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-[0_12px_32px_rgba(15,23,42,0.18)]"
          style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom }}
        >
          <p className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-1.5 font-bold">
            <span className="truncate">{item?.name}</span>
            <span className="shrink-0 font-semibold">{batches.length} {batches.length === 1 ? 'batch' : 'batches'}</span>
          </p>
          {batches.length === 0 ? (
            <p className="px-3 py-3">No batches for this item. Add batches in the item.</p>
          ) : options.length === 0 ? (
            <p className="px-3 py-3">No matching batch.</p>
          ) : options.map((batch, index) => (
            <button
              key={batch.id}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onClick={() => pick(batch)}
              className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left ${index === active ? 'bg-blue-50' : ''}`}
            >
              <span className="min-w-0 truncate font-semibold">{batch.batchNo}</span>
              <span className="shrink-0">Stock {formatQuantity(Number(batch.stockQty || 0))} {(item?.unit || '').toUpperCase()}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
