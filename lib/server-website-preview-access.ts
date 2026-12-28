import 'server-only';

import { publicInformation } from './website-access';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase-server';

// Request-scoped verification: never trust browser-supplied identity headers or
// user-editable metadata. Reuse the application's Auth, roles and deletion fence.
const viewer = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return null;

  const [role, active] = await Promise.all([
    supabase.from('user_roles').select('role').eq('user_id', auth.user.id).maybeSingle(),
    supabase.rpc('account_is_active'),
  ]);
  if (role.error || active.error || active.data !== true) return 'denied';
  return role.data?.role ?? 'denied';
});

export const requireAdminWebsitePreview = cache(async () => {
  const role = await viewer();
  if (!role) redirect('/login?next=%2Fwebsite');
  if (role !== 'admin') redirect('/');
});

export async function websiteViewer(path: string) {
  if (!publicInformation(path)) {
    await requireAdminWebsitePreview();
    return true;
  }
  const role = await viewer();
  return role === 'admin' || role === 'learner' || role === 'editor';
}
