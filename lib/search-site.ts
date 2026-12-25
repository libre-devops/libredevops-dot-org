/** Types `words` into the docs search box and moves to it, so its results open. */
export function searchSite(words: string) {
    const box = document.querySelector<HTMLInputElement>('.nextra-search input');
    if (!box) return;
    // React keeps its own copy of an input's value, and sees a change only through the native setter.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, words);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.focus();
}
