// Runs the query check away from the page, so a long query never freezes it. The page starts this
// worker the first time the reader presses the button, and only then are the parser and the tables loaded.
import schema from './generated/hunting-schema.json';
import { createChecker, kusto, KUSTO_FILES, KUSTO_VERSION, type Result, type Target } from './query-check';

export interface Ask { id: number; origin: string; query: string; target: Target }
export type Answer = { id: number; result: Result } | { id: number; error: 'load' | 'check' };

declare function importScripts(...urls: string[]): void;
const scope = self as unknown as { onmessage: (e: MessageEvent<Ask>) => void; postMessage: (a: Answer) => void };

let check: ReturnType<typeof createChecker> | undefined;

scope.onmessage = ({ data: { id, origin, query, target } }) => {
    try {
        if (!check) {
            importScripts(...KUSTO_FILES.map((file) => `${origin}/kusto/${KUSTO_VERSION}/${file}`));
            check = createChecker(kusto(self), schema);
        }
    } catch {
        scope.postMessage({ id, error: 'load' });
        return;
    }
    try {
        scope.postMessage({ id, result: check(query, target) });
    } catch {
        scope.postMessage({ id, error: 'check' });
    }
};
