import './globals.css';
import './appearance.css';
import './themes.css';
import { headers } from 'next/headers';
import { accountPreference } from '@/lib/appearance';
import { AppearanceRoot } from '@/components/AppearanceRoot';
import { AppearanceProvider } from '@/components/AppearanceProvider';
import { SocratesShellProvider } from '@/components/application-shell/SocratesShell';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Socrates',
  description: 'Concept-network learning platform for pharmacology.'
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const request = await headers();
  const [theme, appearance] = (request.get('x-socrates-palette') || '').split(':');
  const initial = accountPreference({ socrates_theme: theme, socrates_appearance: appearance });
  const site = /^\/website(?:\/|$)/.test(request.get('x-socrates-path') || '');
  return (
    <html lang="en" suppressHydrationWarning data-theme={site ? 'official' : initial.theme}
      data-appearance={site || initial.appearance === 'system' ? 'light' : initial.appearance}>
      <head>
        {!site && initial.appearance === 'system' && <script dangerouslySetInnerHTML={{
          __html: "if(matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.dataset.appearance='navy'",
        }} />}
      </head>
      <body><AppearanceProvider initial={initial}><AppearanceRoot /><SocratesShellProvider>{children}</SocratesShellProvider></AppearanceProvider></body>
    </html>
  );
}
