import type { ReactNode } from 'react';

import { noteKind } from '@/lib/note-kind';

/** A `>` block in a docs page, styled by the label it opens with: a rule, a warning, a reference. */
export function Note({ children }: { children?: ReactNode }) {
    return <blockquote className={`note note--${noteKind(children)}`}>{children}</blockquote>;
}
