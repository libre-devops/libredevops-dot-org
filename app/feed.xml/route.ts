import { RECENT_UPDATES } from '@/lib/catalog';
import { atomFeed } from '@/lib/feed';

// Written to out/feed.xml by the static export.
export const dynamic = 'force-static';

export function GET() {
    return new Response(atomFeed(RECENT_UPDATES), { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } });
}
