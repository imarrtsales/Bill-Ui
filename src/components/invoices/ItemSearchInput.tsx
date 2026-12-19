'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';
import { formatCurrency, formatQuantity } from '@/lib/format';
import type { Item, ItemBatch } from '@/types';

type Place = { left: number; width: number; top?: number; bottom?: number };
type Mode = 'product' | 'batch';
type BatchOption = { item: Item; batch: ItemBatch };

/**
 * Item column input for the sale form. Typing opens a card under the box with two lists, chosen by
 * the Products / Batches switch at its top:
 * - Products: one row per item. Picking one fills the line; an item kept in batches then waits for
 *   its batch in the Batch column.
 * - Batches: one row per batch, with the product it belongs to. Picking one fills the line with that
 *   product and that batch together.
 * The card is rendered over the page (portal) so the sideways-scrolling item table does not clip it.
 */
export default function ItemSearchInput({ value, catalog, ariaLabel, className, onType, onPick, onCreate }: {
  value: string;
  catalog: Item[];
  ariaLabel: string;
  className?: string;
  onType: (text: string) => void;
  onPick: (item: Item, batch?: ItemBatch) => void;
  /** Shown as "+ New Item" at the foot of the card; receives the typed name. */
  onCreate?: (name: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('product');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const listId = useId();

  const term = value.trim().toLowerCase();
  const products = useMemo(() => {
    if (!term) return [];
    return catalog
      .filter((item) => [item.name, item.sku, item.lotNo, item.barcode, item.hsnSac, item.brand].some((field) => field?.toLowerCase().includes(term))
        || item.batches?.some((batch) => batch.batchNo.toLowerCase().includes(term)))
      .slice(0, 40);
  }, [catalog, term]);
  const batches = useMemo<BatchOption[]>(() => {
    if (!term) return [];
    const options: BatchOption[] = [];
    for (const item of catalog) {
      if (!item.batches?.length) continue;
      const itemMatches = [item.name, item.sku, item.barcode, item.hsnSac, item.brand].some((field) => field?.toLowerCase().includes(term));
      for (const batch of item.batches) {
        if (itemMatches || batch.batchNo.toLowerCase().includes(term)) options.push({ item, batch });
      }
      if (options.length >= 60) break;
    }
    return options.slice(0, 60);
  }, [catalog, term]);
  const count = mode === 'product' ? products.length : batches.length;
  const showCard = open && Boolean(term);

  const measure = useCallback(() => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.max(rect.width, 400);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    setPlace(spaceBelow < 300 && rect.top > spaceBelow ? { left, width, bottom: window.innerHeight - rect.top + 4 } : { left, width, top: rect.bottom + 4 });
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

  function switchMode(next: Mode) {
    setMode(next);
    setActive(0);
  }

  function pickActive() {
    if (mode === 'product') {
      const item = products[active];
      if (item) pick(item);
    } else {
      const option = batches[active];
      if (option) pick(option.item, option.batch);
    }
  }

  function pick(item: Item, batch?: ItemBatch) {
    onPick(item, batch);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!showCard) {
      if (event.key === 'ArrowDown' && term) setOpen(true);
      return;
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(index + 1, count - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
    else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && event.altKey) { event.preventDefault(); switchMode(mode === 'product' ? 'batch' : 'product'); }
    else if (event.key === 'Enter' && count) { event.preventDefault(); pickActive(); }
    else if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
  }

  const tabClass = (tab: Mode) => `flex-1 rounded-lg px-3 py-1.5 font-bold transition ${mode === tab ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`;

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
          // Keep focus in the input so clicking a tab or row does not close the card before it is picked.
          onMouseDown={(event) => event.preventDefault()}
          className="fixed z-[70] flex max-h-[360px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-xs shadow-[0_12px_32px_rgba(15,23,42,0.18)]"
          style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom }}
        >
          <div role="tablist" aria-label="Search by" className="flex gap-1 border-b border-slate-100 bg-slate-100 p-1">
            <button type="button" role="tab" aria-selected={mode === 'product'} className={tabClass('product')} onClick={() => switchMode('product')}>
              Products ({products.length})
            </button>
            <button type="button" role="tab" aria-selected={mode === 'batch'} className={tabClass('batch')} onClick={() => switchMode('batch')}>
              Batches ({batches.length})
            </button>
          </div>
          <div id={listId} role="listbox" aria-label={mode === 'product' ? 'Matching products' : 'Matching batches'} className="overflow-y-auto py-1">
            {mode === 'product' ? (
              products.length === 0 ? (
                <p className="px-3 py-3">No matching items.</p>
              ) : products.map((item, index) => {
                const details = [item.sku && `Code ${item.sku}`, item.hsnSac && `HSN ${item.hsnSac}`, item.brand, item.size].filter(Boolean).join(' · ');
                const batchCount = item.batches?.length ?? 0;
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
                      <span className="block truncate font-semibold">{item.name}</span>
                      <span className="block truncate">
                        {[batchCount ? `${batchCount} ${batchCount === 1 ? 'batch' : 'batches'}` : item.lotNo && `Batch ${item.lotNo}`, details].filter(Boolean).join(' · ') || ' '}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-bold">{formatCurrency(Number(item.salePrice || 0))}</span>
                      <span className="block">Stock {formatQuantity(Number(item.stockQty || 0))} {(item.unit || '').toUpperCase()}{item.mrp ? ` · MRP ${formatCurrency(Number(item.mrp))}` : ''}</span>
                    </span>
                  </button>
                );
              })
            ) : batches.length === 0 ? (
              <p className="px-3 py-3">No matching batches. Add batches in the item.</p>
            ) : batches.map(({ item, batch }, index) => (
              <button
                key={`${item.id}:${batch.id}`}
                type="button"
                role="option"
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(item, batch)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left ${index === active ? 'bg-blue-50' : ''}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">Batch: {batch.batchNo}</span>
                  <span className="block truncate">{item.name}{item.sku ? ` · Code ${item.sku}` : ''}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-bold">{formatCurrency(Number(item.salePrice || 0))}</span>
                  <span className="block">Stock {formatQuantity(Number(batch.stockQty || 0))} {(item.unit || '').toUpperCase()}</span>
                </span>
              </button>
            ))}
          </div>
          {onCreate && (
            <button
              type="button"
              onClick={() => { setOpen(false); onCreate(value.trim()); }}
              className="flex w-full shrink-0 items-center gap-1.5 border-t border-slate-100 bg-white px-3 py-2 text-left font-bold text-blue-700 hover:bg-blue-50"
            >
              <Plus size={14} aria-hidden="true" />
              <span className="truncate">New Item{value.trim() ? ` "${value.trim()}"` : ''}</span>
            </button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
