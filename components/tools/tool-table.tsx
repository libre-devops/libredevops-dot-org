'use client';

import type { ReactNode } from 'react';

export interface ToolColumn<R> {
    key: string;
    header: string;
    cell: (row: R) => ReactNode;
    /** Value to sort by. Leave it out and the column cannot be sorted. */
    sort?: (row: R) => string | number;
    /** CSS width in the table layout, such as "14rem". */
    width?: string;
}

export interface ToolTableProps<R> {
    /** Says what the table holds. Read out by screen readers, printed on paper. */
    caption: string;
    /** The first column names the row: it is the row header, and the card title on a phone. */
    columns: ToolColumn<R>[];
    rows: R[];
    /** Also the row's anchor, such as "table-DeviceEvents". */
    rowId: (row: R) => string;
    sort?: string;
    onSort?: (sort: string) => void;
}

/** "name" ascending, "-name" descending. */
export function sortRows<R>(rows: R[], columns: ToolColumn<R>[], sort?: string): R[] {
    const by = columns.find((c) => c.key === sort?.replace(/^-/, ''))?.sort;
    if (!by) return rows;
    const sign = sort?.startsWith('-') ? -1 : 1;
    return [...rows].sort((a, b) => {
        const [x, y] = [by(a), by(b)];
        return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en-GB'));
    });
}

/** A table with a header that stays in view, and one card per row where the space is narrow. */
export function ToolTable<R>({ caption, columns, rows, rowId, sort, onSort }: ToolTableProps<R>) {
    // The roles repeat what the elements already mean: a browser drops them once CSS turns rows into cards.
    return (
        <table className="tool-table" role="table">
            <caption className="tool-sr-only">{caption}</caption>
            <thead role="rowgroup">
                <tr role="row">
                    {columns.map((c) => {
                        const dir = sort === c.key ? 'ascending' : sort === `-${c.key}` ? 'descending' : undefined;
                        return (
                            <th key={c.key} scope="col" role="columnheader" style={{ width: c.width }} aria-sort={dir}>
                                {c.sort && onSort ? (
                                    <button type="button" onClick={() => onSort(dir === 'ascending' ? `-${c.key}` : c.key)}>
                                        {c.header}<span aria-hidden="true">{dir === 'ascending' ? ' ▲' : dir === 'descending' ? ' ▼' : ''}</span>
                                    </button>
                                ) : c.header}
                            </th>
                        );
                    })}
                </tr>
            </thead>
            <tbody role="rowgroup">
                {sortRows(rows, columns, sort).map((row) => (
                    <tr key={rowId(row)} id={rowId(row)} role="row">
                        {columns.map((c, i) => i === 0
                            ? <th key={c.key} scope="row" role="rowheader">{c.cell(row)}</th>
                            : <td key={c.key} role="cell" data-label={c.header}>{c.cell(row)}</td>)}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
