import { useMDXComponents as getDocsMDXComponents } from 'nextra-theme-docs'
import { CodeBlock } from '@/components/code-block'
import { DocsLink } from '@/components/docs-link'
import { Note } from '@/components/note'

export function useMDXComponents(
    components: Record<string, React.ComponentType> = {}
) {
    return {
        ...getDocsMDXComponents(),
        a: DocsLink as React.ComponentType,
        blockquote: Note as React.ComponentType,
        pre: CodeBlock as React.ComponentType,
        ...components
    }
}
