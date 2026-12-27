'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Camera, LockKeyhole, Settings, UserRound } from 'lucide-react';
import { useAppearance } from '@/components/AppearanceProvider';
import { AppearanceSelector } from '@/components/AppearanceSelector';
import { ProfileSecurity } from '@/components/ProfileSecurity';
import { useRouter } from 'next/navigation';
import { SocratesShell, useSocratesNavigationGuard } from '@/components/application-shell/SocratesShell';
import { EMPTY_PERSONAL_DETAILS, PROFILE_LANGUAGES, normalizeDisplayName, normalizePersonalDetails, validateProfilePhoto, type PersonalDetails } from '@/lib/personal-profile';
import styles from './PersonalProfile.module.css';

async function profileRequest(url: string, init: RequestInit) {
  const response = await fetch(url, { ...init, cache: 'no-store', redirect: 'error' });
  const type = response.headers.get('content-type')?.split(';')[0];
  const photoRead = url === '/api/profile/photo' && !init.method;
  // Authentication middleware may redirect an expired session. An HTML login
  // page is never an acknowledgement that profile data was read or saved.
  if (response.redirected || (response.ok && !(photoRead
    ? response.status === 204 || ['image/jpeg', 'image/png', 'image/webp'].includes(type || '')
    : type === 'application/json'))) throw new Error('Your session could not be verified. Please sign in again and retry.');
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error || 'Your changes could not be saved. Please try again.');
  }
  return response;
}

function Avatar({ url, className }: { url: string | null; className: string }) {
  return <div className={className}>
    {url
      // A private blob, never a public or metadata-provided URL.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={url} alt="Your profile photo" />
      : <UserRound aria-label="Default profile picture" role="img" strokeWidth={1.4} />}
  </div>;
}

export function PersonalProfile({ initialTab = 'information', email, initialDisplayName, initialDetails = EMPTY_PERSONAL_DETAILS, memberSince = '', timeZones = ['UTC'], role }: {
  initialTab?: 'information' | 'security' | 'preferences'; email: string; initialDisplayName: string; initialDetails?: PersonalDetails; memberSince?: string; timeZones?: string[]; role: 'admin' | 'editor' | 'learner';
}) {
  const router = useRouter();
  const appearance = useAppearance();
  const [tab, setTab] = useState<'information' | 'security' | 'preferences'>(initialTab);
  // Do not expose hidden credential fields to browser autofill before the
  // learner opens Security. Once opened, retain that tab's unsaved drafts.
  const [securityVisited, setSecurityVisited] = useState(initialTab === 'security');
  const [details, setDetails] = useState(initialDetails);
  const [savedDetails, setSavedDetails] = useState(initialDetails);
  const [securityDirty, setSecurityDirty] = useState(false);
  const [securityBusy, setSecurityBusy] = useState(false);
  const securityState = useCallback((dirty: boolean, pending: boolean) => { setSecurityDirty(dirty); setSecurityBusy(pending); }, []);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const leaving = useRef(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const confirmation = useRef<HTMLDialogElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const requestedNavigation = useRef<(() => void) | null>(null);
  const [savedName, setSavedName] = useState(initialDisplayName);
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [savedPhoto, setSavedPhoto] = useState<Blob | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(true);
  const [photoError, setPhotoError] = useState('');
  const [photoRetry, setPhotoRetry] = useState(0);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const saving = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const detailsDirty = JSON.stringify(details) !== JSON.stringify(savedDetails);
  const profileDirty = appearance.dirty || displayName !== savedName || detailsDirty || Boolean(file) || removePhoto;
  const dirty = profileDirty || securityDirty;
  const mayLeave = useCallback((resume?: () => void) => {
    if (saving.current || securityBusy) return false;
    if (dirty) {
      if (resume && !requestedNavigation.current) {
        requestedNavigation.current = resume;
        returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setConfirmOpen(true);
      }
      return false;
    }
    leaving.current = true; return true;
  }, [dirty, securityBusy]);
  useSocratesNavigationGuard(mayLeave);

  useEffect(() => { if (dirty) leaving.current = false; }, [dirty]);
  useEffect(() => {
    if (confirmOpen && confirmation.current && !confirmation.current.open) {
      confirmation.current.showModal();
      keepEditing.current?.focus();
    }
  }, [confirmOpen]);

  function cancelNavigation() {
    requestedNavigation.current = null;
    setConfirmOpen(false);
    confirmation.current?.close();
    returnFocus.current?.focus();
    returnFocus.current = null;
  }
  function discardAndLeave() {
    if (saving.current || securityBusy) return;
    const navigate = requestedNavigation.current;
    requestedNavigation.current = null;
    discard();
    setSecurityVisited(false); setSecurityDirty(false);
    leaving.current = true;
    setConfirmOpen(false);
    confirmation.current?.close();
    navigate?.();
  }
  function openTab(next: typeof tab) {
    if (next === 'security') setSecurityVisited(true);
    setTab(next);
  }

  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => { if (!leaving.current && (dirty || saving.current || securityBusy)) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [dirty, securityBusy]);

  useEffect(() => {
    const controller = new AbortController();
    setPhotoLoading(true);
    setPhotoError('');
    void (async () => {
      try {
        const response = await profileRequest('/api/profile/photo', { signal: controller.signal });
        const photo = response.status === 204 ? null : await response.blob();
        if (!controller.signal.aborted) setSavedPhoto(photo);
      } catch (cause) {
        if (!controller.signal.aborted) setPhotoError(cause instanceof Error ? cause.message : 'Your photo could not be loaded.');
      } finally { if (!controller.signal.aborted) setPhotoLoading(false); }
    })();
    return () => controller.abort();
  }, [photoRetry]);

  const shownPhoto = removePhoto ? null : file || savedPhoto;
  useEffect(() => {
    const url = shownPhoto ? URL.createObjectURL(shownPhoto) : null;
    setPhotoUrl(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [shownPhoto]);

  function choosePhoto(next: File | undefined) {
    setMessage(''); setError('');
    if (!next) return;
    try { validateProfilePhoto(next); setFile(next); setRemovePhoto(false); }
    catch (cause) { setError((cause as Error).message); }
    if (fileInput.current) fileInput.current.value = '';
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    setError(''); setMessage('');
    let name: string; let normalizedDetails: PersonalDetails;
    try { name = normalizeDisplayName(displayName); normalizedDetails = normalizePersonalDetails(details); if (file) validateProfilePhoto(file); }
    catch (cause) { setError((cause as Error).message); return; }
    if (!appearance.begin()) return;
    const profileChanged = name !== savedName || detailsDirty;
    const preference = appearance.dirty ? appearance.preference : undefined;
    saving.current = true; setBusy(true);
    let nameSaved = false;
    let refreshRequired = false;
    try {
      if (profileChanged || preference) {
        const response = await profileRequest('/api/profile', { method: 'PUT', headers: {
          'Content-Type': 'application/json', 'x-profile-owner': appearance.owner!,
        }, body: JSON.stringify({ ...(profileChanged ? { displayName: name } : {}), ...preference, ...(detailsDirty ? { details: normalizedDetails } : {}) }) });
        const result = await response.json();
        if (!appearance.current()) return;
        if (preference && (result.theme !== preference.theme || result.appearance !== preference.appearance)) {
          throw new Error('Appearance was not confirmed. Please retry.');
        }
        if (profileChanged) { setSavedName(result.displayName); setDisplayName(result.displayName); }
        if (detailsDirty) { setSavedDetails(result.details || normalizedDetails); setDetails(result.details || normalizedDetails); }
        nameSaved = true; refreshRequired = result.refreshRequired;
        router.refresh();
      } else { setDisplayName(name); }
      if (file) {
        await profileRequest('/api/profile/photo', { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
        if (!appearance.current()) return;
        setSavedPhoto(file); setFile(null); setPhotoError('');
      } else if (removePhoto) {
        await profileRequest('/api/profile/photo', { method: 'DELETE' });
        if (!appearance.current()) return;
        setSavedPhoto(null); setRemovePhoto(false); setPhotoError('');
      }
      setMessage(refreshRequired
        ? preference ? 'Changes saved. Sign in again to refresh your account preferences.' : 'Changes saved. Sign in again to refresh your Home greeting.'
        : 'Changes saved.');
    } catch (cause) {
      if (!appearance.current()) return;
      const detail = cause instanceof Error ? cause.message : 'Please try again.';
      setError(nameSaved && preference ? 'Profile and appearance saved. ' + detail : nameSaved ? `Your display name was saved. ${detail}` : detail);
    } finally {
      if (appearance.current()) {
        appearance.finish(nameSaved ? preference : undefined);
        saving.current = false; setBusy(false);
      }
    }
  }

  function changeDetail<K extends keyof PersonalDetails>(key: K, value: PersonalDetails[K]) {
    setDetails(current => ({ ...current, [key]: value })); setMessage(''); setError('');
  }
  function discard() {
    appearance.preview(null);
    setDisplayName(savedName); setDetails(savedDetails); setFile(null); setRemovePhoto(false); setMessage(''); setError('');
  }
  const tabs = [
    { id: 'information' as const, label: 'Profile Information', Icon: null },
    { id: 'security' as const, label: 'Account Security', Icon: LockKeyhole },
    { id: 'preferences' as const, label: 'Preferences', Icon: Settings },
  ];
  return <div className={styles.shell}><SocratesShell variant="header" role={role} onHome={() => { window.location.assign('/'); }} headerAction={<button type="button" className={styles.backHome} onClick={() => { const navigate = () => window.location.assign('/'); if (mayLeave(navigate)) navigate(); }}><ArrowLeft aria-hidden="true" />Back to Home</button>}>
    <main className={styles.page}>
      <div className={styles.heading}><h1>Profile</h1><p>Manage your personal information and account settings.</p></div>
      <div className={styles.grid}>
        <section className={`${styles.panel} ${styles.summary}`} aria-label="Profile summary">
          <div className={styles.avatarWrap}><Avatar url={photoUrl} className={styles.avatar} /><button type="button" aria-label="Change profile photo" className={styles.camera} disabled={busy || photoLoading} onClick={() => { setTab('information'); fileInput.current?.click(); }}><Camera aria-hidden="true" /></button></div>
          <h2>{savedName || 'Your profile'}</h2>
          <p className={styles.username}>{savedDetails.username ? `@${savedDetails.username}` : 'Username not set'}</p>
          <p className={styles.summaryEmail}>{email}</p>
          {memberSince && <p className={styles.memberSince}>Member since {memberSince}</p>}
          <fieldset className={styles.photoManagement} disabled={busy || photoLoading} hidden={tab !== 'information'}>
            <legend className={styles.visuallyHidden}>Profile Picture</legend>
            <input ref={fileInput} className={styles.visuallyHidden} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload profile picture" tabIndex={-1} onChange={event => choosePhoto(event.target.files?.[0])} />
            <div className={styles.actions}><button type="button" className={styles.secondary} onClick={() => fileInput.current?.click()}>{shownPhoto ? 'Change Photo' : 'Upload Photo'}</button><button type="button" className={styles.remove} disabled={!shownPhoto} onClick={() => { setFile(null); setRemovePhoto(Boolean(savedPhoto)); setMessage(''); setError(''); }}>Remove Photo</button></div>
            <p className={styles.hint}>JPEG, PNG, or WebP. Up to 3 MB. Images are cropped to a circle.</p>
          </fieldset>
          <blockquote className={styles.quote}>“A disciplined mind leads to a brighter tomorrow.”<span>A DAILY REMINDER</span></blockquote>
        </section>
        <section className={`${styles.panel} ${styles.editor}`} aria-label="Profile settings">
          <div className={styles.tabs} role="tablist" aria-label="Profile settings">{tabs.map(({ id, label, Icon }, index) => <button key={id} ref={element => { tabRefs.current[index] = element; }} id={`profile-tab-${id}`} role="tab" type="button" aria-selected={tab === id} aria-controls={`profile-panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => openTab(id)} onKeyDown={event => {
            let next = index;
            if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
            else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = tabs.length - 1;
            else return;
            event.preventDefault(); openTab(tabs[next].id); tabRefs.current[next]?.focus();
          }}>{Icon && <Icon aria-hidden="true" />}{label}</button>)}</div>
          <form hidden={tab === 'security'} noValidate onSubmit={event => { void save(event); }} aria-busy={busy}>
            <fieldset disabled={busy || photoLoading} className={styles.fields}>
              <legend className={styles.visuallyHidden}>Profile details</legend>
              <div id="profile-panel-information" role="tabpanel" aria-labelledby="profile-tab-information" hidden={tab !== 'information'}>
                <div className={styles.sectionHeading}><div><h2>Profile Information</h2><p>Update your personal information and how you appear on Socrates.</p></div></div>
                <div className={styles.formGrid}>
                  <div><label className={styles.field} htmlFor="profile-display-name">Display Name<input id="profile-display-name" name="displayName" type="text" autoComplete="nickname" maxLength={160} value={displayName} aria-describedby="profile-name-hint" onChange={event => { setDisplayName(event.target.value); setMessage(''); setError(''); }} /></label><p id="profile-name-hint" className={styles.hint}>This is how Socrates will greet you. Up to 80 characters; leave blank to keep your existing greeting.</p></div>
                  <div><label className={styles.field}>Email Address<input type="email" value={email} readOnly /></label><p className={styles.hint}>Manage your email in Account Security.</p></div>
                  <div><label className={styles.field}>Username<input name="profileUsername" autoComplete="off" maxLength={30} value={details.username} onChange={event => changeDetail('username', event.target.value)} /></label><p className={styles.hint}>A private profile label. Your sign-in email stays the same.</p></div>
                  <div><label className={styles.field}>Age <span>(optional)</span><input type="number" min={0} max={120} step={1} value={details.age ?? ''} onChange={event => changeDetail('age', event.target.value === '' ? null : Number(event.target.value))} /></label><p className={styles.hint}>Leave empty if you prefer.</p></div>
                  <div><label className={styles.field}>Location <span>(optional)</span><input autoComplete="off" placeholder="City, state/region, or country" maxLength={100} value={details.location} onChange={event => changeDetail('location', event.target.value)} /></label><p className={styles.hint}>Optional and private to your account.</p></div>
                </div>
                {photoLoading && <p role="status" className={styles.hint}>Loading your photo…</p>}
                {photoError && <div role="alert" className={styles.error}>{photoError} <button className={styles.secondary} type="button" onClick={() => setPhotoRetry(value => value + 1)}>Retry</button></div>}
              </div>
              <div id="profile-panel-preferences" role="tabpanel" aria-labelledby="profile-tab-preferences" hidden={tab !== 'preferences'}>
                <div className={styles.sectionHeading}><span className={styles.sectionIcon}><Settings aria-hidden="true" /></span><div><h2>Preferences</h2><p>Language, time zone and workspace appearance.</p></div></div>
                <div className={styles.formGrid}>
                  <div><label className={styles.field}>Preferred Language <span>(optional)</span><select value={details.language} onChange={event => changeDetail('language', event.target.value)}><option value="">Not set</option>{PROFILE_LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label><p className={styles.hint}>Saved as a preference. Socrates currently uses English.</p></div>
                  <div><label className={styles.field}>Time Zone <span>(optional)</span><select value={details.timeZone} onChange={event => changeDetail('timeZone', event.target.value)}><option value="">Not set</option>{[...new Set([...timeZones, ...(details.timeZone ? [details.timeZone] : [])])].map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}</select></label><p className={styles.hint}>Saved privately. Existing study times and deadlines are unchanged.</p></div>
                </div>
                <AppearanceSelector preference={appearance.preference} dirty={appearance.dirty}
                  onChange={next => { setMessage(''); setError(''); appearance.preview(next); }} />
              </div>
              <div className={styles.saveRow}><button type="button" className={styles.secondary} disabled={!profileDirty} onClick={discard}>Discard Changes</button><button type="submit" className={styles.primary} disabled={!profileDirty}>{busy ? 'Saving…' : 'Save Changes'}</button></div>
            </fieldset>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            {message && <p role="status" className={styles.success}>{message}</p>}
          </form>
          <div id="profile-panel-security" role="tabpanel" aria-labelledby="profile-tab-security" hidden={tab !== 'security'}>{securityVisited && <ProfileSecurity email={email} onState={securityState} />}</div>
        </section>
      </div>
    </main>
    <dialog ref={confirmation} className={styles.leaveDialog} aria-labelledby="profile-leave-title" aria-describedby="profile-leave-message" onCancel={event => { event.preventDefault(); cancelNavigation(); }} onClose={() => { if (requestedNavigation.current) cancelNavigation(); }} onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      if (!choices.length) return;
      event.preventDefault();
      const current = choices.findIndex(choice => choice === document.activeElement);
      choices[(current + (event.shiftKey ? -1 : 1) + choices.length) % choices.length].focus();
    }}>
      <h2 id="profile-leave-title">Unsaved Changes</h2>
      <p id="profile-leave-message">You have unsaved profile changes. Would you like to discard them?</p>
      <div className={styles.leaveActions}>
        <button ref={keepEditing} type="button" onClick={cancelNavigation}>Keep Editing</button>
        <button type="button" onClick={discardAndLeave} disabled={busy || securityBusy}>Discard Changes</button>
      </div>
    </dialog>
  </SocratesShell></div>;
}
