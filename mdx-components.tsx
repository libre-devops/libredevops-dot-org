import { useMDXComponents as getDocsMDXComponents } from 'nextra-theme-docs'
import { CodeBlock } from '@/components/code-block'
import { DocsLink } from '@/components/docs-link'

export function useMDXComponents(
    components: Record<string, React.ComponentType> = {}
) {
    return {
        ...getDocsMDXComponents(),
        a: DocsLink as React.ComponentType,
        pre: CodeBlock as React.ComponentType,
        ...components
    }
}
