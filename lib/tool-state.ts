// The part of an address that holds a tool's settings. No imports, so it runs under node --test.
//
//   ?region=uksouth&show=preview     choices, written as they change
//   #in=q1bKyy9JLVay...              entries, written only when the reader asks for that link
//
// A browser sends the query string to the server and never sends what follows "#". So the query
// holds only choices from our own lists, and what the reader typed or pasted goes after the "#".

export type StateValue = string | number | boolean | string[];
export type StateSpec = Record<string, { default: StateValue; entry?: boolean }>;
export type StateOf<S extends StateSpec> = {
    [K in keyof S]: S[K]['default'] extends boolean ? boolean
        : S[K]['default'] extends number ? number
            : S[K]['default'] extends string[] ? string[] : string;
};

/** Longest fragment written. Chat tools cut longer links. */
export const MAX_FRAGMENT = 8000;

function parse(raw: string, like: StateValue): StateValue {
    if (typeof like === 'boolean') return raw === '1';
    if (typeof like === 'number') return Number.isFinite(Number(raw)) && raw !== '' ? Number(raw) : like;
    if (Array.isArray(like)) return raw ? raw.split(',') : [];
    return raw;
}

function print(value: StateValue): string {
    if (typeof value === 'boolean') return value ? '1' : '0';
    return Array.isArray(value) ? value.join(',') : String(value);
}

export function readChoices<S extends StateSpec>(spec: S, search: string): Partial<StateOf<S>> {
    const params = new URLSearchParams(search);
    const out: Record<string, StateValue> = {};
    for (const [key, { default: d, entry }] of Object.entries(spec)) {
        const raw = params.get(key);
        if (raw !== null && !entry) out[key] = parse(raw, d);
    }
    return out as Partial<StateOf<S>>;
}

/** The query string for these settings, without entries. '' when everything is at its default. */
export function writeChoices<S extends StateSpec>(spec: S, state: StateOf<S>): string {
    const params = new URLSearchParams();
    for (const [key, { default: d, entry }] of Object.entries(spec)) {
        const value = print(state[key as keyof S] as StateValue);
        if (!entry && value !== print(d)) params.set(key, value);
    }
    const text = params.toString();
    return text ? `?${text}` : '';
}

const toBase64Url = (bytes: Uint8Array) => {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (text: string) =>
    Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream, limit: number) {
    const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(through).getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) { await reader.cancel(); throw new Error('too long'); }
        parts.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
}

/** Choices and entries together. Throws 'too long' past MAX_FRAGMENT. */
export async function writeAll<S extends StateSpec>(spec: S, state: StateOf<S>): Promise<string> {
    const entries: Record<string, StateValue> = {};
    for (const [key, { default: d, entry }] of Object.entries(spec)) {
        const value = state[key as keyof S] as StateValue;
        if (entry && print(value) !== print(d)) entries[key] = value;
    }
    const choices = writeChoices(spec, state);
    if (Object.keys(entries).length === 0) return choices;
    const packed = await pipe(new TextEncoder().encode(JSON.stringify(entries)), new CompressionStream('deflate-raw'), 1_000_000);
    const fragment = `#in=${toBase64Url(packed)}`;
    if (fragment.length > MAX_FRAGMENT) throw new Error('too long');
    return choices + fragment;
}

/** The entries in a link. {} when there are none, or when the link was cut or changed. */
export async function readEntries<S extends StateSpec>(spec: S, hash: string): Promise<Partial<StateOf<S>>> {
    if (!hash.startsWith('#in=')) return {};
    try {
        const bytes = await pipe(fromBase64Url(hash.slice(4)), new DecompressionStream('deflate-raw'), 1_000_000);
        const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
        const out: Record<string, StateValue> = {};
        for (const [key, { default: d, entry }] of Object.entries(spec)) {
            const value = (raw as Record<string, unknown> | null)?.[key];
            const same = Array.isArray(d)
                ? Array.isArray(value) && value.every((v) => typeof v === 'string')
                : typeof value === typeof d;
            if (entry && same) out[key] = value as StateValue;
        }
        return out as Partial<StateOf<S>>;
    } catch {
        return {};
    }
}
