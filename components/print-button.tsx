'use client'

import { Printer } from 'lucide-react'

export function PrintButton() {
    return (
        <span className="print-btn-wrapper">
            <button
                type="button"
                onClick={() => window.print()}
                className="docs-change-btn"
            >
                <Printer size={14} aria-hidden="true" />
                Export PDF
            </button>
        </span>
    )
}
