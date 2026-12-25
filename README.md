# libredevops.org

The source of [libredevops.org](https://libredevops.org): cheatsheets and engineering standards, and the Terraform modules and tools that go with them. Mostly Azure, Defender XDR and Sentinel.

[![Build and Deploy](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/nextjs.yml/badge.svg?branch=main)](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/nextjs.yml)
[![CodeQL](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/libre-devops/libredevops-dot-org/actions/workflows/codeql.yml)
[![Last deployment](https://img.shields.io/github/deployments/libre-devops/libredevops-dot-org/github-pages?label=last%20deployment&logo=github)](https://github.com/libre-devops/libredevops-dot-org/deployments/github-pages)
[![Live site](https://img.shields.io/website?url=https%3A%2F%2Flibredevops.org&label=libredevops.org)](https://libredevops.org)

## Quick start

**Prerequisites:** Node.js 22.13 or later (CI builds on 22) and npm. Optional: [`just`](https://github.com/casey/just), which wraps the same commands, and, only if you edit diagrams, [`uv`](https://docs.astral.sh/uv/) plus [Graphviz](https://graphviz.org).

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

# 4. Check it. CI runs the same five commands
npx tsc --noEmit            # type check
npm run lint                # ESLint
npm test                    # unit tests, and the hard wording rules
npm run build               # static export to out/ and the Pagefind search index
npm run weight              # fails when a page is over its size limit

# 5. Commit, push to your fork, and open a pull request against main
```

That covers prose edits. For a new page, a diagram or a project, see [Adding content](#adding-content).

**House style:** [AI.md](AI.md) has the rules for wording, facts and pull requests, for people as much as for assistants. `npm run prose` lists every break of the wording rules and `npm test` fails on the hard ones (an em or en dash, a curly quote, an attribution such as `Microsoft says`). Search and the static export only fail in `npm run build`, never in `npm run dev`.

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

| Path | What is in it |
|---|---|
| `content/docs/` | The pages, as MDX. Each folder's `_meta.ts` sets the sidebar's order and labels |
| `lib/catalog.ts` | The cards, the projects and the recent updates. The home page, the indexes and `/feed.xml` read it |
| `lib/site.ts` | The site's description and the social links |
| `app/` | The Next.js routes and `globals.css` |
| `components/` | React components, with the tools and the parts they share in `components/tools/` |
| `lib/` | The logic the components use, with no React in most of it, so that it can be tested |
| `lib/generated/` | Data a script fetched, committed so that the site still builds when the source is down |
| `scripts/` | What the build runs before Next.js, the checks of prices and tables, and `scripts/tests/` for `npm test` |
| `architecture/` | Diagrams as Python code |
| `patches/` | Changes to Nextra, applied after an install |
| `public/` | Files served as they are. `md/`, `ai/`, `standards/`, `kusto/` and `llms.txt` are written by the build and ignored by Git |

## Local development

`npm run dev` has no working search: the Pagefind index is part of `npm run build`. To try a finished build, run `npm run build && npm run serve`, or `just preview`.

`npm run build` also refreshes the Terraform module list, from the Terraform Registry and GitHub, and writes the AI downloads. If either source fails it keeps the committed list. `npm run modules` refreshes the list on its own. CI passes `GITHUB_TOKEN`, because GitHub allows 60 anonymous requests an hour.

`npm run prices` refreshes the Sentinel prices from the Azure Retail Prices API. `npm run name-rules` refreshes Azure's naming rules, and `npm run tables` compares the tables reference with the public lists. `npm run roles` refreshes the role finder's data, and `azure-roles.yml` does the same once a week and opens a pull request. `npm run graph-permissions` refreshes the data of the Graph permission finder. `npm run schema` reads the Defender and Sentinel table columns again for the query check, which takes about six minutes, and `npm run kql` runs that check over every query in the docs. `npm run private-endpoints` refreshes the private endpoint lookup's data and prints where the private-endpoint module differs from Azure's list. `npm run azurerm-upgrade` refreshes what azurerm 5.0 changed, for the upgrade check, and needs Terraform. The build runs none of them: commit the result and have it reviewed.

### Architecture diagrams

Diagrams are authored as code under `architecture/` (Python + the [`diagrams`](https://diagrams.mingrammer.com) library, managed with [`uv`](https://docs.astral.sh/uv/)) and rendered to SVG in `public/assets/diagrams/`. Rendering needs the **Graphviz** `dot` binary on `PATH` (`brew install graphviz` / `apt-get install graphviz`).

```bash
just diagrams
```

The SVGs are committed, and CI draws them again before it builds the site.

## Adding content

**New cheatsheet** - add an `.mdx` file under `content/docs/cheatsheets/`, update `content/docs/cheatsheets/_meta.ts` for sidebar ordering, and add an entry to the `CHEATSHEETS` array in `lib/catalog.ts` so it appears on the index page. The description on a card is one sentence of about 90 characters; put the other words people might filter by in `keywords`. Logos live in `public/assets/icons/` (devicon, MIT) and are mapped in `components/brand-icon.tsx`.

**New doc page** - add an `.mdx` file under `content/docs/`. Update the relevant `_meta.ts` to control sidebar ordering and labels.

**New diagram** - add a script under `architecture/` (one `Diagram(...)` per file, writing SVG to `public/assets/diagrams/`), run `just diagrams`, and embed it in any `.mdx` with `![alt](/assets/diagrams/<name>.svg)`. CI regenerates all diagrams on build.

**New standard** - add an `.mdx` file named `<topic>-standards.mdx` under `content/docs/documents/` with a `title` frontmatter (e.g. `title: Ansible Standards`). The homepage Standards band (`components/standards-band.tsx`) discovers `*-standards.mdx` files at build time, derives the pill label from the title, and sorts them by name. Add a card to the `DOCUMENTS` array in `lib/catalog.ts` so it appears on the index.

**New social link** - add an entry to the `socialLinks` array in `lib/site.ts` and map its icon key in `components/social-links.tsx`.

**New project** - add an entry to the `PROJECTS` array in `lib/catalog.ts`.

**Something readers should hear about** - add a dated entry to the top of `RECENT_UPDATES` in `lib/catalog.ts`. The home page shows the first four and the feed has them all.

**New tool** - see "Adding a tool" in [AI.md](AI.md).

## Nextra patches

`patches/nextra-theme-docs+4.6.1.patch` is applied automatically by `patch-package` as a `postinstall` hook. It changes the compiled Nextra output:

1. `schemas.js` - marks the `children` prop as optional to allow the docs layout to render without a page body (fixes a Zod validation error).
2. `components/copy-page.js` - names the arrow beside "Copy page", which had no name for a screen reader.
3. `components/sidebar.js` - names the sidebar, says whether a group is open (`aria-expanded`) and marks the current page (`aria-current`).

If you upgrade Nextra, re-apply and regenerate the patch with `npx patch-package nextra-theme-docs`.

## Contributing

Issues and pull requests are welcome. See [Quick start](#quick-start) for the build-and-PR loop. For a documentation correction without cloning, use the [docs change request template](https://github.com/libre-devops/libredevops-dot-org/issues/new?template=docs_change_request.md&title=%5BDocs%5D%3A+).

## Licence

MIT. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) has the licences of the code and data that come from others.
