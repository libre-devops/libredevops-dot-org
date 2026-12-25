import { LastUpdated, Layout } from 'nextra-theme-docs'
import { getPageMap } from 'nextra/page-map'

import 'nextra-theme-docs/style.css'

import { DocsBar } from '@/components/docs-bar'
import { PageTools } from '@/components/page-tools'
import { ScrollNav } from '@/components/scroll-nav'

export default async function DocsLayout({
    children
}: {
    children: React.ReactNode
}) {
    const pageMap = await getPageMap('/docs')
    return (
        <Layout
            pageMap={pageMap}
            docsRepositoryBase="https://github.com/libre-devops/libredevops-dot-org/tree/main"
            navbar={<DocsBar />}
            // The bar has the search box, so the phone menu does not need another.
            search={false}
            lastUpdated={<LastUpdated locale="en-GB" />}
            // PageTools has the one link for reporting a mistake.
            feedback={{ content: null }}
            toc={{ title: 'On this page', extraContent: <PageTools /> }}
        >
            {children}
            <ScrollNav />
        </Layout>
    )
}
