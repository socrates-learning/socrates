import { redirect } from 'next/navigation';
import AdminUsersPage from '../users/page';
import { createSupabaseServerClient } from '@/lib/supabase-server';

export default async function ConceptQualityPage() {
  const client = await createSupabaseServerClient();
  const { data: admin } = await client.rpc('is_admin');
  if (admin !== true) redirect('/admin/users');
  return <AdminUsersPage />;
}
