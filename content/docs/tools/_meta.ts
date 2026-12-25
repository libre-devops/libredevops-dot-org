// One "Tools" link in the sidebar. Every entry there is sent with every docs page, so the
// tools themselves are listed on the index instead.
const theme = { layout: 'full', toc: false, pagination: false, copyPage: false } as const

const meta = { '*': { theme, display: 'hidden' } } as const

export default meta
