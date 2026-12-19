'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import ConfirmDialog from '@/components/ConfirmDialog';
import { toast } from '@/components/ToastProvider';
import type { RowAction } from '@/components/RowActions';
import { api, getApiError, getCurrentUser } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { loadPrintBusiness, printSheetHtml, sheetBlock, sheetTable } from '@/lib/printSheet';
import { whatsappLink } from '@/lib/messageTemplates';
import type { BusinessDocument, PurchaseOrder, PurchaseOrderStatus } from '@/types';

/** Orders that can still be edited, sent, converted or cancelled. */
export const OPEN_ORDER: PurchaseOrderStatus[] = ['DRAFT', 'SENT', 'CONFIRMED'];

const escape = (value: string | number) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function orderMessage(order: PurchaseOrder) {
  return `Purchase order ${order.orderNumber} dated ${formatDate(order.orderDate)}\n${order.items.map((item) => `• ${item.description} × ${Number(item.quantity)} ${item.unit}`).join('\n')}\nTotal: ${formatCurrency(order.grandTotal)}${order.expectedDeliveryDate ? `\nDeliver by: ${formatDate(order.expectedDeliveryDate)}` : ''}`;
}

/** Prints the order through a hidden frame, laid out like a printed invoice (same title bar and company header from Settings → Print). */
export function printPurchaseOrder(order: PurchaseOrder) {
  void loadPrintBusiness().then((business) => {
    const supplier = sheetBlock('Supplier:', [
      ['', order.supplier.name],
      ['Contact No.', order.supplier.phone],
      ['GSTIN', order.supplier.gstin],
    ]);
    const details = sheetBlock('Order Details:', [
      ['Order No.', order.orderNumber],
      ['Date', formatDate(order.orderDate)],
      ['Status', order.status.replaceAll('_', ' ')],
      ['Expected delivery', order.expectedDeliveryDate ? formatDate(order.expectedDeliveryDate) : ''],
      ['Payment terms', order.paymentTerms],
    ]);
    const items = sheetTable(
      ['#', 'Item', 'Qty', 'Price', 'Tax', 'Amount'],
      order.items.map((item, index) => ({ cells: [index + 1, item.description, `${Number(item.quantity)} ${item.unit}`, Number(item.unitPrice).toFixed(2), `${Number(item.taxRate)}%`, Number(item.lineTotal).toFixed(2)] })),
      [2, 3, 4, 5],
    );
    const totals = sheetTable(['Summary', 'Amount'], [
      { cells: ['Subtotal', formatCurrency(order.subTotal)] },
      { cells: ['Tax', formatCurrency(order.taxTotal)] },
      ...(Number(order.discount) ? [{ cells: ['Discount', `- ${formatCurrency(order.discount)}`] }] : []),
      { cells: ['Total', formatCurrency(order.grandTotal)], strong: true },
    ], [1]);
    const notes = [
      order.deliveryLocation ? `<p class="note">Deliver to: <b>${escape(order.deliveryLocation)}</b></p>` : '',
      order.notes ? `<p class="note">Notes: ${escape(order.notes)}</p>` : '',
    ].join('');
    printSheetHtml('Purchase Order', business, `<div class="cols"><div>${supplier}</div><div>${details}</div></div>${items}<div class="totals">${totals}</div>${notes}`);
  });
}

/**
 * The ⋮ actions for a purchase order, plus the confirmation dialogs they open.
 * `onChanged` reloads the caller's data; `onDeleted` runs instead after a delete.
 */
export function usePurchaseOrderActions({ onChanged, onDeleted }: { onChanged: () => void; onDeleted?: () => void }) {
  const router = useRouter();
  const [canDelete, setCanDelete] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [confirm, setConfirm] = useState<{ order: PurchaseOrder; action: 'cancel' | 'delete' } | null>(null);

  useEffect(() => {
    void getCurrentUser().then((user) => setCanDelete(Boolean(user && user.role !== 'STAFF'))).catch(() => undefined);
  }, []);

  async function setStatus(order: PurchaseOrder, status: PurchaseOrderStatus, done: string) {
    setBusyId(order.id);
    try {
      await api.patch(`/purchase-orders/${order.id}/status`, { status });
      toast.success(done, { description: order.orderNumber });
      onChanged();
    } catch (failure) {
      toast.error(getApiError(failure, 'Could not update the order.'));
    } finally {
      setBusyId('');
    }
  }

  async function convert(order: PurchaseOrder) {
    setBusyId(order.id);
    try {
      const { data } = await api.post<BusinessDocument>(`/purchase-orders/${order.id}/convert-to-bill`, undefined, { headers: order.branchId ? { 'X-Branch-Id': order.branchId } : undefined });
      toast.success('Purchase bill created', { description: `${order.orderNumber} → ${data.documentNumber}` });
      router.push(`/documents/${data.id}`);
    } catch (failure) {
      toast.error(getApiError(failure, 'Could not convert the purchase order.'));
      setBusyId('');
    }
  }

  async function runConfirm() {
    if (!confirm) return;
    const { order, action } = confirm;
    setBusyId(order.id);
    try {
      if (action === 'cancel') {
        await api.patch(`/purchase-orders/${order.id}/status`, { status: 'CANCELLED' });
        toast.success('Purchase order cancelled', { description: order.orderNumber });
        onChanged();
      } else {
        await api.delete(`/purchase-orders/${order.id}`);
        toast.success('Purchase order deleted', { description: order.orderNumber });
        if (onDeleted) onDeleted();
        else onChanged();
      }
      setConfirm(null);
    } catch (failure) {
      toast.error(getApiError(failure, action === 'cancel' ? 'Could not cancel the order.' : 'Could not delete the order.'));
    } finally {
      setBusyId('');
    }
  }

  function actionsFor(order: PurchaseOrder, { includeView = true }: { includeView?: boolean } = {}): Array<RowAction | false> {
    const open = OPEN_ORDER.includes(order.status) && !order.convertedDocumentId;
    return [
      includeView && { label: 'View', icon: 'view', href: `/purchases/orders/${order.id}` },
      open && { label: 'Edit', icon: 'edit', href: `/purchases/orders/${order.id}/edit` },
      { label: 'Duplicate', icon: 'duplicate', href: `/purchases/orders/new?duplicateId=${order.id}` },
      { label: 'Print', icon: 'print', onClick: () => printPurchaseOrder(order) },
      { label: 'Send on WhatsApp', icon: 'whatsapp', href: whatsappLink(order.supplier.phone, orderMessage(order)), external: true },
      { label: 'Email supplier', icon: 'email', href: `mailto:${encodeURIComponent(order.supplier.email ?? '')}?subject=${encodeURIComponent(`Purchase order ${order.orderNumber}`)}&body=${encodeURIComponent(orderMessage(order))}`, external: true },
      open && order.status === 'DRAFT' && { label: 'Mark as sent', icon: 'send', onClick: () => void setStatus(order, 'SENT', 'Marked as sent') },
      open && order.status !== 'CONFIRMED' && { label: 'Mark as confirmed', icon: 'send', onClick: () => void setStatus(order, 'CONFIRMED', 'Marked as confirmed') },
      open && { label: 'Convert to purchase bill', icon: 'convert', onClick: () => void convert(order) },
      Boolean(order.convertedDocumentId) && { label: 'Open purchase bill', icon: 'view', href: `/documents/${order.convertedDocumentId}` },
      open && { label: 'Cancel order', icon: 'cancel', danger: true, onClick: () => setConfirm({ order, action: 'cancel' }) },
      canDelete && !order.convertedDocumentId && { label: 'Delete', icon: 'delete', danger: true, onClick: () => setConfirm({ order, action: 'delete' }) },
    ];
  }

  const dialogs = confirm && (
    <ConfirmDialog
      title={confirm.action === 'cancel' ? 'Cancel this purchase order?' : 'Delete this purchase order?'}
      message={confirm.action === 'cancel'
        ? `${confirm.order.orderNumber} to ${confirm.order.supplier.name} will be marked cancelled. It stays in the register and can't be reopened.`
        : `${confirm.order.orderNumber} to ${confirm.order.supplier.name} will be removed permanently. Orders don't affect stock or accounts, so nothing else changes.`}
      confirmLabel={confirm.action === 'cancel' ? 'Cancel order' : 'Delete'}
      busyLabel={confirm.action === 'cancel' ? 'Cancelling...' : 'Deleting...'}
      busy={busyId === confirm.order.id}
      onCancel={() => setConfirm(null)}
      onConfirm={() => void runConfirm()}
    />
  );

  return { actionsFor, dialogs, busyId };
}
