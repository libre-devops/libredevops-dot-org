/** True when every word of `query` is somewhere in `text`, in any order and any case. */
export function matchesWords(text: string, query: string): boolean {
    const haystack = text.toLowerCase();
    return query.toLowerCase().split(/\s+/).every((word) => haystack.includes(word));
}
