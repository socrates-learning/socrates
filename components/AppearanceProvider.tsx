'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { accountAppearance, resolvedAppearance, type Appearance } from '@/lib/appearance';

type AppearanceContext = { choice: Appearance; ready: boolean; saving: boolean; error: string; save: (choice: Appearance) => Promise<void> };
const Context = createContext<AppearanceContext | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<Appearance>('light');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const account = useRef<string | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);

  useEffect(() => {
    let mounted = true;
    let receivedSession = false;
    void supabase.auth.getUser().then(({ data }) => {
      if (!mounted || receivedSession) return;
      account.current = data.user?.id ?? null;
      setChoice(accountAppearance(data.user?.user_metadata));
      setReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      receivedSession = true;
      const incoming = session?.user.id ?? null;
      // Token refreshes belong to the same save. A new identity never does.
      if (incoming !== account.current) {
        generation.current += 1;
        account.current = incoming;
        pending.current = false;
        setSaving(false);
      }
      if (!pending.current) setChoice(accountAppearance(session?.user.user_metadata));
      setReady(true);
      setError('');
    });
    return () => {
      mounted = false;
      generation.current += 1;
      pending.current = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.appearance = resolvedAppearance(choice, media.matches); };
    apply();
    media.addEventListener('change', apply);
    return () => { media.removeEventListener('change', apply); };
  }, [choice]);

  async function save(next: Appearance) {
    if (pending.current || !ready || !account.current) return;
    const userId = account.current;
    const started = generation.current;
    const isCurrent = () => account.current === userId && generation.current === started;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/profile/appearance', { method: 'PUT', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appearance: next }) });
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Appearance could not be saved. Please sign in again.');
      const result = await response.json();
      if (!response.ok || result.appearance !== next) throw new Error(result.error || 'Appearance could not be saved. Please try again.');
      if (!isCurrent()) return;
      setChoice(next);
      // Refresh this browser's metadata too, so later route changes and sign-ins agree.
      await supabase.auth.refreshSession();
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? reason.message : 'Appearance could not be saved. Please try again.');
    } finally {
      if (isCurrent()) {
        pending.current = false;
        setSaving(false);
      }
    }
  }

  return <Context.Provider value={{ choice, ready, saving, error, save }}>{children}</Context.Provider>;
}

export function useAppearance() {
  const value = useContext(Context);
  if (!value) throw new Error('AppearanceProvider is required.');
  return value;
}
