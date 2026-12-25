# libredevops.org

Source for [libredevops.org](https://libredevops.org) - a platform engineering portfolio and documentation site covering DevOps, Azure, Terraform, and security engineering.

[![Build and Deploy](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/nextjs.yml/badge.svg?branch=main)](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/nextjs.yml)
[![CodeQL](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/codeql.yml)
[![Last deployment](https://img.shields.io/github/deployments/libre-devops/libredevops-dot-org/github-pages?label=last%20deployment&logo=github)](https://github.com/libre-devops/libredevops-dot-org/deployments/github-pages)
[![Live site](https://img.shields.io/website?url=https%3A%2F%2Flibredevops.org&label=libredevops.org)](https://libredevops.org)

## Quick start

Want to fix a typo or add a cheatsheet? Here is the whole contribution loop.

**Prerequisites:** Node.js 20+ (CI builds on 22) and npm. Optional: [`just`](https://github.com/casey/just) as a task-runner shortcut, and - only if you edit diagrams - [`uv`](https://docs.astral.sh/uv/) plus [Graphviz](https://graphviz.org).

```bash
# 1. Fork on GitHub, then clone your fork
git clone https://github.com/<your-username>/libredevops-dot-org.git
cd libredevops-dot-org

# 2. Install dependencies and start the dev server (http://localhost:3000)
npm install
npm run dev                 # or: just dev

# 3. Create a branch and make your change
git checkout -b docs/my-change
#    Most content is MDX under content/docs/** and hot-reloads as you save.

# 4. Verify before pushing - the build must pass (CI runs the same)
npm run build               # static export to out/ + Pagefind search index
npx tsc --noEmit            # type check
npm run lint                # ESLint

# 5. Commit, push to your fork, and open a pull request against main
```

That covers prose edits. For new pages, sidebar ordering, diagrams, or nav, see [Adding content](#adding-content). Deeper local-dev detail (preview the production build, regenerate diagrams) is under [Local development](#local-development).

**House style:** [AI.md](AI.md) has the rules for wording, facts and pull requests, for people as much as for assistants. `npm run prose` lists every break of the wording rules and `npm test` fails on the hard ones (an em or en dash, a curly quote, an attribution such as `Microsoft says`). Always run `npm run build` before opening a PR: search and the static export only fail at build time, not in `npm run dev`.

## Stack

| Layer | Technology |
|---|---|
| Framework | [Next.js 16](https://nextjs.org) (App Router, static export) |
| Docs | [Nextra 4.6](https://nextra.site) with `nextra-theme-docs` |
| Styling | Plain CSS with design tokens, no framework |
| Search | [Pagefind](https://pagefind.app) (static full-text, built at deploy time) |
| Hosting | GitHub Pages via GitHub Actions |
| Theme | Dark/light via `next-themes` |
| Icons | [Lucide React](https://lucide.dev), [Devicon](https://devicon.dev) |

## Project structure

```
app/                        # Next.js App Router pages
  about/                    # About page
  docs/
    layout.tsx              # Nextra docs layout (navbar, footer, theme)
    [[...mdxPath]]/         # Catch-all MDX route
  projects/                 # Projects page
  globals.css               # All styles (design tokens, components, Nextra overrides)
  layout.tsx                # Root layout (site header, ThemeProvider, Pagefind init)
  page.tsx                  # Homepage / hero

components/                 # Shared React components
  ai-export.tsx             # "Use this standard with your AI assistant" download panel
  azure-name-generator.tsx  # Name generator on the naming convention page (client component)
  azure-naming-data.ts      # Azure naming convention data
  azure-naming-table.tsx    # Filterable Azure naming convention table
  brand-icon.tsx            # Self-hosted tool logos and lucide glyphs used on cards
  catalog-card.tsx          # Card, badge pill and grouped grid shared by the index pages
  catalog-grid.tsx          # Searchable, category-chip catalog grid (client component)
  cheatsheet-grid.tsx       # Cheatsheet index: CatalogGrid over lib/catalog.ts
  code-block.tsx            # Syntax-highlighted code block with copy button
  docs-change-button.tsx    # "Request a change" button in docs footer
  docs-logo.tsx             # Nextra navbar logo (unused - logo removed from navbar)
  hero-logo.tsx             # Theme-aware hero logo (swaps light/dark SVG)
  isoc-estimator.tsx        # ISOC vs Sentinel cost estimator (client component; the
                            # arithmetic is in lib/isoc-estimate.ts)
  module-catalog.tsx        # Searchable Terraform module catalogue (client component)
  navbar-toggle.tsx         # Toggle to hide/show site header in docs reading mode
  more-menu.tsx             # Header "More" menu holding the social and contact links
  navbar.tsx                # Site header: Docs, Projects, About, GitHub, More, theme
  print-button.tsx          # Print/export-to-PDF button for cheatsheets
  security-tables.tsx       # Searchable Defender XDR / Sentinel table reference (client component)
  security-tables-data.ts   # Table data for the Defender XDR / Sentinel reference
  scroll-nav.tsx            # Floating scroll-to-top/section helper on long pages
  search-memory.tsx         # Remembers the docs search term so table pages can pre-filter
  site-sections.tsx         # Section tiles, Recently updated, document grid, docs hub
  social-links.tsx          # Icon map for the social links in lib/site.ts
  standards-band.tsx        # Homepage band; auto-discovers *-standards docs
  terminal.tsx              # Animated terminal component used on the homepage
  theme-toggle.tsx          # Dark/light toggle button

content/docs/               # MDX content rendered by Nextra
  cheatsheets/              # 26 cheatsheets: AI, Ansible, AWS, Azure, Azure DevOps,
                            # Bash, Bicep, CLI Utilities, Containers, Defender XDR,
                            # Developer Environment, .NET, Git, GitHub Actions, GitLab, Go,
                            # KQL, Libre DevOps (ldo), Linux, Nginx, PowerShell, Python,
                            # Security, Terraform, TypeScript, Windows
  documents/                # Reference docs: Azure naming convention, Defender XDR &
                            # Sentinel tables, ISOC cost estimator, plus the Libre
                            # DevOps standards (Terraform, Terraform policy, CI/CD,
                            # PowerShell, Bash, Python, Logging, Azure Logic Apps,
                            # Copilot agents)
  terraform-modules.mdx     # Terraform module catalogue

lib/
  catalog.ts                # Cheatsheets, documents, projects, badges and recent updates
                            # (single source for the index pages and homepage)
  generated/
    terraform-modules.json  # Module snapshot from the Registry and GitHub (committed;
                            # refreshed by scripts/fetch-terraform-modules.mjs)
    sentinel-prices.json    # Sentinel and ISOC list prices per region (committed;
                            # refreshed by hand with `npm run prices`)
    azure-name-rules.json   # Azure's scope, length and characters per resource type
                            # (committed; refreshed by hand with `npm run name-rules`)
  naming.ts                 # The naming convention's patterns, and filling and checking a name
  search-memory.ts          # sessionStorage memo of the last docs search
  security-tables.ts        # Filters, links and reference pages of the tables reference
  isoc-estimate.ts          # The cost estimator's arithmetic: reading Usage results and
                            # costing them under Sentinel and under ISOC (tested)
  isoc-text.ts              # How the estimator writes its numbers and its summary
  sentinel-pricing.ts       # Sentinel and ISOC list prices per region, for the estimator
  site.ts                   # Site config and social links definition

architecture/               # Diagram-as-code (Python, uv-managed)
  pyproject.toml            # uv project; depends on `diagrams` (Graphviz icons)
  *.py                      # one script per diagram; renders SVG to public/assets/diagrams/

scripts/                    # Run by `npm run build` before `next build`
  fetch-terraform-modules.mjs
                            # Refreshes lib/generated/terraform-modules.json; keeps the
                            # committed snapshot if the Registry or GitHub is unreachable
  fetch-module-inputs.mjs   # Refreshes public/data/module-inputs/ for the module call check
                            # (committed): fetches only modules released since the last
                            # run. On its own: `npm run module-inputs`
  build-ai-exports.mjs      # Writes public/md/ (every page as Markdown), public/ai/
                            # (Copilot instructions + AGENTS.md per standard) and
                            # public/llms.txt - generated, gitignored
  fetch-sentinel-prices.mjs # Not run by the build: `npm run prices` (or `just prices`)
                            # refreshes lib/generated/sentinel-prices.json from the Azure
                            # Retail Prices API, for a reviewed commit
  check-security-tables.mjs # Not run by the build: `npm run tables` (or `just tables`)
                            # compares the tables reference with the public table lists.
                            # The weekly "Reference data" workflow runs it and the prices check
  fetch-azure-name-rules.mjs # Not run by the build: `npm run name-rules` refreshes
                            # lib/generated/azure-name-rules.json; the tests compare the
                            # naming convention with it
  tests/                    # `npm test`: the naming patterns, the price list and the
                            # ISOC estimator's arithmetic

patches/                    # patch-package patches applied after npm install
  nextra-theme-docs+4.6.1.patch
                            # 1. Makes Layout children prop optional (Zod schema fix)
                            # 2. Shows search bar on mobile (removes x:max-md:hidden)

public/assets/              # Logos, favicon; icons/ holds self-hosted devicon SVGs (MIT)
  diagrams/                 # Generated architecture SVGs (committed; rebuilt in CI)

Justfile                    # Task runner (`just` to list recipes)
```

## Local development

With [`just`](https://github.com/casey/just) (recommended - auto-installs deps on first run):

```bash
just dev       # dev server at http://localhost:3000
just preview   # production build + serve out/ locally
just diagrams  # regenerate architecture SVGs (needs Graphviz - see below)
just           # list all recipes
```

Or with npm directly:

```bash
npm install
npm run dev            # dev server at http://localhost:3000
npm run build          # static export to out/ + Pagefind search index
npm run serve          # serve the built out/ locally
npm run lint           # ESLint
npx tsc --noEmit       # type check
```

> The Pagefind search index is built as part of `npm run build`. Running `npm run dev` alone will not have a working search index.

`npm run build` also refreshes the Terraform module list and regenerates the AI downloads; `npm run dev` regenerates the AI downloads only. Run `npm run modules` to refresh the module list on its own. Locally the snapshot is only rewritten when a module is added, removed, archived or released, so download counts don't leave a diff after every build. CI passes `GITHUB_TOKEN` to avoid GitHub's anonymous rate limit.

### Architecture diagrams

Diagrams are authored as code under `architecture/` (Python + the [`diagrams`](https://diagrams.mingrammer.com) library, managed with [`uv`](https://docs.astral.sh/uv/)) and rendered to SVG in `public/assets/diagrams/`. Rendering needs the **Graphviz** `dot` binary on `PATH` (`brew install graphviz` / `apt-get install graphviz`).

```bash
just diagrams   # uv sync + render every architecture/*.py to public/assets/diagrams/
```

The generated SVGs are committed (so docs render anywhere) and also regenerated in CI before the site build, so the deployed site always matches the source.

## Adding content

**New cheatsheet** - add an `.mdx` file under `content/docs/cheatsheets/`, update `content/docs/cheatsheets/_meta.ts` for sidebar ordering, and add an entry to the `CHEATSHEETS` array in `lib/catalog.ts` (title, description, tags, icon, category) so it appears on the index page. Logos live in `public/assets/icons/` (devicon, MIT) and are mapped in `components/brand-icon.tsx`.

**New doc page** - add an `.mdx` file under `content/docs/`. Update the relevant `_meta.ts` to control sidebar ordering and labels.

**New diagram** - add a script under `architecture/` (one `Diagram(...)` per file, writing SVG to `public/assets/diagrams/`), run `just diagrams`, and embed it in any `.mdx` with `![alt](/assets/diagrams/<name>.svg)`. CI regenerates all diagrams on build.

**New standard** - add an `.mdx` file named `<topic>-standards.mdx` under `content/docs/documents/` with a `title` frontmatter (e.g. `title: Ansible Standards`). The homepage Standards band (`components/standards-band.tsx`) discovers `*-standards.mdx` files at build time, derives the pill label from the title, and renders them in alphabetical order - no code change needed. Add a matching card to the `DOCUMENTS` array in `lib/catalog.ts` so it appears on the Documents index, and bump `RECENT_UPDATES` there if it is worth calling out on the homepage.

**New social link** - add an entry to the `socialLinks` array in `lib/site.ts` and map its icon key in `components/social-links.tsx`.

**New project** - add an entry to the `PROJECTS` array in `lib/catalog.ts`.

## Nextra patches

`patches/nextra-theme-docs+4.6.1.patch` is applied automatically by `patch-package` as a `postinstall` hook. It makes two changes to the compiled Nextra output:

1. `schemas.js` - marks the `children` prop as optional to allow the docs layout to render without a page body (fixes a Zod validation error).
2. `navbar/index.client.js` - changes the search wrapper class from `x:max-md:hidden` to `x:flex-1` so the search bar is visible on mobile as well as desktop.

If you upgrade Nextra, re-apply and regenerate the patch with `npx patch-package nextra-theme-docs`.

## Contributing

Issues and pull requests are welcome. See [Quick start](#quick-start) for the build-and-PR loop. For a documentation correction without cloning, use the [docs change request template](https://github.com/libre-devops/libredevops-dot-org/issues/new?template=docs_change_request.md&title=%5BDocs%5D%3A+).

## License

MIT
