import { getSettings } from '../../../../lib/admin-api';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) { return getSettings(request); }
