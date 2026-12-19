'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getCurrentUser } from '@/lib/api';

const TABS: Array<[string, string]> = [
  ['/settings/general', 'GENERAL'],
  ['/settings/transaction', 'TRANSACTION'],
  ['/settings/print', 'PRINT'],
  ['/settings/taxes-gst', 'TAXES & GST'],
  ['/settings/transaction-message', 'TRANSACTION MESSAGE'],
  ['/settings/party', 'PARTY'],
  ['/settings/item', 'ITEM'],
];

/** The left menu of every Settings screen, so Security and Team sit beside the preference pages. Team is for owners and admins. */
export default function SettingsNav() {
  const pathname = usePathname();
  const [canManageTeam, setCanManageTeam] = useState(false);
  useEffect(() => {
    let active = true;
    void getCurrentUser().then((user) => { if (active) setCanManageTeam(user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN'); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const links: Array<[string, string]> = [
    ['/settings', 'ALL SETTINGS'],
    ...TABS,
    ['/settings/passcode', 'ADD & EDIT PASSCODE'],
    ...(canManageTeam ? [['/settings/team', 'TEAM & PERMISSIONS'] as [string, string]] : []),
    ['/settings/security', 'ACCOUNT SECURITY'],
    ['/businesses', 'MULTI FIRM'],
    ['/dashboard', 'CLOSE SETTINGS'],
  ];
  return (
    <aside className="reference-settings-nav">
      <div className="brand-settings-heading"><h1>Settings</h1></div>
      {links.map(([href, label]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>{label}</Link>)}
    </aside>
  );
}
