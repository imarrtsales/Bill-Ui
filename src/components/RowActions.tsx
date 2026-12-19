"use client";

import { isValidElement, type ReactNode } from "react";
import {
  ArrowLeftRight,
  BadgeIndianRupee,
  CircleSlash,
  CopyPlus,
  Eye,
  FileDown,
  Mail,
  MoreVertical,
  Printer,
  RotateCcw,
  SendHorizontal,
  SquarePen,
  Trash2,
  Undo2,
} from "lucide-react";
import { MenuButton, MenuLink, Popover } from "@/components/PopoverMenu";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";

/** A menu icon in a small tinted, rounded tile. */
function Tile({ tone, children }: { tone: string; children: ReactNode }) {
  return <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tone}`}>{children}</span>;
}

const stroke = { size: 15, strokeWidth: 2.1 } as const;

/** The same verbs use the same icons in every register. */
export const ACTION_ICONS = {
  view: <Tile tone="bg-sky-50 text-sky-600"><Eye {...stroke} /></Tile>,
  edit: <Tile tone="bg-blue-50 text-blue-600"><SquarePen {...stroke} /></Tile>,
  duplicate: <Tile tone="bg-violet-50 text-violet-600"><CopyPlus {...stroke} /></Tile>,
  print: <Tile tone="bg-slate-100 text-slate-700"><Printer {...stroke} /></Tile>,
  download: <Tile tone="bg-indigo-50 text-indigo-600"><FileDown {...stroke} /></Tile>,
  whatsapp: <Tile tone="bg-[#25D366]/10 text-[#25D366]"><WhatsAppIcon size={16} /></Tile>,
  email: <Tile tone="bg-rose-50 text-rose-500"><Mail {...stroke} /></Tile>,
  send: <Tile tone="bg-cyan-50 text-cyan-600"><SendHorizontal {...stroke} /></Tile>,
  convert: <Tile tone="bg-teal-50 text-teal-600"><ArrowLeftRight {...stroke} /></Tile>,
  payment: <Tile tone="bg-emerald-50 text-emerald-600"><BadgeIndianRupee {...stroke} /></Tile>,
  undo: <Tile tone="bg-amber-50 text-amber-600"><Undo2 {...stroke} /></Tile>,
  restore: <Tile tone="bg-amber-50 text-amber-600"><RotateCcw {...stroke} /></Tile>,
  cancel: <Tile tone="bg-orange-50 text-orange-600"><CircleSlash {...stroke} /></Tile>,
  delete: <Tile tone="bg-red-50 text-red-600"><Trash2 {...stroke} /></Tile>,
} as const;

export type RowAction = {
  label: string;
  icon?: keyof typeof ACTION_ICONS | ReactNode;
  /** A link; `external` opens it in a new tab (WhatsApp, mail). */
  href?: string;
  external?: boolean;
  onClick?: () => void;
  /** Destructive actions are shown in red, after a divider. */
  danger?: boolean;
};

/**
 * A row's ⋮ menu. Falsy entries are skipped, so callers can write
 * `canDelete && { label: "Delete", ... }`.
 */
export default function RowActions({ label, actions }: { label: string; actions: Array<RowAction | false | null | undefined> }) {
  const items = actions.filter((action): action is RowAction => Boolean(action));
  if (!items.length) return null;
  const safe = items.filter((action) => !action.danger);
  const danger = items.filter((action) => action.danger);
  // Named icons come with their tile; a caller's own icon gets a plain tile so every row lines up.
  const icon = (value: RowAction["icon"]) =>
    typeof value === "string" && value in ACTION_ICONS ? ACTION_ICONS[value as keyof typeof ACTION_ICONS]
      : isValidElement(value) ? <Tile tone="bg-slate-100 text-slate-700">{value}</Tile>
      : value;
  const render = (action: RowAction, close: () => void) =>
    action.href ? (
      <MenuLink key={action.label} icon={icon(action.icon)} href={action.href} external={action.external} onClick={close}>{action.label}</MenuLink>
    ) : (
      <MenuButton key={action.label} icon={icon(action.icon)} danger={action.danger} onClick={() => { close(); action.onClick?.(); }}>{action.label}</MenuButton>
    );
  return (
    <Popover
      label={label}
      align="right"
      trigger={(open) => (
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-slate-100 hover:text-slate-800 ${open ? "bg-slate-100 text-slate-800" : "text-slate-500"}`}>
          <MoreVertical size={16} />
        </span>
      )}
    >
      {(close) => (
        <div role="menu" className="w-60 p-1.5 [&>[role=menuitem]]:gap-2.5 [&>[role=menuitem]]:rounded-lg [&>[role=menuitem]]:px-2 [&>[role=menuitem]]:py-1.5 [&>[role=menuitem]]:text-[13px]">
          {safe.map((action) => render(action, close))}
          {safe.length > 0 && danger.length > 0 && <div role="separator" className="my-1.5 border-t border-slate-100" />}
          {danger.map((action) => render(action, close))}
        </div>
      )}
    </Popover>
  );
}
