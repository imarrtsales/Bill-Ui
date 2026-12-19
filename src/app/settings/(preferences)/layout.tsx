'use client';
import type { ReactNode } from 'react';
import SettingsNav from '@/components/settings/SettingsNav';
import { SettingsAccess } from '@/components/settings/SettingsControls';

export default function PreferencesLayout({ children }: { children: ReactNode }) {
  return <div className="reference-settings"><SettingsNav /><SettingsAccess><div className="reference-settings-content">{children}</div></SettingsAccess></div>;
}
