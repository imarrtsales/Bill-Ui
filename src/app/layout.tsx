import type { Metadata } from 'next';
import AppFrame from '@/components/AppFrame';
import './globals.css';
import './reference.css';
import './brand-theme.css';
// Type scale and root size for every screen width (see the token table at the top of the file).
import './design-tokens.css';
// Loaded last: shows every text colour as black (white only on dark or filled backgrounds).
import './text-black.css';
// Loaded after it: every text bold (see the note at the top of the file).
import './text-bold.css';

export const metadata: Metadata = {
  title: { default: 'iMarrt Billing — Billing & Invoicing', template: '%s · iMarrt Billing' },
  description: 'Professional billing and invoicing software',
  icons: { icon: 'data:,' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppFrame>{children}</AppFrame>
      </body>
    </html>
  );
}
