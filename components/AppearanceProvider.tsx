'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { accountPreference, DEFAULT_PREFERENCE, samePreference, type Appearance, type Preference } from '@/lib/appearance';

type AppearanceContext = {
  owner: string | null;
  epoch: number;
  preference: Preference;
  dirty: boolean;
  preview: (next: Preference | null) => void;
  current: () => boolean;
  begin: () => boolean;
  finish: (saved?: Preference) => void;
  choice: Appearance;
  ready: boolean;
  saving: boolean;
  error: string;
  save: (choice: Appearance) => Promise<void>;
};
const Context = createContext<AppearanceContext | null>(null);

export function AppearanceProvider({ children, initial = DEFAULT_PREFERENCE }: { children: ReactNode; initial?: Preference }) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState<Preference | null>(null);
  const [identity, setIdentity] = useState({ owner: null as string | null, epoch: 0 });
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const account = useRef<string | null>(null);
  const generation = useRef(0);
  const pending = useRef(false);
  const revision = useRef(0);

  useEffect(() => {
    let mounted = true;
    const started = revision.current;
    let receivedSession = false;
    void supabase.auth.getUser().then(({ data }) => {
      if (!mounted || revision.current !== started || pending.current) return;
      // An initial token can predate an edit on another device. Accept the
      // existing fresh user lookup only for the same, still untouched session.
      if (receivedSession && (!data.user || account.current !== data.user.id)) return;
      account.current = data.user?.id ?? null;
      setIdentity({ owner: account.current, epoch: generation.current });
      setSaved(accountPreference(data.user?.user_metadata));
      setReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      if (_event !== 'INITIAL_SESSION') revision.current += 1;
      receivedSession = true;
      const incoming = session?.user.id ?? null;
      // Token refreshes belong to the same save. A new identity never does.
      if (incoming !== account.current) {
        generation.current += 1;
        account.current = incoming;
        setIdentity({ owner: incoming, epoch: generation.current });
        setDraft(null);
        pending.current = false;
        setSaving(false);
      }
      if (!pending.current) {
        const next = accountPreference(session?.user.user_metadata);
        setSaved(next);
        setDraft(previous => previous && samePreference(previous, next) ? null : previous);
      }
      setReady(true);
      setError('');
    });
    return () => {
      mounted = false;
      account.current = null;
      generation.current += 1;
      pending.current = false;
      subscription.unsubscribe();
    };
  }, []);

  // These closures belong to one render's authenticated identity. Old Profile
  // callbacks cannot preview, acknowledge or release another account's save.
  const current = () => identity.owner === account.current && identity.epoch === generation.current;
  function preview(next: Preference | null) {
    if (current()) setDraft(next && !samePreference(saved, next) ? next : null);
  }
  function begin() {
    if (!current() || !identity.owner || !ready || pending.current) return false;
    revision.current += 1;
    pending.current = true;
    setSaving(true);
    return true;
  }
  function finish(confirmed?: Preference) {
    if (!current()) return;
    if (confirmed) {
      setSaved(confirmed);
      setDraft(null);
    }
    pending.current = false;
    setSaving(false);
  }

  async function save(next: Appearance) {
    if (pending.current || !ready || !account.current) return;
    const userId = account.current;
    const started = generation.current;
    const isCurrent = () => account.current === userId && generation.current === started;
    revision.current += 1;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/profile/appearance', { method: 'PUT', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appearance: next }) });
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Appearance could not be saved. Please sign in again.');
      const result = await response.json();
      if (!response.ok || result.appearance !== next) throw new Error(result.error || 'Appearance could not be saved. Please try again.');
      if (!isCurrent()) return;
      setSaved({ ...saved, appearance: next });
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

  return <Context.Provider value={{
    ...identity, preference: draft ?? saved, dirty: !!draft && !samePreference(saved, draft),
    current, preview, begin, finish, choice: saved.appearance, ready, saving, error, save,
  }}>{children}</Context.Provider>;
}

export function ProfileSession({ owner, children }: { owner: string; children: ReactNode }) {
  const session = useAppearance();
  if (!session.ready) return <p role="status">Loading profile…</p>;
  if (session.owner !== owner) return <a href="/profile">Account changed. Reload profile</a>;
  return <ProfileGeneration key={session.epoch}>{children}</ProfileGeneration>;
}

function ProfileGeneration({ children }: { children: ReactNode }) {
  const { preview } = useAppearance();
  const clear = useRef(preview);
  useEffect(() => {
    const reset = clear.current;
    return () => reset(null);
  }, []);
  return children;
}

export function useAppearance() {
  const value = useContext(Context);
  if (!value) throw new Error('AppearanceProvider is required.');
  return value;
}
