import Link from 'next/link';

import { BadgePill } from '@/components/catalog-card';
import { TOOL_GROUPS, TOOLS, toolHref } from '@/lib/tools';

/** The tools index, from lib/tools.ts. No JavaScript of its own. */
export function ToolsIndex() {
    return (
        <>
            {TOOL_GROUPS.map((group) => {
                const tools = TOOLS.filter((t) => t.group === group);
                if (!tools.length) return null;
                const id = group.toLowerCase().replace(/ /g, '-');
                return (
                    <section key={group} className="tools-index-group" aria-labelledby={id}>
                        <h2 id={id} className="catalog-group-title">{group}</h2>
                        <ul className="tools-index">
                            {tools.map((t) => (
                                <li key={t.slug}>
                                    <Link href={toolHref(t)} prefetch={false}>{t.title}</Link>
                                    {t.badge && <>{' '}<BadgePill badge={t.badge} /></>}
                                    <p>{t.purpose}</p>
                                </li>
                            ))}
                        </ul>
                    </section>
                );
            })}
        </>
    );
}
