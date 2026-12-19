'use client';
import type { ReactNode } from 'react';
import SettingsNav from '@/components/settings/SettingsNav';

/**
 * Security and Team inside Settings: the same left menu as the preference pages, without their owner-only lock, because every
 * user must be able to set up MFA and the Team page checks its own permissions.
 */
export default function AccountSettingsLayout({ children }: { children: ReactNode }) {
  return <div className="reference-settings"><SettingsNav /><div className="reference-settings-content">{children}</div></div>;
}
