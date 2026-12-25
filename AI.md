# Instructions for AI coding assistants

This file is for Claude Code, GitHub Copilot, OpenAI Codex and any other assistant working in
this repository. `CLAUDE.md` imports it. Several assistants add pages here, and this is what
keeps the site reading as one person's work.

## What this is

The source of [libredevops.org](https://libredevops.org): Craig Thacker's cheatsheets,
engineering standards, reference tools and project list, published as Libre DevOps. Next.js
(App Router, static export) with Nextra for the docs, searched with Pagefind, served by GitHub
Pages. A push to `main` builds and deploys the live site.

The readers are engineers: platform, DevOps, cloud security and SOC people who arrive from a
search for a command, a naming rule, a table or a standard. They know the tools. They want the
answer, and they will act on what the page says.

## Working here

- `npm ci` once, then `npm run dev`. Before a pull request: `npm run build` (the only thing
  that proves the static export and the search index), `npx tsc --noEmit`, `npm test`,
  `npm run lint`. `just` wraps the same commands.
- `npm run weight`, after a build, prints what every page weighs and fails when one is over its
  limit. Every docs page is the same route, so a tool a page imports is downloaded by all of
  them: import tools from `components/tools/lazy.tsx`, which loads each on its own page only.
- `npm run prose` prints every break of the wording rules below. `npm test` fails on the hard
  ones.
- Every change is a branch and a pull request, squash-merged when the build is green. Branch
  names say what the change is (`docs/...`, `feat/...`, `fix/...`, `chore/...`), and the pull
  request title is a conventional commit: `docs(standards): ...`, `feat(naming): ...`.
- Other sessions work here at the same time. Look at the open pull requests and remote
  branches first, and leave a file alone while another open pull request changes it. If the
  checkout might be in use, work in a git worktree of your own.
- `npm run build` rewrites `lib/generated/terraform-modules.json`. Restore it
  (`git checkout -- lib/generated/terraform-modules.json`) unless the module list is what your
  change is about.

## Adding or changing a page

- A cheatsheet is an `.mdx` file in `content/docs/cheatsheets/`, a line in that folder's
  `_meta.ts` and an entry in `CHEATSHEETS` in `lib/catalog.ts`. A standard is
  `content/docs/documents/<topic>-standards.mdx`, a line in `_meta.ts` and an entry in
  `DOCUMENTS`. A project is an entry in `PROJECTS`. The README has the detail.
- Frontmatter needs a `title` and a `description`. The description is what a search result
  shows: one sentence, under 160 characters, saying what the page is.
- A `>` block gets its look from how it opens: `**Rule:**`, `**See also:**`, `**Versions:**`,
  `**Last reviewed:**`, `**Scope:**`, a warning sign or a tick (`lib/note-kind.ts`).
- Counts the site states about itself are computed from the content, never typed.
- A page that goes out of date (versions, prices, model names, preview features) says the date
  it was last checked.

## Adding a tool

A tool takes what the reader already has (an error, a list, a file, a setting) and gives back
something they paste into the job. It is these files:

1. An entry in `TOOLS` in `lib/tools.ts`, with its sources and the day they were checked. The
   index, the home page count and the page itself read it.
2. The logic in `lib/<slug>.ts`, with no imports from React, and its tests in
   `scripts/tests/<slug>.test.mjs`. Every rule it applies has a test and a source.
3. The component in `components/tools/<slug>.tsx`, exported from `components/tools/lazy.tsx`. Use
   the shared parts: `tool-fields.tsx` (inputs, code to copy, findings), `tool-controls.tsx`
   (search, filters, actions), `tool-table.tsx`, and `useToolState` for the settings.
4. The page, `content/docs/tools/<slug>.mdx`: a heading, `<ToolShell slug="...">` with the tool
   on the same line, then any notes below it.

- What the reader types or pastes never leaves the browser and never reaches the address by
  itself. Mark such a setting `entry: true`. A plan, an export or a log stays in component state.
- The page opens with a worked example or a full list, never with an empty box.
- Data a tool needs is fetched by a script in the build, which keeps the last good copy in the
  repository, or it is written in the code with its source. Check the licence before copying
  data or adding a library.
- Link to it from the standard or cheatsheet it belongs to with
  `<ToolLink slug="..." action="Plan the ranges" />`.

## Words

The whole site is written in one voice: Craig's. He is direct, plain and practical, says what
he thinks and says it is his view, and is dry about it. He writes to the reader as "you", one
engineer to another.

- UK English: colour, organisation, behaviour, centre, analyse, catalogue, licence as a noun
  and license as a verb, -ise. Dates as 25 December 2026. A vendor's own spelling of its
  product, feature, command or API stays as the vendor writes it (Message Center,
  `Authorization`, GitHub Actions artifacts).
- Never an em dash or an en dash, in any file: prose, code comments, commit messages. Use a
  comma, a colon, brackets or a plain hyphen. Straight quotes. Three full stops, not the
  single character.
- Never an attribution: no "Learn says", "According to Microsoft", "Microsoft says" or "the
  docs say". State the fact and link the source.
- Say one true thing per sentence, in the words an engineer would use to a colleague. Cut the
  sentence that only introduces the next one, the one that restates the heading and the one
  that sums up the section.
- No sales words: robust, seamless, comprehensive, powerful, production-grade, first-class,
  battle-tested, cutting-edge, leverage, streamline, empower, ecosystem.
- No contrast for rhythm ("X rather than Y", "not just X but Y") unless the reader is
  choosing between X and Y. No lists of three for the sound of it. No closing aphorism.
- No announcing: not "This section covers", "In this guide", "Key takeaways", "Let's dive in".
- Reference pages are quiet. A cheatsheet entry is a plain heading that names the task, the
  command, and a line on what goes wrong if there is something to say. A standard gives the
  rule, the reason in a sentence and an example that runs. An opinion is welcome where it is
  Craig's and it helps: "you could do this in-line but it's a bad idea".
- Shorter wins. A page nobody finishes helps nobody.
- Never invent anything about Craig: no experience, employer, opinion, date or number he has
  not given. Ask.

`scripts/check-prose.mjs` holds the lists the check uses. A vendor term it flags goes in
`VENDOR_TERMS` there, in the same pull request.

## Words on screen

Buttons, labels, filters, empty states and messages are written as an engineering team writes
them. A label is a short noun in sentence case (Name, Region, Minimum severity). A button is
a verb (Copy, Filter, Reset). Use the vendor's own terms. A message says what happened and
then what to do. No conversational filler, and no explaining the obvious.

## Facts

- Every fact is checked against the vendor's documentation, the project's release page or the
  registry on the day it is written. Your training data is older than the product: it is not a
  source. Link what you checked.
- A code sample must run as written: the flag exists, the API version is current, and it does
  what the line above it says. Say what was tested and what was only read in documentation.
- Version numbers, prices and limits go out of date. Type one only where the page needs it,
  and prefer a value the build reads from a registry.
- Nothing from a real tenant, subscription or employer goes in a page, a test or a picture.
  Example names are generic (`contoso`, `rg-ldo-uks-dev-001`).

## Commits and pull requests

- Do not commit, push or merge until the person asks. Use their own git identity and signing
  key, and a plain message.
- No AI attribution in a commit, a pull request or a page: no `Co-Authored-By`, no "Generated
  with" line, no session link.
- The pull request says what changed and how it was checked. Screenshots for anything visible.
- Do not merge with a red build. Do not force-push `main`.

## Pitfalls already met

- Search and the static export fail only in `npm run build`, never in `npm run dev`.
- `patches/nextra-theme-docs+*.patch` is applied on install. After a Nextra upgrade,
  regenerate it with `npx patch-package nextra-theme-docs`.
- Search has a ranking of its own (`RANKING` in `lib/site-search.ts`). Change it only with a list
  of queries tried before and after.
- `public/md/`, `public/ai/` and `public/llms.txt` are generated by the build and ignored.
- The sidebar order comes from `_meta.ts`, the cards from `lib/catalog.ts`. A page missing
  from either is built but hard to find.
