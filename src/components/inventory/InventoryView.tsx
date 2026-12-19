'use client';

import { type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowDownLeft,
  ArrowDownUp,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  CircleAlert,
  Loader2,
  Package,
  RefreshCw,
  Save,
  Search,
  Warehouse,
  X,
} from 'lucide-react';
import { formatCurrency, formatDate, formatQuantity } from '@/lib/format';
import { multiplyMoney, sumMoney } from '@/lib/billing';
import type { Godown } from './GodownsView';
import { InventoryShell } from './InventoryNav';
import styles from './InventoryPage.module.css';
import { usePageState } from '@/lib/navigation';
import { clearApiCache } from '@/lib/api';

export type InventoryStock = {
  id: string;
  name: string;
  unit: string;
  quantity: string;
  purchasePrice: string;
  unallocated: string;
  stocks: Array<{ warehouseId: string; name: string; quantity: string }>;
};
export type InventoryMovement = {
  id: string;
  kind: string;
  quantity: string;
  createdAt: string;
  item: { name: string; unit: string };
  warehouse?: { name: string };
};

type Props = {
  mode: 'summary' | 'adjustments';
  stocks: InventoryStock[];
  movements: InventoryMovement[];
  godowns: Godown[];
  loading: boolean;
  saving: boolean;
  error: string;
  query: string;
  onQueryChange: (value: string) => void;
  onRefresh: () => void;
  operation: {
    itemId: string;
    quantity: string;
    kind: string;
    warehouseId: string;
    fromWarehouseId: string;
    notes: string;
    onItemChange: (value: string) => void;
    onQuantityChange: (value: string) => void;
    onKindChange: (value: string) => void;
    onWarehouseChange: (value: string) => void;
    onFromWarehouseChange: (value: string) => void;
    onNotesChange: (value: string) => void;
    onSave: (event: FormEvent) => void;
  };
};

const FILTERS = [
  ['ALL', 'All items'],
  ['UNALLOCATED', 'Unallocated'],
  ['OUT', 'Out of stock'],
] as const;

const KIND_LABEL: Record<string, string> = { IN: 'Inward', OUT: 'Outward', TRANSFER: 'Transfer' };

export default function InventoryView({
  mode,
  stocks,
  movements,
  godowns,
  loading,
  saving,
  error,
  query,
  onQueryChange,
  onRefresh,
  operation,
}: Props) {
  const [filter, setFilter] = usePageState('InventoryView.filter', 'ALL');
  const stockValue = sumMoney(stocks.map((stock) => multiplyMoney(stock.quantity, stock.purchasePrice)));
  const visible = stocks.filter(
    (stock) =>
      stock.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter !== 'UNALLOCATED' || Number(stock.unallocated) > 0) &&
      (filter !== 'OUT' || Number(stock.quantity) <= 0),
  );
  const visibleValue = sumMoney(visible.map((stock) => multiplyMoney(stock.quantity, stock.purchasePrice)));
  const recent = movements.slice(0, 50);
  const selectedItem = stocks.find((stock) => stock.id === operation.itemId);
  const refresh = () => {
    clearApiCache();
    onRefresh();
  };

  function clearFilters() {
    onQueryChange('');
    setFilter('ALL');
  }

  return (
    <InventoryShell
      active={mode}
      action={
        mode === 'summary' ? (
          <Link href="/inventory/adjustments" className="btn-primary inline-flex items-center gap-2 whitespace-nowrap">
            <ArrowDownUp size={16} aria-hidden="true" /> Adjust Stock
          </Link>
        ) : undefined
      }
    >
      <dl className={styles.figures} aria-label="Inventory overview">
        <div>
          <dt>Total stock value</dt>
          <dd data-stock-value>{loading ? '—' : formatCurrency(stockValue)}</dd>
          <small>At purchase price</small>
        </div>
        <div>
          <dt>Stock items</dt>
          <dd>{loading ? '—' : stocks.length}</dd>
          <small>Items tracked</small>
        </div>
        <div>
          <dt>Godowns</dt>
          <dd>{loading ? '—' : godowns.length}</dd>
          <small>Storage locations</small>
        </div>
      </dl>

      {error && (
        <div role="alert" className={styles.alert}>
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className={styles.ghostButton} disabled={loading || saving} onClick={refresh}>
            <RefreshCw size={15} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {mode === 'adjustments' ? (
        <div className={styles.operationLayout}>
          <section className={styles.panel} aria-labelledby="stock-operation-heading">
            <div className={styles.panelHead}>
              <h2 id="stock-operation-heading">Stock operation</h2>
            </div>
            <form onSubmit={operation.onSave} className={styles.form}>
              <fieldset disabled={saving} className={styles.fields}>
                <label htmlFor="stock-kind">
                  Operation
                  <select
                    id="stock-kind"
                    value={operation.kind}
                    onChange={(event) => operation.onKindChange(event.target.value)}
                  >
                    <option value="IN">Stock inward</option>
                    <option value="OUT">Stock outward</option>
                    <option value="TRANSFER">Transfer between locations</option>
                  </select>
                </label>
                <label htmlFor="stock-item">
                  Item <span className={styles.required}>*</span>
                  <select
                    id="stock-item"
                    required
                    value={operation.itemId}
                    onChange={(event) => operation.onItemChange(event.target.value)}
                  >
                    <option value="">Select an item</option>
                    {stocks.map((stock) => (
                      <option key={stock.id} value={stock.id}>
                        {stock.name} · {formatQuantity(stock.quantity)} {stock.unit}
                      </option>
                    ))}
                  </select>
                </label>
                {operation.kind === 'TRANSFER' && (
                  <label htmlFor="stock-from">
                    From location
                    <select
                      id="stock-from"
                      value={operation.fromWarehouseId}
                      onChange={(event) => operation.onFromWarehouseChange(event.target.value)}
                    >
                      <option value="">Unallocated stock</option>
                      {godowns.map((godown) => (
                        <option key={godown.id} value={godown.id}>
                          {godown.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label htmlFor="stock-godown">
                  {operation.kind === 'TRANSFER' ? 'Destination godown' : 'Godown'}
                  {operation.kind === 'TRANSFER' && <span className={styles.required}> *</span>}
                  <select
                    id="stock-godown"
                    required={operation.kind === 'TRANSFER'}
                    value={operation.warehouseId}
                    onChange={(event) => operation.onWarehouseChange(event.target.value)}
                  >
                    <option value="">
                      {operation.kind === 'TRANSFER' ? 'Select destination' : 'Unallocated stock'}
                    </option>
                    {godowns.map((godown) => (
                      <option key={godown.id} value={godown.id}>
                        {godown.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label htmlFor="stock-quantity">
                  Quantity <span className={styles.required}>*</span>
                  <span className={styles.quantity}>
                    <input
                      id="stock-quantity"
                      required
                      type="number"
                      min="0.001"
                      step="0.001"
                      placeholder="0.00"
                      value={operation.quantity}
                      onChange={(event) => operation.onQuantityChange(event.target.value)}
                    />
                    {selectedItem && <span>{selectedItem.unit}</span>}
                  </span>
                </label>
                <label htmlFor="stock-notes" className={styles.wide}>
                  Reason / notes <span className={styles.optional}>Optional</span>
                  <textarea
                    id="stock-notes"
                    rows={3}
                    maxLength={2000}
                    placeholder="Add a reason for this stock operation..."
                    value={operation.notes}
                    onChange={(event) => operation.onNotesChange(event.target.value)}
                  />
                </label>
              </fieldset>
              <div className={styles.formFooter}>
                <span>Changes appear in stock movements.</span>
                <button
                  type="submit"
                  className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
                  disabled={saving || !operation.itemId || !operation.quantity}
                >
                  {saving ? (
                    <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Save size={16} aria-hidden="true" />
                  )}
                  {saving ? 'Posting...' : 'Save stock operation'}
                </button>
              </div>
            </form>
          </section>

          <aside className={`${styles.panel} ${styles.guide}`} aria-label="Stock operation guidance">
            <h2>{selectedItem ? selectedItem.name : 'Current stock'}</h2>
            {selectedItem ? (
              <dl>
                <div>
                  <dt>Total stock</dt>
                  <dd>
                    {formatQuantity(selectedItem.quantity)} <small>{selectedItem.unit}</small>
                  </dd>
                </div>
                <div>
                  <dt>Unallocated</dt>
                  <dd>
                    {formatQuantity(selectedItem.unallocated)} <small>{selectedItem.unit}</small>
                  </dd>
                </div>
              </dl>
            ) : (
              <p>Select an item to see its stock before making a change.</p>
            )}
            <p className={styles.note}>
              {operation.kind === 'TRANSFER'
                ? 'Transfers move stock between locations and keep the total quantity unchanged. Transfer unallocated stock into a godown to assign its location.'
                : operation.kind === 'OUT'
                  ? 'Stock outward reduces the item quantity at the selected location.'
                  : 'Stock inward adds to the item quantity at the selected location.'}
            </p>
            <Link className={styles.textLink} href="/inventory/godowns">
              Manage godowns <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </aside>
        </div>
      ) : (
        <section className={styles.panel} aria-labelledby="stock-summary-heading" aria-busy={loading}>
          <div className={styles.panelHead}>
            <h2 id="stock-summary-heading">
              Stock summary <span className={styles.count}>{loading ? '—' : stocks.length}</span>
            </h2>
            <div className={styles.tools}>
              <label className={styles.search}>
                <Search size={15} aria-hidden="true" />
                <input
                  aria-label="Search inventory"
                  placeholder="Search stock items"
                  value={query}
                  onChange={(event) => onQueryChange(event.target.value)}
                />
                {query && (
                  <button type="button" aria-label="Clear inventory search" onClick={() => onQueryChange('')}>
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </label>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Refresh inventory"
                title="Refresh"
                disabled={loading || saving}
                onClick={refresh}
              >
                <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className={styles.chips} role="group" aria-label="Stock filters">
            {FILTERS.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className={styles.state} role="status">
              <Loader2 size={22} className="animate-spin" aria-hidden="true" />
              <p>Loading inventory...</p>
            </div>
          ) : stocks.length === 0 ? (
            <div className={styles.state} role="status">
              <Boxes size={26} aria-hidden="true" />
              <p>No inventory records found</p>
              <small>
                {error
                  ? 'Refresh inventory to load your stock records.'
                  : 'Add items to start tracking stock and its value.'}
              </small>
              {!error && (
                <Link href="/items" className="btn-secondary inline-flex items-center gap-2">
                  <Package size={15} aria-hidden="true" /> View items
                </Link>
              )}
            </div>
          ) : visible.length === 0 ? (
            <div className={styles.state} role="status">
              <Search size={24} aria-hidden="true" />
              <p>No stock items match your filters</p>
              <button type="button" className="btn-secondary" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <>
              <div className={styles.tableWrap}>
                <table className={`${styles.table} ${styles.stockTable}`}>
                  <thead>
                    <tr>
                      <th scope="col">Item</th>
                      <th scope="col" className={styles.num}>
                        Total qty
                      </th>
                      <th scope="col" className={styles.num}>
                        Unallocated
                      </th>
                      <th scope="col">Godowns</th>
                      <th scope="col" className={styles.num}>
                        Value
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((stock) => {
                      const out = Number(stock.quantity) <= 0;
                      return (
                        <tr key={stock.id}>
                          <td className={styles.itemCell}>
                            <Link href={`/items/${stock.id}`}>{stock.name}</Link>
                            {out && <span className={styles.flag}>Out of stock</span>}
                          </td>
                          <td className={`${styles.num} ${styles.qtyCell}`} data-label="Total">
                            <strong>{formatQuantity(stock.quantity)}</strong> {stock.unit}
                          </td>
                          <td className={`${styles.num} ${styles.unallocCell}`} data-label="Unallocated">
                            {formatQuantity(stock.unallocated)}
                          </td>
                          <td className={styles.godownCell}>
                            {stock.stocks.length ? (
                              <span className={styles.godowns}>
                                {stock.stocks.map((entry) => (
                                  <span key={entry.warehouseId}>
                                    <Warehouse size={12} aria-hidden="true" />
                                    {entry.name} <strong>{formatQuantity(entry.quantity)}</strong>
                                  </span>
                                ))}
                              </span>
                            ) : (
                              <span className={styles.muted}>No godown</span>
                            )}
                          </td>
                          <td className={`${styles.num} ${styles.valueCell}`} data-label="Value">
                            {formatCurrency(multiplyMoney(stock.quantity, stock.purchasePrice))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <footer className={styles.footer}>
                <span>
                  Showing {visible.length} of {stocks.length} items
                </span>
                <span>
                  Shown value <strong>{formatCurrency(visibleValue)}</strong>
                </span>
              </footer>
            </>
          )}
        </section>
      )}

      <section className={styles.panel} aria-labelledby="stock-movements-heading" aria-busy={loading}>
        <div className={styles.panelHead}>
          <h2 id="stock-movements-heading">
            Recent stock movements <span className={styles.count}>{loading ? '—' : recent.length}</span>
          </h2>
        </div>
        {loading ? (
          <div className={styles.state} role="status">
            <Loader2 size={22} className="animate-spin" aria-hidden="true" />
            <p>Loading stock movements...</p>
          </div>
        ) : recent.length === 0 ? (
          <div className={styles.state} role="status">
            <ArrowDownUp size={24} aria-hidden="true" />
            <p>No stock movements yet</p>
            <small>Your stock operations will appear here once recorded.</small>
            {mode === 'summary' && (
              <Link href="/inventory/adjustments" className="btn-secondary inline-flex items-center gap-2">
                <ArrowDownUp size={15} aria-hidden="true" /> Record a stock operation
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.movementTable}`}>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Item</th>
                    <th scope="col">Location</th>
                    <th scope="col">Operation</th>
                    <th scope="col" className={styles.num}>
                      Quantity
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((movement) => (
                    <tr key={movement.id}>
                      <td className={styles.dateCell}>{formatDate(movement.createdAt)}</td>
                      <td className={styles.itemCell}>{movement.item.name}</td>
                      <td className={styles.locationCell}>{movement.warehouse?.name || 'Unallocated'}</td>
                      <td className={styles.kindCell}>
                        <span className={styles.kind} data-kind={movement.kind}>
                          {movement.kind === 'IN' ? (
                            <ArrowDownLeft size={13} aria-hidden="true" />
                          ) : movement.kind === 'OUT' ? (
                            <ArrowUpRight size={13} aria-hidden="true" />
                          ) : (
                            <ArrowDownUp size={13} aria-hidden="true" />
                          )}
                          {KIND_LABEL[movement.kind] ?? movement.kind.replaceAll('_', ' ')}
                        </span>
                      </td>
                      <td className={`${styles.num} ${styles.qtyCell}`} data-label="Qty">
                        <strong>{formatQuantity(movement.quantity)}</strong> {movement.item.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className={styles.footer}>
              <span>
                Showing the latest {recent.length} of {movements.length} movements
              </span>
            </footer>
          </>
        )}
      </section>
    </InventoryShell>
  );
}
