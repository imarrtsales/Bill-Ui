'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Camera, Plus, Trash2 } from 'lucide-react';
import Modal from './Modal';
import { api, getActiveBusinessId, getAllPages, getApiError } from '@/lib/api';
import { usePreferences } from '@/lib/useGeneralPreferences';
import { toast } from './ToastProvider';
import type { Item } from '@/types';

/* ========================================================================== */
/* UNITS & CATEGORIES                                                         */
/* ========================================================================== */

type UnitOption = { name: string; short: string };

const DEFAULT_UNITS: UnitOption[] = [
  { name: 'Pieces', short: 'pcs' },
  { name: 'Numbers', short: 'nos' },
  { name: 'Kilograms', short: 'kg' },
  { name: 'Grams', short: 'g' },
  { name: 'Litres', short: 'ltr' },
  { name: 'Millilitres', short: 'ml' },
  { name: 'Metres', short: 'm' },
  { name: 'Centimetres', short: 'cm' },
  { name: 'Box', short: 'box' },
  { name: 'Set', short: 'set' },
  { name: 'Pair', short: 'pair' },
  { name: 'Hours', short: 'hr' },
  { name: 'Days', short: 'day' },
];

/** Items store only the unit's short name and a free-text category, so custom ones are kept per business in this browser. */
const storageKey = (kind: 'units' | 'categories') => `imarrt.item-${kind}.${getActiveBusinessId() ?? 'default'}`;

function readStored<T>(kind: 'units' | 'categories'): T[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(kind)) ?? '[]');
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

function writeStored(kind: 'units' | 'categories', value: unknown[]) {
  try {
    localStorage.setItem(storageKey(kind), JSON.stringify(value));
  } catch {
    // Storage full or blocked: the new option still works for this form.
  }
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function mergeUnits(...lists: UnitOption[][]) {
  const merged: UnitOption[] = [];
  for (const unit of lists.flat()) {
    if (unit?.short?.trim() && !merged.some((entry) => sameText(entry.short, unit.short))) merged.push({ name: unit.name?.trim() || unit.short.trim(), short: unit.short.trim() });
  }
  return merged;
}

function mergeCategories(...lists: string[][]) {
  const merged: string[] = [];
  for (const category of lists.flat()) {
    if (typeof category === 'string' && category.trim() && !merged.some((entry) => sameText(entry, category))) merged.push(category.trim());
  }
  return merged.sort((a, b) => a.localeCompare(b));
}

const unitLabel = (unit: UnitOption) => (sameText(unit.name, unit.short) ? unit.short.toUpperCase() : `${unit.name} (${unit.short.toUpperCase()})`);

/** Stops Enter inside an inline "add" box from submitting the item form. */
const onEnter = (action: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    action();
  }
};

/* ========================================================================== */
/* ITEM FORM                                                                  */
/* ========================================================================== */

export default function ReferenceItemForm({ item, onClose, onSaved, initialName = '' }: {
  item: Item | null;
  onClose: () => void;
  onSaved: (item: Item, keepOpen?: boolean) => void;
  /** Pre-fills the name of a new item (e.g. the name typed on the sale form before clicking NEW ITEM). */
  initialName?: string;
}) {
  const { itemCategories: showCategories } = usePreferences('item');

  const initial = () => ({
    name: item?.name ?? initialName,
    sku: item?.sku ?? '',
    hsnSac: item?.hsnSac ?? '',
    unit: item?.unit ?? 'pcs',
    description: item?.description ?? '',
    category: item?.category ?? '',
    salePrice: String(item?.salePrice ?? ''),
    purchasePrice: String(item?.purchasePrice ?? ''),
    wholesalePrice: String(item?.wholesalePrice ?? ''),
    taxRate: String(item?.taxRate ?? 0),
    stockQty: String(item?.stockQty ?? 0),
    mrp: String(item?.mrp ?? ''),
    brand: item?.brand ?? '',
    lotNo: item?.lotNo ?? '',
    barcode: item?.barcode ?? '',
    size: item?.size ?? '',
    serialNumbers: item?.serialNumbers ?? '',
    count: String(item?.count ?? ''),
    salePriceTaxMode: item?.salePriceTaxMode ?? 'WITHOUT_TAX',
    purchasePriceTaxMode: item?.purchasePriceTaxMode ?? 'WITHOUT_TAX',
  });

  type ItemFormState = ReturnType<typeof initial>;

  /** Batch rows: batch no + stock. An item with batches holds exactly the total of their stock. */
  type BatchRow = { key: string; id?: string; batchNo: string; stockQty: string };
  const batchKey = useRef(0);
  const batchRow = (batch?: { id?: string; batchNo: string; stockQty: string | number }): BatchRow => ({ key: `batch-${(batchKey.current += 1)}`, id: batch?.id, batchNo: batch?.batchNo ?? '', stockQty: batch ? String(batch.stockQty) : '' });
  const initialBatches = () => (item?.batches ?? []).map(batchRow);

  const [form, setForm] = useState(initial);
  const [batches, setBatches] = useState<BatchRow[]>(initialBatches);
  const batchTotal = batches.reduce((sum, batch) => sum + (Number(batch.stockQty) || 0), 0);
  const updateBatch = (key: string, patch: Partial<BatchRow>) => setBatches((current) => current.map((batch) => (batch.key === key ? { ...batch, ...patch } : batch)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [image, setImage] = useState<File | null>(null);
  const [savedItem, setSavedItem] = useState<Item | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const locked = saving || Boolean(savedItem);

  /* ---------------------------------------------------------------------- */
  /* Units and categories: defaults, saved ones, and those already in use.  */
  /* ---------------------------------------------------------------------- */

  const [units, setUnits] = useState<UnitOption[]>(DEFAULT_UNITS);
  const [categories, setCategories] = useState<string[]>([]);

  const [addingUnit, setAddingUnit] = useState(false);
  const [unitName, setUnitName] = useState('');
  const [unitShort, setUnitShort] = useState('');
  const [unitError, setUnitError] = useState('');

  const [addingCategory, setAddingCategory] = useState(false);
  const [categoryName, setCategoryName] = useState('');

  useEffect(() => {
    setUnits(mergeUnits(DEFAULT_UNITS, readStored<UnitOption>('units')));
    setCategories(mergeCategories(readStored<string>('categories')));

    let active = true;
    getAllPages<Item>('/items')
      .then(({ data }) => {
        if (!active) return;
        setUnits((current) => mergeUnits(current, data.map((entry) => ({ name: entry.unit, short: entry.unit }))));
        setCategories((current) => mergeCategories(current, data.map((entry) => entry.category ?? '')));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const unitOptions = mergeUnits(units, [{ name: form.unit, short: form.unit }]);
  const categoryOptions = mergeCategories(categories, [form.category]);
  const selectedUnit = unitOptions.find((unit) => sameText(unit.short, form.unit));

  function createUnit() {
    const name = unitName.trim();
    const short = unitShort.trim();
    if (!name || !short) {
      setUnitError('Enter both the full name and the short name.');
      return;
    }
    const existing = units.find((unit) => sameText(unit.short, short));
    if (!existing) {
      const unit = { name, short };
      setUnits((current) => [...current, unit]);
      writeStored('units', mergeUnits(readStored<UnitOption>('units'), [unit]));
      toast.success('Unit created', { description: unitLabel(unit) });
    }
    setForm((current) => ({ ...current, unit: existing?.short ?? short }));
    setAddingUnit(false);
    setUnitName('');
    setUnitShort('');
    setUnitError('');
  }

  function createCategory() {
    const name = categoryName.trim();
    if (!name) return;
    const existing = categories.find((category) => sameText(category, name));
    if (!existing) {
      setCategories((current) => mergeCategories(current, [name]));
      writeStored('categories', mergeCategories(readStored<string>('categories'), [name]));
      toast.success('Category created', { description: name });
    }
    setForm((current) => ({ ...current, category: existing ?? name }));
    setAddingCategory(false);
    setCategoryName('');
  }

  /* ---------------------------------------------------------------------- */
  /* Save                                                                    */
  /* ---------------------------------------------------------------------- */

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const enteredBatches = batches.filter((batch) => batch.batchNo.trim() || batch.stockQty !== '');
    if (enteredBatches.some((batch) => !batch.batchNo.trim())) {
      setError('Enter the batch no for every batch, or remove the empty row.');
      return;
    }
    const batchNos = enteredBatches.map((batch) => batch.batchNo.trim().toLowerCase());
    if (new Set(batchNos).size !== batchNos.length) {
      setError('Each batch no can be entered only once.');
      return;
    }
    setSaving(true);
    setError('');
    let saved = savedItem;
    try {
      if (!saved) {
        const payload = {
          ...form,
          name: form.name.trim(),
          salePrice: Number(form.salePrice || 0),
          purchasePrice: Number(form.purchasePrice || 0),
          taxRate: Number(form.taxRate),
          stockQty: Number(form.stockQty),
          wholesalePrice: form.wholesalePrice === '' ? null : Number(form.wholesalePrice),
          mrp: form.mrp === '' ? undefined : Number(form.mrp),
          count: form.count === '' ? undefined : Number(form.count),
          // Sent when the item has (or had) batches, so removing every batch also clears them on the server.
          ...(enteredBatches.length || item?.batches?.length
            ? { batches: enteredBatches.map((batch) => ({ ...(batch.id ? { id: batch.id } : {}), batchNo: batch.batchNo.trim(), stockQty: Number(batch.stockQty || 0) })) }
            : {}),
        };
        const { data } = item ? await api.patch<Item>('/items/' + item.id, payload) : await api.post<Item>('/items', payload);
        saved = data;
        setSavedItem(data);
      }
      if (image) {
        const data = new FormData();
        data.append('image', image);
        await api.post('/items/' + saved.id + '/image', data, { headers: { 'Content-Type': 'multipart/form-data' } });
      }
      toast.success(item ? 'Item updated' : 'Item created');
      const keep = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'new';
      onSaved(saved, keep);
      if (keep) {
        setForm(initial());
        setBatches(initialBatches());
        setSavedItem(null);
        setImage(null);
      }
    } catch (saveError) {
      setError(getApiError(saveError, saved ? 'Item saved, but the image upload failed. Retry Save to upload it.' : 'Could not save item.'));
    } finally {
      setSaving(false);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Fields                                                                  */
  /* ---------------------------------------------------------------------- */

  const input = (key: keyof ItemFormState, label: string, type = 'text') => (
    <FormField label={label}>
      <input
        className="input-field"
        type={type}
        min={type === 'number' ? 0 : undefined}
        step={type === 'number' ? 'any' : undefined}
        inputMode={type === 'number' ? 'decimal' : undefined}
        value={form[key]}
        required={key === 'name'}
        autoFocus={key === 'name'}
        disabled={locked}
        maxLength={key === 'serialNumbers' ? 1000 : 200}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        placeholder={label.replace(' *', '')}
      />
    </FormField>
  );

  const rupeeInput = (key: keyof ItemFormState, label: string) => (
    <FormField label={label}>
      <div className="reference-rupee-input">
        <span aria-hidden="true">₹</span>
        <input
          className="input-field"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          aria-label={`${label} in rupees`}
          disabled={locked}
          value={form[key]}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          placeholder={label}
        />
      </div>
    </FormField>
  );

  const taxMode = (key: 'salePriceTaxMode' | 'purchasePriceTaxMode', label: string) => (
    <FormField label={label}>
      <select className="input-field" disabled={locked} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value as 'WITH_TAX' | 'WITHOUT_TAX' })}>
        <option value="WITHOUT_TAX">Without Tax</option>
        <option value="WITH_TAX">With Tax</option>
      </select>
    </FormField>
  );

  const addLink = (label: string, onClick: () => void) => (
    <button type="button" className="text-xs font-semibold text-blue-600" disabled={locked} onClick={onClick}>
      {label}
    </button>
  );

  const unitShortLabel = (selectedUnit?.short ?? form.unit).toUpperCase();

  return (
    <Modal title={item ? 'Edit Item' : 'Add Item'} size="xl" onClose={onClose} className="reference-party-form !max-w-[1035px] 3xl:!max-w-[1180px]">
      <form onSubmit={submit}>
        {error && <p role="alert" className="my-3 text-red-600">{error}</p>}

        <div className="reference-party-basics">
          {input('name', 'Item Name *')}
          {input('sku', 'Item Code')}
          {input('hsnSac', 'Item HSN')}

          <FormField label="Unit" action={!addingUnit && addLink('+ New Unit', () => setAddingUnit(true))}>
            <div className="space-y-2">
              <select aria-label="Unit" className="input-field" disabled={locked} value={selectedUnit?.short ?? form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                {unitOptions.map((unit) => (
                  <option key={unit.short.toLowerCase()} value={unit.short}>
                    {unitLabel(unit)}
                  </option>
                ))}
              </select>
              {addingUnit && (
                <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-2">
                  <input aria-label="Unit full name" className="input-field" maxLength={40} autoFocus value={unitName} onChange={(e) => setUnitName(e.target.value)} onKeyDown={onEnter(createUnit)} placeholder="Full name (e.g. Kilograms)" />
                  <input aria-label="Unit short name" className="input-field" maxLength={20} value={unitShort} onChange={(e) => setUnitShort(e.target.value)} onKeyDown={onEnter(createUnit)} placeholder="Short name (e.g. KG)" />
                  {unitShort.trim() && <p className="text-xs text-slate-500">Shows on bills as <strong>{unitShort.trim().toUpperCase()}</strong></p>}
                  {unitError && <p role="alert" className="text-xs text-red-600">{unitError}</p>}
                  <div className="flex gap-2">
                    <button type="button" className="text-xs font-semibold text-blue-700 disabled:opacity-50" disabled={!unitName.trim() || !unitShort.trim()} onClick={createUnit}>Create Unit</button>
                    <button type="button" className="text-xs text-slate-500" onClick={() => { setAddingUnit(false); setUnitName(''); setUnitShort(''); setUnitError(''); }}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          </FormField>

          {showCategories && (
            <FormField label="Category" action={!addingCategory && addLink('+ New Category', () => setAddingCategory(true))}>
              <div className="space-y-2">
                <select aria-label="Category" className="input-field" disabled={locked} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="">No category</option>
                  {categoryOptions.map((category) => (
                    <option key={category.toLowerCase()} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
                {addingCategory && (
                  <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-2">
                    <input aria-label="New category name" className="input-field" maxLength={80} autoFocus value={categoryName} onChange={(e) => setCategoryName(e.target.value)} onKeyDown={onEnter(createCategory)} placeholder="Category name" />
                    <div className="flex gap-2">
                      <button type="button" className="text-xs font-semibold text-blue-700 disabled:opacity-50" disabled={!categoryName.trim()} onClick={createCategory}>Add Category</button>
                      <button type="button" className="text-xs text-slate-500" onClick={() => { setAddingCategory(false); setCategoryName(''); }}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            </FormField>
          )}

          <FormField label="Item Image">
            <button type="button" disabled={locked} onClick={() => file.current?.click()} className="input-field flex items-center gap-2 text-left text-blue-600">
              <Camera size={16} className="shrink-0" />
              <span className="truncate">{image ? image.name : 'Add Item Image'}</span>
            </button>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              ref={file}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && f.size > 5 * 1024 * 1024) {
                  setError('Choose an image smaller than 5 MB.');
                  return;
                }
                setImage(f ?? null);
              }}
            />
          </FormField>
        </div>

        <section className="reference-party-section" aria-labelledby="item-section-pricing">
          <h3 id="item-section-pricing">Pricing</h3>
          <div className="reference-party-grid">
            {rupeeInput('salePrice', 'Sale Price')}
            {taxMode('salePriceTaxMode', 'Sale Tax Mode')}
            {input('taxRate', 'Tax (%)', 'number')}
            {rupeeInput('mrp', 'MRP')}
            {rupeeInput('purchasePrice', 'Purchase Price')}
            {taxMode('purchasePriceTaxMode', 'Purchase Tax Mode')}
            {rupeeInput('wholesalePrice', 'Wholesale Price')}
          </div>
        </section>

        <section className="reference-party-section" aria-labelledby="item-section-stock">
          <h3 id="item-section-stock">Stock</h3>
          <div className="reference-party-grid">
            <FormField label={`${item ? 'Current Stock' : 'Opening Stock'} (${unitShortLabel})`}>
              {batches.length ? (
                <input className="input-field" type="number" readOnly disabled value={batchTotal} title="Total stock of the batches" aria-label="Total stock of the batches" />
              ) : (
                <input className="input-field" type="number" inputMode="decimal" min={0} step="any" disabled={locked} value={form.stockQty} onChange={(e) => setForm({ ...form, stockQty: e.target.value })} placeholder={item ? 'Current Stock' : 'Opening Stock'} />
              )}
            </FormField>
          </div>

          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-micro font-black uppercase tracking-[0.11em] text-slate-400">Batches</span>
              {addLink('+ Add Batch', () => setBatches((current) => [...current, batchRow()]))}
            </div>
            {batches.length === 0 ? (
              <p className="text-xs text-slate-500">No batches. Add batches to keep stock batch-wise and pick the batch on a sale.</p>
            ) : (
              <div className="space-y-2">
                {batches.map((batch, index) => (
                  <div key={batch.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                    <input aria-label={`Batch no ${index + 1}`} className="input-field" maxLength={100} disabled={locked} autoFocus={!batch.id && !batch.batchNo && index === batches.length - 1} value={batch.batchNo} onChange={(e) => updateBatch(batch.key, { batchNo: e.target.value })} placeholder="Batch No" />
                    <input aria-label={`Batch ${index + 1} stock (${unitShortLabel})`} className="input-field" type="number" inputMode="decimal" min={0} step="any" disabled={locked} value={batch.stockQty} onChange={(e) => updateBatch(batch.key, { stockQty: e.target.value })} placeholder={`Stock (${unitShortLabel})`} />
                    <button type="button" aria-label={`Remove batch ${index + 1}`} title="Remove batch" disabled={locked} className="rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-50" onClick={() => setBatches((current) => current.filter(({ key }) => key !== batch.key))}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="mt-2 text-xs text-slate-500">{batches.length ? 'Stock is the total of the batches. ' : ''}Saved stock changes create an adjustment in the stock ledger.</p>
        </section>

        <section className="reference-party-section" aria-labelledby="item-section-tracking">
          <h3 id="item-section-tracking">Batch & Brand Tracking</h3>
          <div className="reference-party-grid">
            {input('brand', 'Brand')}
            {input('lotNo', 'Lot No')}
            {input('barcode', 'Barcode')}
            {input('size', 'Size')}
            {input('serialNumbers', 'Serial Numbers')}
            {input('count', 'Count', 'number')}
          </div>
        </section>

        <footer className="reference-form-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          {!item && (
            <button type="submit" value="new" disabled={saving} className="btn-secondary">
              <Plus size={14} className="inline" /> Save & New
            </button>
          )}
          <button type="submit" disabled={saving} className="btn-primary min-w-28">
            {saving ? 'Saving...' : savedItem ? 'Retry image upload' : 'Save'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

/* ========================================================================== */
/* FORM FIELD (same as the party form)                                        */
/* ========================================================================== */

function FormField({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label className="text-micro font-black uppercase tracking-[0.11em] text-slate-400">{label}</label>
        {action}
      </div>
      {children}
    </div>
  );
}
