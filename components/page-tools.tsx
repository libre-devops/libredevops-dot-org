import { DocsChangeButton } from '@/components/docs-change-button';
import { PrintButton } from '@/components/print-button';

/** What a reader does with a docs page: under the contents list where there is one, or below the text. */
export function PageTools() {
    return (
        <div className="page-tools">
            <PrintButton />
            <DocsChangeButton />
        </div>
    );
}
