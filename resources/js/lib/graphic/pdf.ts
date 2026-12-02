// A PDF of pictures, a page each: what a graphic's pages are exported as.
// JPEGs go in as they are (a PDF reads them itself), so this needs no
// library: a catalogue, the pages, and each page's picture drawn over it.

export interface PdfPage {
    jpeg: Uint8Array;
    /** The picture's own size, in pixels. */
    width: number;
    height: number;
    /** The page's size, in points (72 to an inch). */
    points: { width: number; height: number };
}

const encoder = new TextEncoder();

export const pdfOfJpegs = (pages: PdfPage[]): Uint8Array => {
    const parts: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const write = (part: string | Uint8Array) => {
        const bytes = typeof part === 'string' ? encoder.encode(part) : part;
        parts.push(bytes);
        length += bytes.length;
    };
    /** An object, numbered from 1, where it begins kept for the table at the end. */
    const object = (n: number, body: () => void) => {
        offsets[n] = length;
        write(`${n} 0 obj\n`);
        body();
        write('\nendobj\n');
    };

    // A binary comment after the header, so nothing takes it for text
    write('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    // 1: the catalogue, 2: the pages, then three a page: page, drawing, picture
    const pageNumbers = pages.map((_, n) => 3 + n * 3);
    object(1, () => write('<< /Type /Catalog /Pages 2 0 R >>'));
    object(2, () =>
        write(
            `<< /Type /Pages /Kids [${pageNumbers.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`,
        ),
    );

    pages.forEach((page, at) => {
        const n = pageNumbers[at];
        const { width, height } = page.points;
        const drawing = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
        object(n, () =>
            write(
                `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
            ),
        );
        object(n + 1, () =>
            write(
                `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
            ),
        );
        object(n + 2, () => {
            write(
                `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
            );
            write(page.jpeg);
            write('\nendstream');
        });
    });

    const table = length;
    const count = 3 + pages.length * 3;
    write(`xref\n0 ${count}\n0000000000 65535 f \n`);

    for (let n = 1; n < count; n++) {
        write(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    }

    write(
        `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`,
    );

    const made = new Uint8Array(length);
    let at = 0;

    for (const part of parts) {
        made.set(part, at);
        at += part.length;
    }

    return made;
};
