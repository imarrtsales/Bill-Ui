'use client';

import type { ReactNode } from 'react';
import { amountToWords } from '@/lib/numberToWords';
import { formatDate, formatQuantity } from '@/lib/format';
import { normalizePreferences } from '@/lib/preferences';
import { formatAmount } from '@/components/settings/printSettingsTypes';
import { calculateInvoice, roundOffAmount } from './invoiceTotals';
import type { Invoice } from '@/types';

/**
 * A saved sale invoice laid out like the printed copy: same title, business header, bill-to block,
 * item table, totals and signature, following the company's Print settings (Settings → Print).
 */
export default function InvoiceDocument({ invoice, balanceDue }: { invoice: Invoice; balanceDue: number }) {
  const preferences = normalizePreferences(invoice.business?.preferences);
  const settings = preferences.printRegular;
  const columns = preferences.printColumns;
  const title = preferences.printNames.saleInvoice || 'Tax Invoice';
  const money = (value: number | string) => `₹${formatAmount(Number(value) || 0, settings.amountWithDecimal, settings.amountWithGrouping)}`;

  const business = invoice.business;
  const businessName = business?.legalName || business?.name || '';
  const party = invoice.party;

  // Split each saved line total (which includes tax) into taxable value and tax, the same way the bill was calculated.
  const computed = calculateInvoice(
    invoice.items.map((item) => ({ key: item.id, description: item.description, quantity: Number(item.quantity), unitPrice: Number(item.unitPrice), taxRate: Number(item.taxRate), taxInclusive: Boolean(item.taxInclusive) })),
  ).lines;
  const lines = invoice.items.map((item, index) => ({ item, taxable: computed[index]?.subtotal ?? 0, tax: computed[index]?.tax ?? 0 }));
  const totalQuantity = invoice.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const lineTaxTotal = lines.reduce((sum, line) => sum + line.tax, 0);
  const lineAmountTotal = invoice.items.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0);

  // Tax summary grouped by HSN/SAC and rate.
  const taxGroups = Object.values(
    lines.reduce<Record<string, { hsn: string; rate: number; taxable: number; tax: number }>>((groups, line) => {
      const rate = Number(line.item.taxRate || 0);
      const hsn = line.item.hsnSac || '—';
      const key = `${hsn}|${rate}`;
      groups[key] ??= { hsn, rate, taxable: 0, tax: 0 };
      groups[key].taxable += line.taxable;
      groups[key].tax += line.tax;
      return groups;
    }, {}),
  ).filter((group) => group.tax > 0);

  const columnCount = 4 + Number(columns.showHsnColumn) + Number(columns.showGstColumn);
  const roundOff = roundOffAmount(invoice);
  const discount = Number(invoice.discount || 0);
  const hasBank = settings.showBankDetails && Boolean(settings.bankName || settings.bankAccountNumber || settings.bankIfsc || settings.upiId);
  const shipTo = party.shippingAddr && party.shippingAddr.trim() !== (party.billingAddr ?? '').trim() ? party.shippingAddr : '';

  return (
    <article
      aria-label={`${title} ${invoice.invoiceNumber}`}
      className="mx-auto w-full max-w-[860px] overflow-hidden border border-slate-400 bg-white text-xs text-slate-900 shadow-[0_6px_24px_rgba(15,23,42,0.08)] sm:text-sm"
      style={{ fontFamily: settings.template === 'classic' ? 'Georgia, serif' : undefined }}
    >
      <div className="relative border-b border-slate-400 px-6 py-3 text-center">
        {settings.printOriginalDuplicate && <span className="absolute right-4 top-3 rounded border border-slate-400 px-2 py-0.5 text-caption font-bold uppercase tracking-wide">Original</span>}
        <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h2>
      </div>

      <div className="flex items-center gap-4 border-b border-slate-400 px-6 py-4">
        {settings.companyLogo && <img src={settings.companyLogo} alt="" className="h-16 w-16 shrink-0 rounded object-contain" />}
        <div className="min-w-0">
          {settings.showCompanyName && businessName && <p className="text-xl font-extrabold leading-tight sm:text-2xl">{businessName}</p>}
          {settings.showAddress && business?.address && <p className="mt-1 whitespace-pre-line">{business.address}</p>}
          {((settings.showPhone && business?.phone) || (settings.showEmail && business?.email)) && (
            <p className="mt-1">
              {settings.showPhone && business?.phone && <>Phone: <strong>{business.phone}</strong></>}
              {settings.showPhone && business?.phone && settings.showEmail && business?.email && <span className="mx-1.5">·</span>}
              {settings.showEmail && business?.email && <>Email: <strong>{business.email}</strong></>}
            </p>
          )}
          {settings.showGstin && business?.gstin && <p className="mt-1">GSTIN: <strong>{business.gstin}</strong></p>}
        </div>
      </div>

      <div className="grid border-b border-slate-400 sm:grid-cols-2">
        <div className="border-b border-slate-400 sm:border-b-0 sm:border-r">
          <SectionLabel>Bill To:</SectionLabel>
          <div className="space-y-0.5 px-4 py-3">
            <p className="font-bold">{party.name}</p>
            {party.billingAddr && <p className="whitespace-pre-line">{party.billingAddr}</p>}
            {party.phone && <p>Contact No.: {party.phone}</p>}
            {party.gstin && <p>GSTIN: {party.gstin}</p>}
          </div>
        </div>
        <div>
          <SectionLabel>Invoice Details:</SectionLabel>
          <div className="space-y-0.5 px-4 py-3">
            <p>Invoice No.: <strong>{invoice.invoiceNumber}</strong></p>
            <p>Date: {formatDate(invoice.issueDate)}</p>
            {invoice.dueDate && <p>Due Date: {formatDate(invoice.dueDate)}</p>}
            {invoice.placeOfSupply && <p>Place of Supply: {invoice.placeOfSupply}</p>}
          </div>
        </div>
      </div>

      {shipTo && (
        <div className="border-b border-slate-400">
          <SectionLabel>Ship To:</SectionLabel>
          <p className="whitespace-pre-line px-4 py-3">{shipTo}</p>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-left">
          <thead>
            <tr className="bg-slate-50">
              <Th>#</Th>
              <Th className={settings.expandTable ? 'w-full' : ''}>Item name</Th>
              {columns.showHsnColumn && <Th>HSN/SAC</Th>}
              <Th align="right">Quantity</Th>
              <Th align="right">Price/unit</Th>
              {columns.showGstColumn && <Th align="right">GST</Th>}
              <Th align="right" last>Amount</Th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ item, tax }, index) => (
              <tr key={item.id}>
                <Td>{index + 1}</Td>
                <Td className="font-semibold">{item.description}</Td>
                {columns.showHsnColumn && <Td>{item.hsnSac || ''}</Td>}
                <Td align="right">{formatQuantity(item.quantity)}{item.unit ? ` ${item.unit.toUpperCase()}` : ''}</Td>
                <Td align="right">{money(item.unitPrice)}</Td>
                {columns.showGstColumn && <Td align="right">{money(tax)} ({Number(item.taxRate || 0)}%)</Td>}
                <Td align="right" last className="font-semibold">{money(item.lineTotal)}</Td>
              </tr>
            ))}
            {Array.from({ length: Math.max(0, settings.minRows - lines.length) }).map((_, index) => (
              <tr key={`blank-${index}`}><Td colSpan={columnCount} last>&nbsp;</Td></tr>
            ))}
            <tr className="bg-slate-50 font-bold">
              <Td colSpan={2}>TOTAL</Td>
              {columns.showHsnColumn && <Td />}
              <Td align="right">{settings.totalItemQuantity ? formatQuantity(totalQuantity) : ''}</Td>
              <Td />
              {columns.showGstColumn && <Td align="right">{money(lineTaxTotal)}</Td>}
              <Td align="right" last>{money(lineAmountTotal)}</Td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="grid border-t border-slate-400 lg:grid-cols-2">
        {settings.taxDetails && taxGroups.length > 0 ? (
          <div className="overflow-x-auto border-b border-slate-400 lg:border-b-0 lg:border-r">
            <SectionLabel>Tax Summary:</SectionLabel>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr><Th>HSN/SAC</Th><Th align="right">Taxable Amt.</Th><Th align="right">Rate</Th><Th align="right" last>Tax Amt.</Th></tr>
              </thead>
              <tbody>
                {taxGroups.map((group) => (
                  <tr key={`${group.hsn}-${group.rate}`}>
                    <Td>{group.hsn}</Td>
                    <Td align="right">{money(group.taxable)}</Td>
                    <Td align="right">{group.rate}%</Td>
                    <Td align="right" last className="font-semibold">{money(group.tax)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="hidden lg:block lg:border-r lg:border-slate-400" />}

        <div>
          <div className="divide-y divide-slate-200">
            <SummaryRow label="Sub Total" value={money(invoice.subTotal)} />
            {discount > 0 && <SummaryRow label="Discount" value={`- ${money(discount)}`} />}
            <SummaryRow label="Tax" value={money(invoice.taxTotal)} />
            {roundOff !== 0 && <SummaryRow label="Round off" value={`${roundOff < 0 ? '- ' : ''}${money(Math.abs(roundOff))}`} />}
            <SummaryRow label="Total" value={money(invoice.grandTotal)} bold />
          </div>
          {settings.amountInWords && (
            <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5">
              <p className="font-bold">Invoice Amount In Words:</p>
              <p className="mt-0.5">{amountToWords(Number(invoice.grandTotal), settings.amountInWordsFormat)}</p>
            </div>
          )}
          {(settings.receivedAmount || settings.balanceAmount) && (
            <div className="divide-y divide-slate-200 border-t border-slate-200">
              {settings.receivedAmount && <SummaryRow label="Received" value={money(invoice.amountPaid)} />}
              {settings.balanceAmount && <SummaryRow label="Balance" value={money(balanceDue)} />}
            </div>
          )}
        </div>
      </div>

      {settings.printDescription && invoice.notes && (
        <div className="border-t border-slate-400">
          <SectionLabel>Description:</SectionLabel>
          <p className="whitespace-pre-line px-4 py-3">{invoice.notes}</p>
        </div>
      )}

      <div className="grid border-t border-slate-400 sm:grid-cols-2">
        {hasBank ? (
          <div className="border-b border-slate-400 sm:border-b-0 sm:border-r">
            <SectionLabel>Bank Details:</SectionLabel>
            <div className="space-y-0.5 px-4 py-3">
              {settings.bankName && <p>Bank Name: {settings.bankName}</p>}
              {settings.bankAccountNumber && <p>Bank Account No.: {settings.bankAccountNumber}</p>}
              {settings.bankIfsc && <p>Bank IFSC code: {settings.bankIfsc}</p>}
              {settings.upiId && <p>UPI ID: {settings.upiId}</p>}
            </div>
          </div>
        ) : <div className="hidden sm:block sm:border-r sm:border-slate-400" />}
        <div>
          <SectionLabel>For: {businessName}</SectionLabel>
          <div className="flex min-h-[96px] flex-col items-end justify-end px-4 py-3 text-right">
            {settings.printReceivedBy && <p className="mb-1 self-start">Received by: ______________</p>}
            {settings.printDeliveredBy && <p className="mb-1 self-start">Delivered by: ______________</p>}
            {settings.signatureImage && <img src={settings.signatureImage} alt="Signature" className="mt-2 h-10 object-contain" />}
            <p className="mt-1 font-semibold">{settings.signatureText || 'Authorized Signatory'}</p>
          </div>
        </div>
      </div>

      {settings.printAcknowledgement && (
        <div className="border-t-2 border-dashed border-slate-400 px-6 py-3">
          <p className="font-bold">Acknowledgement</p>
          <p className="mt-0.5">Received goods as per invoice {invoice.invoiceNumber} dated {formatDate(invoice.issueDate)} in good condition.</p>
          <p className="mt-4">Receiver&apos;s signature: ______________</p>
        </div>
      )}
    </article>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="border-b border-slate-300 bg-slate-50 px-4 py-2 font-bold">{children}</p>;
}

function Th({ children, align = 'left', last, className = '' }: { children?: ReactNode; align?: 'left' | 'right'; last?: boolean; className?: string }) {
  return <th className={`border-b border-slate-300 px-2.5 py-2 font-bold ${last ? '' : 'border-r'} ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}>{children}</th>;
}

function Td({ children, align = 'left', colSpan, last, className = '' }: { children?: ReactNode; align?: 'left' | 'right'; colSpan?: number; last?: boolean; className?: string }) {
  return <td colSpan={colSpan} className={`border-b border-slate-200 px-2.5 py-2 ${last ? '' : 'border-r'} ${align === 'right' ? 'whitespace-nowrap text-right' : 'text-left'} ${className}`}>{children}</td>;
}

function SummaryRow({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-2 ${bold ? 'text-base font-extrabold' : ''}`}>
      <span>{label}</span>
      <span className="flex items-center gap-2"><span>:</span><span className={bold ? '' : 'font-semibold'}>{value}</span></span>
    </div>
  );
}
