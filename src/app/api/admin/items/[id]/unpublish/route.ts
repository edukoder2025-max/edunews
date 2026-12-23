import { unpublishItem } from '../../../../../../lib/admin-api';
export const dynamic = 'force-dynamic';
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return unpublishItem(request, id);
}
