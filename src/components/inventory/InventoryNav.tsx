import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownUp, Boxes, Warehouse } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import styles from './InventoryPage.module.css';

export type InventoryTab = 'summary' | 'godowns' | 'adjustments';

const TABS: Array<{ id: InventoryTab; href: string; label: string; short: string; icon: typeof Boxes }> = [
  { id: 'summary', href: '/inventory', label: 'Stock summary', short: 'Stock', icon: Boxes },
  { id: 'godowns', href: '/inventory/godowns', label: 'Godowns', short: 'Godowns', icon: Warehouse },
  {
    id: 'adjustments',
    href: '/inventory/adjustments',
    label: 'Adjustments & transfers',
    short: 'Adjustments',
    icon: ArrowDownUp,
  },
];

export default function InventoryNav({ active }: { active: InventoryTab }) {
  return (
    <nav className={styles.tabs} aria-label="Inventory sections">
      {TABS.map(({ id, href, label, short, icon: Icon }) => (
        <Link key={id} href={href} aria-current={active === id ? 'page' : undefined}>
          <Icon size={16} aria-hidden="true" />
          <span className={styles.tabLabel}>{label}</span>
          <span className={styles.tabShort}>{short}</span>
        </Link>
      ))}
    </nav>
  );
}

/** One "Inventory" page: the same title on every section, the tabs under it say which section is open. */
export function InventoryShell({
  active,
  action,
  children,
}: {
  active: InventoryTab;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <PageHeader title="Inventory" action={action} />
      <InventoryNav active={active} />
      <div className={styles.content}>{children}</div>
    </div>
  );
}
