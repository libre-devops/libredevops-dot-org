'use client';

/** Opens the header's search from the page itself. */
export function OpenSearch() {
    return (
        <button
            type="button"
            className="btn-primary"
            onClick={() => document.querySelector<HTMLButtonElement>('.site-search-button')?.click()}
        >
            Search
        </button>
    );
}
