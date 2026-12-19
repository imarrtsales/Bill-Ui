'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  FileSpreadsheet,
  IndianRupee,
  Package,
  Pencil,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import RowActions, { type RowAction } from '@/components/RowActions';
import { ErrorState, LoadingState } from '@/components/ContentState';
import { multiplyMoney } from '@/lib/billing';
import { formatCurrency, formatDate, formatQuantity } from '@/lib/format';
import { printTableNear } from '@/lib/printSheet';
import type { Item } from '@/types';
import styles from './ItemDetailsView.module.css';

export type ItemTransaction = {
  id: string;
  type: 'SALE' | 'PURCHASE';
  number: string;
  date: string;
  quantity: number;
  rate: number;
  total: number;
  status: string;
  href: string;
};

const FIGURES_OPEN_KEY = 'itemDetails.figuresOpen';

/** Whether "Price & stock" is unfolded. Closed by default; the choice is remembered on this device. */
function useFiguresOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(FIGURES_OPEN_KEY) === '1');
    } catch {
      /* Storage unavailable: start closed. */
    }
  }, []);
  const update = useCallback((next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(FIGURES_OPEN_KEY, next ? '1' : '0');
    } catch {
      /* Storage unavailable: the choice lasts for this page only. */
    }
  }, []);
  return [open, update] as const;
}

type Tone = 'good' | 'warn' | 'danger' | 'muted';

/** Plain words and a colour for the status values that sale invoices and purchase bills can carry. */
function statusOf(status: string): { label: string; tone: Tone } {
  switch (status) {
    case 'PAID':
      return { label: 'Paid', tone: 'good' };
    case 'ACCEPTED':
      return { label: 'Accepted', tone: 'good' };
    case 'PARTIALLY_PAID':
      return { label: 'Partly paid', tone: 'warn' };
    case 'UNPAID':
      return { label: 'Unpaid', tone: 'warn' };
    case 'ISSUED':
      return { label: 'Issued', tone: 'warn' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'danger' };
    case 'DRAFT':
      return { label: 'Draft', tone: 'muted' };
    default: {
      const text = status.replaceAll('_', ' ').toLowerCase();
      return { label: text.charAt(0).toUpperCase() + text.slice(1), tone: 'muted' };
    }
  }
}

type ItemDetailsViewProps = {
  items: Item[];
  selectedId: string;
  search: string;
  onSearch: (value: string) => void;
  onSelect: (id: string) => void;
  loading: boolean;
  error: string;
  onRetry: () => void;
  showCategory: boolean;
  isLowStock: (quantity: number) => boolean;

  item: Item | null;
  transactions: ItemTransaction[];
  detailLoading: boolean;
  detailError: string;
  onRetryDetail: () => void;

  canDelete: boolean;
  deleting: boolean;
  onAdd: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onExport: () => void;
  transactionActions: (transaction: ItemTransaction) => Array<RowAction | false | undefined>;
  transactionLabel: (transaction: ItemTransaction) => string;
};

export default function ItemDetailsView(props: ItemDetailsViewProps) {
  const { items, item } = props;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Items"
        action={
          <button
            type="button"
            className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
            onClick={props.onAdd}
          >
            <Plus size={16} /> Add Item
          </button>
        }
      />

      <div className={styles.workspace}>
        {/* ------------------------------ ITEM LIST ------------------------------ */}
        <aside className={styles.list} aria-label="Items">
          <div className={styles.listTools}>
            <label className={styles.search}>
              <Search size={16} aria-hidden="true" />
              <input
                value={props.search}
                onChange={(event) => props.onSearch(event.target.value)}
                placeholder="Search items"
                aria-label="Search items"
              />
            </label>
          </div>
          <div className={styles.listHead} aria-hidden="true">
            <span>Item</span>
            <span>Stock</span>
          </div>
          <div className={styles.listRows}>
            {props.loading ? (
              <LoadingState label="Loading items..." />
            ) : props.error ? (
              <ErrorState message={props.error} onRetry={props.onRetry} />
            ) : items.length ? (
              <ul>
                {items.map((entry) => {
                  const quantity = Number(entry.stockQty ?? 0);
                  const low = props.isLowStock(quantity);
                  const meta = [entry.sku, props.showCategory ? entry.category : undefined].filter(Boolean).join(' · ');
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        className={styles.row}
                        aria-current={entry.id === props.selectedId ? 'true' : undefined}
                        onClick={() => props.onSelect(entry.id)}
                      >
                        <span className={styles.rowText}>
                          <span className={styles.rowName}>{entry.name}</span>
                          {meta && <span className={styles.rowMeta}>{meta}</span>}
                        </span>
                        <span className={styles.rowQty} data-low={low || undefined}>
                          {formatQuantity(quantity)}
                          <small>{low ? 'Low stock' : entry.unit}</small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className={styles.empty}>
                <Package size={22} aria-hidden="true" />
                <p>{props.search.trim() ? 'No matching items' : 'No items yet'}</p>
              </div>
            )}
          </div>
        </aside>

        {/* ------------------------------ DETAILS ------------------------------ */}
        <section className={styles.detail} aria-label="Item details">
          {props.detailLoading ? (
            <div className={styles.panel}>
              <LoadingState label="Loading item..." />
            </div>
          ) : props.detailError ? (
            <div className={styles.panel}>
              <ErrorState message={props.detailError} onRetry={props.onRetryDetail} />
            </div>
          ) : item ? (
            <ItemDetail {...props} item={item} />
          ) : (
            <div className={`${styles.panel} ${styles.empty}`}>
              <Package size={22} aria-hidden="true" />
              <p>Select an item to see its details</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ItemDetail(props: ItemDetailsViewProps & { item: Item }) {
  const { item, transactions } = props;
  const [query, setQuery] = useState('');
  const [showFigures, setShowFigures] = useFiguresOpen();
  const figuresId = useId();
  const quantity = Number(item.stockQty ?? 0);
  const low = props.isLowStock(quantity);
  const taxRate = Number(item.taxRate ?? 0);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return transactions;
    return transactions.filter((entry) =>
      [entry.number, props.transactionLabel(entry), statusOf(entry.status).label, formatDate(entry.date)].some(
        (value) => value.toLowerCase().includes(needle),
      ),
    );
  }, [transactions, query, props]);

  const tags = [
    item.sku && { label: 'SKU', value: item.sku },
    item.hsnSac && { label: 'HSN', value: item.hsnSac },
    props.showCategory && item.category && { label: 'Category', value: item.category },
    { label: 'Unit', value: item.unit },
    { label: 'GST', value: `${Number(taxRate.toFixed(2))}%` },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div className={styles.detailStack}>
      <article className={styles.panel}>
        <header className={styles.itemHead}>
          <div className={styles.itemTitle}>
            <div className={styles.nameRow}>
              <h2 title={item.name}>{item.name}</h2>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Edit item"
                title="Edit item"
                onClick={props.onEdit}
              >
                <Pencil size={15} />
              </button>
              {props.canDelete && (
                <button
                  type="button"
                  className={styles.iconButton}
                  data-danger
                  aria-label="Delete item"
                  title="Delete item"
                  disabled={props.deleting}
                  onClick={props.onDelete}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            <ul className={styles.tags}>
              {tags.map((tag) => (
                <li key={tag.label}>
                  <span>{tag.label}</span> {tag.value}
                </li>
              ))}
            </ul>
            {item.description && <p className={styles.description}>{item.description}</p>}
          </div>
          <Link
            href="/inventory/adjustments"
            className="btn-secondary inline-flex items-center gap-2 whitespace-nowrap"
          >
            <SlidersHorizontal size={16} /> Adjust Stock
          </Link>
        </header>

        <button
          type="button"
          className={styles.toggle}
          aria-expanded={showFigures}
          aria-controls={figuresId}
          onClick={() => setShowFigures(!showFigures)}
        >
          <IndianRupee size={15} aria-hidden="true" />
          <span>Price &amp; stock</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>

        <div className={styles.fold} data-open={showFigures || undefined} inert={!showFigures}>
          <dl className={styles.figures} id={figuresId}>
            <div>
              <dt>Sale price</dt>
              <dd>{formatCurrency(Number(item.salePrice ?? 0))}</dd>
              <small>{item.salePriceTaxMode === 'WITH_TAX' ? 'With tax' : 'Without tax'}</small>
            </div>
            <div>
              <dt>Purchase price</dt>
              <dd>{formatCurrency(Number(item.purchasePrice ?? 0))}</dd>
              <small>{item.purchasePriceTaxMode === 'WITH_TAX' ? 'With tax' : 'Without tax'}</small>
            </div>
            <div data-low={low || undefined}>
              <dt>In stock</dt>
              <dd>
                {formatQuantity(quantity)} <span>{item.unit}</span>
              </dd>
              <small>{low ? 'Low stock' : 'Available'}</small>
            </div>
            <div>
              <dt>Stock value</dt>
              <dd>{formatCurrency(multiplyMoney(item.stockQty ?? 0, item.purchasePrice ?? 0))}</dd>
              <small>At purchase price</small>
            </div>
          </dl>
        </div>
      </article>

      <article className={`${styles.panel} ${styles.transactions}`}>
        <div className={styles.txHeader}>
          <h3>
            Transactions <span className={styles.count}>{transactions.length}</span>
          </h3>
          <div className={styles.txTools}>
            <label className={styles.search}>
              <Search size={15} aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search transactions"
                aria-label="Search transactions"
              />
            </label>
            <button
              type="button"
              className={styles.toolButton}
              aria-label="Print transactions"
              title="Print"
              disabled={!visible.length}
              onClick={(event) => void printTableNear(event.currentTarget, 'Item Transactions', [['Item', item.name]])}
            >
              <Printer size={16} />
            </button>
            <button
              type="button"
              className={styles.toolButton}
              data-export
              aria-label="Export transactions"
              title="Export to Excel (CSV)"
              disabled={!transactions.length}
              onClick={props.onExport}
            >
              <FileSpreadsheet size={16} />
            </button>
          </div>
        </div>

        <div className={styles.txScroll}>
          {visible.length ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Number</th>
                  <th scope="col">Type</th>
                  <th scope="col" className={styles.num}>
                    Quantity
                  </th>
                  <th scope="col" className={styles.num}>
                    Price / unit
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col" className={styles.actionsCol}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => {
                  const status = statusOf(entry.status);
                  return (
                    <tr key={entry.id} data-cancelled={entry.status === 'CANCELLED' || undefined}>
                      <td className={styles.date}>{formatDate(entry.date)}</td>
                      <td className={styles.number}>
                        <Link href={entry.href}>{entry.number}</Link>
                      </td>
                      <td className={styles.typeCell}>
                        <span className={styles.type} data-kind={entry.type}>
                          {entry.type === 'SALE' ? 'Sale' : 'Purchase'}
                        </span>
                      </td>
                      <td className={`${styles.num} ${styles.qtyCell}`} data-label="Qty">
                        {formatQuantity(Math.abs(entry.quantity))} {item.unit}
                      </td>
                      <td className={`${styles.num} ${styles.rateCell}`} data-label="Rate">
                        {formatCurrency(entry.rate)}
                      </td>
                      <td className={styles.statusCell}>
                        <span className={styles.status} data-tone={status.tone}>
                          {status.label}
                        </span>
                      </td>
                      <td className={styles.actionsCol}>
                        <div className="reference-row-actions flex justify-end">
                          <RowActions
                            label={`Actions for ${props.transactionLabel(entry)} ${entry.number}`}
                            actions={props.transactionActions(entry)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className={styles.empty}>
              <p>{transactions.length ? 'No transactions match your search' : 'No transactions yet'}</p>
              {!transactions.length && <small>Sales and purchases of this item will show here.</small>}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
