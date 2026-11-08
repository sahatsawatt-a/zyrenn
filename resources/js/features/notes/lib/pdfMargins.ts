/**
 * A note's own header and footer on its PDF, and whether its pages are
 * numbered: kept on the note for everyone (NotePdfMarginsController), sent with each print, and
 * drawn by the print page in the paper's margins (print.css's @page boxes,
 * which read the CSS values made here).
 */
export type PdfMargins = { header: string; footer: string; numbers: boolean };

export const NO_MARGINS: PdfMargins = { header: '', footer: '', numbers: true };

/** The most characters a header or a footer takes (NotePdfController). */
export const MARGIN_LONGEST = 200;

/** The words that stand for something, each as it is written. */
export const PLACES = ['{page}', '{pages}', '{title}', '{date}'] as const;

const quoted = (text: string) =>
    `"${text.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ')}"`;

/**
 * Words for a margin as a CSS `content` value: "{page} of {pages}" as
 * counter(page) " of " counter(pages), {title} and {date} as their words.
 * Empty for no words at all.
 */
export function marginContent(
    text: string,
    title: string,
    date: string,
): string {
    const parts = text
        .slice(0, MARGIN_LONGEST)
        .split(/(\{page\}|\{pages\}|\{title\}|\{date\})/)
        .filter((part) => part !== '');

    if (parts.length === 0) {
        return '""';
    }

    return parts
        .map((part) => {
            switch (part) {
                case '{page}':
                    return 'counter(page)';
                case '{pages}':
                    return 'counter(pages)';
                case '{title}':
                    return quoted(title);
                case '{date}':
                    return quoted(date);
                default:
                    return quoted(part);
            }
        })
        .join(' ');
}

/** What a print of the note asks for, as the PDF's query: only what isn't as usual. */
export function marginQuery(margins: PdfMargins): Record<string, string> {
    return {
        ...(margins.header.trim() ? { header: margins.header.trim() } : {}),
        ...(margins.footer.trim() ? { footer: margins.footer.trim() } : {}),
        ...(margins.numbers ? {} : { numbers: '0' }),
    };
}

/**
 * On the print page: the margins asked for in its address, as the CSS
 * values print.css reads. Nothing asked, nothing set, so Ctrl+P prints as
 * it always did.
 */
export function applyMargins(
    root: HTMLElement,
    search: string,
    title: string,
    date: string,
): void {
    const asked = new URLSearchParams(search);

    for (const [name, property] of [
        ['header', '--print-header'],
        ['footer', '--print-footer'],
    ] as const) {
        const text = asked.get(name)?.trim();

        if (text) {
            root.style.setProperty(property, marginContent(text, title, date));
        }
    }

    if (asked.get('numbers') === '0') {
        root.style.setProperty('--print-numbers', '""');
    }
}
