import { importPage } from 'nextra/pages'
import { getPageMap } from 'nextra/page-map'
// Aliased on import: this is a nextra factory, not a React hook. Under the
// use* name react-hooks/rules-of-hooks rejects it inside an async component.
import { useMDXComponents as getMDXComponents } from 'nextra-theme-docs'

import { PageToc } from '@/components/page-toc'
import { PageTools } from '@/components/page-tools'

type PageMapItem = {
    route?: string
    children?: PageMapItem[]
}

function collectSegments(items: PageMapItem[], out: string[][] = []): string[][] {
    for (const item of items) {
        if (item.route) {
            // Strip /docs/ prefix - params are relative to the catch-all base
            const rel = item.route.replace(/^\/docs\/?/, '').split('/').filter(Boolean)
            if (rel.length > 0) out.push(rel)
        }
        if (item.children) collectSegments(item.children, out)
    }
    return out
}

// Build static params from the page map, scoped to /docs
export async function generateStaticParams() {
    const pageMap = await getPageMap('/docs')
    return collectSegments(pageMap as PageMapItem[]).map(mdxPath => ({ mdxPath }))
}

export async function generateMetadata(props: {
    params: Promise<{ mdxPath: string[] }>
}) {
    const params = await props.params
    // Prepend 'docs' so importPage resolves from the content root
    const { metadata } = await importPage(['docs', ...params.mdxPath])
    return metadata
}

export default async function Page(props: {
    params: Promise<{ mdxPath: string[] }>
}) {
    const params = await props.params
    const result = await importPage(['docs', ...params.mdxPath])
    const { default: MDXContent, toc, metadata, ...rest } = result
    const { wrapper: Wrapper } = getMDXComponents()
    return (
        <Wrapper toc={toc} metadata={metadata} bottomContent={<PageTools />} {...rest}>
            <div id="main-content" />
            <PageToc toc={toc} />
            <MDXContent {...props} params={params} />
        </Wrapper>
    )
}
