// Pagefind results link to a page, not to a row in it. To let a page such as
// the Defender XDR & Sentinel table reference open pre-filtered on what the
// reader searched for, the last query typed into the docs search box is kept
// in sessionStorage for a short while.

const KEY = 'ldo:last-search';
const MAX_AGE_MS = 2 * 60 * 1000;

export function rememberSearch(query: string): void {
    const q = query.trim();
    if (q.length < 2) return;
    try {
        sessionStorage.setItem(KEY, JSON.stringify({ q, t: Date.now() }));
    } catch {
        // Storage can be unavailable (private mode, blocked); prefill is a nicety.
    }
}

/** The query from `?q=`, or a docs search made in the last two minutes. Consumed once. */
export function takeIncomingSearch(): string | null {
    try {
        const fromUrl = new URLSearchParams(window.location.search).get('q');
        if (fromUrl && fromUrl.trim()) return fromUrl.trim();
        const raw = sessionStorage.getItem(KEY);
        if (!raw) return null;
        sessionStorage.removeItem(KEY);
        const { q, t } = JSON.parse(raw) as { q?: unknown; t?: unknown };
        if (typeof q !== 'string' || typeof t !== 'number' || Date.now() - t > MAX_AGE_MS) return null;
        return q;
    } catch {
        return null;
    }
}
