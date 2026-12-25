// One polite live region for the page, made on first use, so a table with a copy button on every
// row does not need a live region on every row.
let region: HTMLElement | null = null;
let clear: ReturnType<typeof setTimeout> | undefined;

/** Reads `message` out to a screen reader. `show` also puts it on screen for six seconds. */
export function announce(message: string, show = false) {
    if (!region?.isConnected) {
        region = document.createElement('div');
        region.setAttribute('role', 'status');
        document.body.append(region);
    }
    clearTimeout(clear);
    region.className = show ? 'tool-toast' : 'tool-sr-only';
    region.textContent = '';
    const target = region;
    setTimeout(() => { target.textContent = message; }, 50);
    clear = setTimeout(() => { target.textContent = ''; target.className = 'tool-sr-only'; }, 6000);
}
