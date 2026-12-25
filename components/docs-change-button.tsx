'use client'

import { MessageSquarePlus } from 'lucide-react'
import { usePathname } from 'next/navigation'

import { siteConfig } from '@/lib/site'

/** Opens an issue on GitHub with this page's address in the title. */
export function DocsChangeButton() {
    const url = `${siteConfig.docsChangeRequest}${encodeURIComponent(usePathname())}`

    return (
        <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="docs-change-btn"
        >
            <MessageSquarePlus size={14} aria-hidden="true" />
            Suggest a change
        </a>
    )
}
