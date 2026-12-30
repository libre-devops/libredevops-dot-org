# libredevops.org task runner. Run `just` to list recipes.

# Show available recipes
default:
    @just --list

# One-time full setup: Node deps (clean install) + Python toolchain for diagrams
setup:
    npm ci
    cd architecture && uv sync

# Start the local dev server at http://localhost:3000 (installs deps if needed)
dev: _node-deps
    npm run dev

# Production build + Pagefind search index into out/ (installs deps if needed)
build: _node-deps
    npm run build

# Serve the production build from out/ (run `just build` first)
serve:
    npm run serve

# Build then serve - preview the deployed site locally
preview: build
    npm run serve

# Regenerate all architecture diagrams as SVG into public/assets/diagrams/
# Skips diagram_post.py - that is the shared post-processing module, not a diagram.
diagrams:
    cd architecture && uv sync --quiet && for f in *.py; do [ "$f" = "diagram_post.py" ] && continue; echo "rendering $f"; uv run python "$f"; done

# Write the wallpaper maker's art again, from wallpapers/ into public/assets/wallpapers/. Needs the JetBrains Mono font.
wallpapers:
    cd wallpapers && uv sync --quiet && uv run export.py

# Refresh the Sentinel and ISOC list prices the ISOC cost estimator uses, from the Azure Retail
# Prices API. Not part of the build: review the diff, and the Defender XDR cheatsheet's prices.
prices:
    npm run prices

# Compare the Defender XDR and Sentinel tables reference with the public table lists. Changes nothing.
tables:
    npm run tables

# Read the Defender and Sentinel table schemas again for the query check tool. Takes about six minutes.
# Not part of the build: review the diff, then set the tool's `checked` date in lib/tools.ts.
schema folder="":
    npm run schema -- {{folder}}
    npm run kql -- --write-example

# Check the names in every kql block of the docs
kql:
    npm run kql

# Type check
typecheck:
    npx tsc --noEmit

# Lint
lint:
    npm run lint

# Weigh every page of the build in out/ and fail when one is over its limit (run `just build` first)
weight:
    npm run weight

# Install node deps only when node_modules is missing
_node-deps:
    [ -d node_modules ] || npm install
