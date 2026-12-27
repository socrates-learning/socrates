'use client';

import { useLayoutEffect } from 'react';
import { usePathname } from 'next/navigation';
import { DEFAULT_PREFERENCE, resolvedAppearance } from '@/lib/appearance';
import { useAppearance } from './AppearanceProvider';

export function AppearanceRoot() {
  const path = usePathname();
  const { preference } = useAppearance();
  const { theme, appearance } = /^\/website(?:\/|$)/.test(path) ? DEFAULT_PREFERENCE : preference;
  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const root = document.documentElement.dataset;
      root.theme = theme;
      root.appearance = resolvedAppearance(appearance, media.matches);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, appearance]);
  return null;
}
