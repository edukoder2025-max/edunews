import { AdminWorkspace } from '../../../components/admin-workspace';
export const dynamic = 'force-dynamic';
export default async function AdminDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let decodedId = id;
  try { decodedId = decodeURIComponent(id); } catch { decodedId = id; }
  return <AdminWorkspace view="detail" itemId={decodedId} />;
}
