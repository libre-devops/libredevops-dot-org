/** Reads `git log --format=commit:%cI --name-only` into the date each file last changed. */
export function lastChanged(log: string): Map<string, string> {
    const dates = new Map<string, string>();
    let date = '';
    for (const line of log.split('\n')) {
        if (line.startsWith('commit:')) date = line.slice('commit:'.length);
        // Newest commit first, so the first date seen for a file is the one to keep.
        else if (line && !dates.has(line)) dates.set(line, date);
    }
    return dates;
}
