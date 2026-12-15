import { NextRequest, NextResponse } from 'next/server';
import { config, ContactError, matchSecret, singleContactWrite } from '../../../../lib/google-contacts-server';
import { labelAction, labelConnection } from '../../../../lib/server/google-label-sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !matchSecret(request.headers.get('authorization') ?? '', 'Bearer ' + secret)) {
    return reply({ message: 'Unauthorized.' }, 401);
  }

  const settings = config();
  if (!settings?.mongo) return reply({ skipped: 'Google Contacts is not configured for the connected CRM.' });
  try {
    return await singleContactWrite(settings, async () => {
      if (!await labelConnection(settings)) return reply({ skipped: 'No active Google Contacts label.' });
      const result = await labelAction(settings, 'pull', {}, 'google-contacts-cron');
      return reply({ updated: result.changed, pendingImport: result.pending, needsReview: result.issues?.length ?? 0, lastSync: result.lastSync });
    });
  } catch (error) {
    if (error instanceof ContactError) return reply({ message: error.message }, error.status);
    return reply({ message: 'Scheduled Google Contacts sync failed.' }, 503);
  }
}
