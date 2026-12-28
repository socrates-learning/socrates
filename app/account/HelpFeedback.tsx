'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { INBOX_CATEGORIES } from '@/lib/admin-inbox';
import styles from './HelpFeedback.module.css';

export default function HelpFeedback({ owner }: { owner: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<string | null>(null);
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [contact, setContact] = useState(false);
  const [permissions, setPermissions] = useState<{id:string;category:string;granted_at:string}[]>([]);
  const [disabled, setDisabled] = useState(false);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_, session) => {
      if (session?.user.id !== owner) {
        dialog.current?.close();
        setDisabled(true);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [owner]);

  async function send(form: HTMLFormElement) {
    if (locked.current || disabled) return;
    const group = form.querySelector('fieldset')!;
    group.disabled = false;
    const fields = new FormData(form);
    group.disabled = uncertain;
    const category = INBOX_CATEGORIES.find(value => value === fields.get('category'));
    if (!category) return setError('Choose a category.');
    const body = String(fields.get('body') || '').trim();
    if (!body) return setError('Enter a message.');
    locked.current = true;
    setPending(true);
    setError('');
    request.current ??= crypto.randomUUID();
    const consent = fields.has('contact');
    try {
      const { data, error: failure } = await supabase.rpc('submit_help', {
        p_key: request.current, p_category: category, p_body: body, p_consent: consent,
      });
      if (failure && ['42501','22023','23514','P0429'].includes(failure.code)) {
        request.current = null;
        setUncertain(false);
        setError(failure.code === 'P0429' ? 'Message limit reached. Please try later.' : 'Check your message and verified account access.');
      } else if (failure || !data) throw Error();
      else {
        setSent(data); setContact(consent); setUncertain(false);
        request.current = null; form.reset();
      }
    } catch {
      setUncertain(true);
      setError('Delivery is uncertain. Retry this same message to confirm it.');
    } finally { locked.current = false; setPending(false); }
  }
  async function open() {
    dialog.current?.showModal();
    const { data, error } = await supabase.rpc('help_permissions');
    if (!error && Array.isArray(data)) setPermissions(data);
  }

  async function withdraw(id: string) {
    const result = await supabase.rpc('withdraw_help_contact', { p_id: id });
    if (result.error) return setError('Could not withdraw permission. Try again.');
    setPermissions(items => items.filter(item => item.id !== id));
    setContact(false);
    setError('');
  }

  if (disabled) return null;
  return <>
    <button className={styles.launch} type="button" onClick={() => void open()}>Help &amp; Feedback</button>
    <dialog className={styles.dialog} ref={dialog} aria-labelledby="help-title" onCancel={e => { if (pending) e.preventDefault(); }}>
      <h2 id="help-title">Help &amp; Feedback</h2>
      {sent ? <>
        <p role="status">Thank you. Your message reached the Socrates team.</p>
        {contact && <button type="button" onClick={() => void withdraw(sent)}>Withdraw reply permission</button>}
        <button type="button" onClick={() => { setSent(''); setError(''); dialog.current?.close(); }}>Done</button>
      </> : <form onSubmit={e => { e.preventDefault(); void send(e.currentTarget); }}>
        <fieldset disabled={pending || uncertain}><label>Category<select name="category" required defaultValue=""><option value="" disabled>Choose a category</option>{INBOX_CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Message<textarea name="body" required readOnly={pending || uncertain} maxLength={4000} rows={6} /></label>
        <small>Up to 4,000 characters. Please leave out passwords and sensitive account information.</small>
        <label className={styles.permission}>
          <input type="checkbox" name="contact" />
          <span>Allow Socrates to reply using my verified account email.</span>
        </label></fieldset>
        {permissions.length > 0 && <details><summary>Manage reply permissions</summary>
          {permissions.map(item => <p key={item.id}>{item.category} · {new Date(item.granted_at).toLocaleString()} <button type="button" onClick={() => void withdraw(item.id)}>Withdraw</button></p>)}
        </details>}
        <div className={styles.actions}><button type="button" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" disabled={pending}>{pending ? 'Sending…' : uncertain ? 'Retry' : 'Send Message'}</button></div>
      </form>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  </>;
}
