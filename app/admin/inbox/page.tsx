import { redirect } from 'next/navigation';
import AdminUsersPage from '../users/page';
import { createSupabaseServerClient } from '@/lib/supabase-server';

export default async function InboxPage() {
  const client = await createSupabaseServerClient();
  const { data } = await client.rpc('is_admin');
  if (data !== true) redirect('/admin/users');
  return <AdminUsersPage />;
}
