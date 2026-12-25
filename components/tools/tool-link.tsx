import Link from 'next/link';
import { Wrench } from 'lucide-react';

import { toolBySlug, toolHref } from '@/lib/tools';

export interface ToolLinkProps {
    /** A slug in lib/tools.ts. A slug that is not there fails the build. */
    slug: string;
    /** What the reader does next, starting with a verb: "Plan the ranges". */
    action: string;
}

/** One line in a cheatsheet or a standard that leads to the tool for the job. */
export function ToolLink({ slug, action }: ToolLinkProps) {
    const tool = toolBySlug(slug);
    return (
        <p className="tool-link">
            <Wrench size={16} aria-hidden="true" />
            <span><Link href={toolHref(tool)} prefetch={false}>{action}</Link> in {tool.title}.</span>
        </p>
    );
}
