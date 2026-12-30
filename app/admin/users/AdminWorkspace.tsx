'use client';

import { useCallback, useState, type KeyboardEvent, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { ConceptQuality } from '../concept-quality/ConceptQuality';
import css from '../concept-quality/quality.module.css';
import { ChartColumn, Mail, Users } from 'lucide-react';
import { AdminInbox, InboxCount } from './AdminInbox';
import styles from './AdminUsers.module.css';

const tabs = ['users', 'inbox', 'quality'] as const;
type Tab = typeof tabs[number];

export function AdminWorkspace({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [tab, setTab] = useState<Tab>(path === '/admin/concept-quality' ? 'quality' : path === '/admin/inbox' ? 'inbox' : 'users');
  const [inboxVisited, setInboxVisited] = useState(path === '/admin/inbox');
  const selectTab = useCallback((next: Tab) => {
    if (next === 'inbox') setInboxVisited(true);
    setTab(next);
    const url = next === 'quality' ? '/admin/concept-quality' : next === 'inbox' ? '/admin/inbox' : '/admin/users';
    if (window.location.pathname !== url) window.history.replaceState(null, '', url);
  }, []);
  const openInbox = useCallback(() => selectTab('inbox'), [selectTab]);

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const next = event.key === 'Home' ? 'users' : event.key === 'End' ? 'quality'
      : tabs[(tabs.indexOf(tab) + offset + tabs.length) % tabs.length];
    selectTab(next);
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#admin-tab-${next}`)?.focus();
  }

  return <main className={styles.page}>
    <section className={styles.panel} aria-labelledby="admin-title">
      <div className={styles.heading}>
        <div><p className={styles.eyebrow}>Administration</p><h1 id="admin-title">Admin</h1><p className={styles.description}>Manage Socrates and support our learning community.</p></div>
        <p className={styles.quote}>Better questions<br />build a brighter future.</p>
      </div>
      <div className={`${styles.tabs} ${css.tabs}`} role="tablist" aria-label="Admin workspace">
        <button type="button" role="tab" id="admin-tab-users" aria-controls="admin-panel-users" aria-selected={tab === 'users'} tabIndex={tab === 'users' ? 0 : -1} onKeyDown={navigateTabs} onClick={() => selectTab('users')}><Users aria-hidden="true" />User Management</button>
        <button type="button" role="tab" id="admin-tab-inbox" aria-controls="admin-panel-inbox" aria-selected={tab === 'inbox'} tabIndex={tab === 'inbox' ? 0 : -1} onKeyDown={navigateTabs} onClick={openInbox}><Mail aria-hidden="true" />Inbox<InboxCount /></button>
        <button type="button" role="tab" id="admin-tab-quality" aria-controls="admin-panel-quality" aria-selected={tab === 'quality'} tabIndex={tab === 'quality' ? 0 : -1} onKeyDown={navigateTabs} onClick={() => selectTab('quality')}><ChartColumn aria-hidden="true" />Concept Quality</button>
      </div>
      <div id="admin-panel-users" role="tabpanel" aria-labelledby="admin-tab-users" hidden={tab !== 'users'} className={styles.tabPanel}>{children}</div>
      <div id="admin-panel-inbox" role="tabpanel" aria-labelledby="admin-tab-inbox" hidden={tab !== 'inbox'} className={styles.tabPanel}>{inboxVisited && <AdminInbox onNavigationBlocked={openInbox} />}</div>
      <div id="admin-panel-quality" role="tabpanel" aria-labelledby="admin-tab-quality" hidden={tab !== 'quality'} className={styles.tabPanel}>
        {tab === 'quality' && <ConceptQuality />}
      </div>
    </section>
  </main>;
}
