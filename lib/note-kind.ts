import { Children, isValidElement, type ReactNode } from 'react';

export type NoteKind = 'rule' | 'warning' | 'tip' | 'see-also' | 'meta' | 'note';

/** The label a note opens with, in bold, to the kind of note it is. `**Rule (Standard only):**` is a rule too. */
const LABELS: Record<string, NoteKind> = {
    Rule: 'rule',
    'See also': 'see-also',
    Versions: 'meta',
    'Last reviewed': 'meta',
    Scope: 'meta',
    Grounding: 'meta',
};

/** U+26A0 and U+1F6A8 are the warning sign and the siren, U+2705 is the tick. */
const SIGNS: [RegExp, NoteKind][] = [
    [/^[\u{26a0}\u{1f6a8}]/u, 'warning'],
    [/^\u{2705}/u, 'tip'],
];

const childrenOf = (node: ReactNode): ReactNode =>
    isValidElement<{ children?: ReactNode }>(node) ? node.props.children : undefined;

/** Reads the kind of a blockquote from the start of its first paragraph. */
export function noteKind(children: ReactNode): NoteKind {
    const paragraph = Children.toArray(children).find((c) => isValidElement(c));
    const first = Children.toArray(childrenOf(paragraph))[0];
    if (typeof first === 'string') return SIGNS.find(([sign]) => sign.test(first.trimStart()))?.[1] ?? 'note';
    const label = Children.toArray(childrenOf(first)).join('');
    return LABELS[label.replace(/( \([^)]*\))?:$/, '')] ?? 'note';
}
