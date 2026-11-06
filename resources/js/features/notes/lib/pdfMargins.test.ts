import { describe, expect, it } from 'vitest';
import { NO_MARGINS, marginContent, marginQuery } from './pdfMargins';

describe('a note’s own header and footer', () => {
    it('turns its words into what a page margin draws', () => {
        expect(marginContent('Page {page} of {pages}', 'T', 'D')).toBe(
            '"Page " counter(page) " of " counter(pages)',
        );
        expect(marginContent('{title} · {date}', 'Lab "A"', '7 Nov')).toBe(
            '"Lab \\"A\\"" " · " "7 Nov"',
        );
        expect(marginContent('{page}', '', '')).toBe('counter(page)');
        expect(marginContent('', 'T', 'D')).toBe('""');
    });

    it('keeps a backslash and a line break from breaking out of its words', () => {
        expect(marginContent('a\\b\nc', '', '')).toBe('"a\\\\b c"');
        expect(marginContent('x'.repeat(300), '', '')).toBe(
            `"${'x'.repeat(200)}"`,
        );
    });

    it('asks only for what isn’t as usual', () => {
        expect(marginQuery(NO_MARGINS)).toEqual({});
        expect(
            marginQuery({ header: ' Draft ', footer: '', numbers: false }),
        ).toEqual({ header: 'Draft', numbers: '0' });
    });
});
