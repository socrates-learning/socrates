'use client';

import { useSyncExternalStore } from 'react';
import './mobile-study.css';

const phone = '(max-width: 640px), (pointer: coarse) and (max-height: 540px) and (max-width: 1024px)';

function subscribe(update: () => void) {
  const media = window.matchMedia?.(phone);
  media?.addEventListener('change', update);
  return () => media?.removeEventListener('change', update);
}

const matchesPhone = () => window.matchMedia?.(phone).matches ?? false;
const inactive = () => false;
const skip = () => () => {};

export function useMobileStudy(active: boolean) {
  return useSyncExternalStore(active ? subscribe : skip, active ? matchesPhone : inactive, inactive);
}

export function RevealHint() {
  return (
    <div className="study-v2-reveal" aria-hidden="true">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      Tap to reveal answer
    </div>
  );
}
