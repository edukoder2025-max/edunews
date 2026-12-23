import { handleAdminGscGet, handleAdminGscPost } from '../../../../../lib/admin-gsc-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleAdminGscGet(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleAdminGscPost(request);
}
