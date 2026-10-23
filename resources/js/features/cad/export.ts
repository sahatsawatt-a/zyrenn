// A CAD board out to a laser: what is on it, each as what the laser does --
// cut, score or engrave -- in millimetres from the sheet's top left, as SVG
// (the colours laser software reads, cuts a hairline) or DXF (a layer each).
// Cuts are grown by half the kerf, so a part comes out at the size drawn;
// words are engraved as their outlines, so the cutter needs no font.
import type { Item } from '@/features/boards/model/items';
import { textOutlines } from '@/features/designs/engine/text';
import { grown } from './combine';
import type { CadSettings, LaserOp } from './context';
import { LASER, UNITS_PER_MM, laserOf } from './context';
import type { Contour, Point } from './outline';
import { outlinesOf, placer } from './outline';

/** Everything to cut, score and engrave, in millimetres. */
export type Job = Record<LaserOp, { closed: Contour[]; open: Contour[] }>;

/** The sheet: the board's one locked frame, its top left the job's 0, 0. */
export const sheetOf = (items: Item[]): Item | undefined =>
    items.find((item) => item.kind === 'frame' && item.locked);

/** Words as outlines, set in their box as the board writes them. */
async function wordsOf(item: Item): Promise<Contour[]> {
    const lines = (item.text ?? '').split('\n').filter((line) => line.trim());
    const height = item.fontSize * 0.7;
    const place = placer(item);
    const all: Contour[] = [];

    for (const [i, line] of lines.entries()) {
        const middle =
            item.height / 2 +
            (i - (lines.length - 1) / 2) * item.fontSize * 1.2;

        for (const outline of await textOutlines(line, height)) {
            // Outlines come centred, y up; the board is y down
            all.push(
                outline.map(([x, y]) =>
                    place([item.width / 2 + x, middle - y]),
                ),
            );
        }
    }

    return all;
}

/** The job a CAD board makes, in millimetres from its sheet's top left. */
export async function jobOf(
    items: Item[],
    settings: CadSettings,
): Promise<Job> {
    const sheet = sheetOf(items);
    const [ox, oy] = sheet ? [sheet.x, sheet.y] : [0, 0];
    const toMm = ([x, y]: Point): Point => [
        (x - ox) / UNITS_PER_MM,
        (y - oy) / UNITS_PER_MM,
    ];
    const job: Job = {
        cut: { closed: [], open: [] },
        score: { closed: [], open: [] },
        engrave: { closed: [], open: [] },
    };

    for (const item of items) {
        if (item === sheet || item.hidden) {
            continue;
        }

        const op = laserOf(item);
        const outlines =
            item.kind === 'text'
                ? { closed: await wordsOf(item), open: [] }
                : outlinesOf(item);

        job[op].closed.push(
            ...outlines.closed.map((contour) => contour.map(toMm)),
        );
        job[op].open.push(...outlines.open.map((contour) => contour.map(toMm)));
    }

    // The beam takes half its width from each side of a cut
    job.cut.closed = await grown(job.cut.closed, settings.kerf / 2);

    return job;
}

const n = (value: number) => String(Math.round(value * 1000) / 1000);

/** The job as an SVG the size of the sheet, in millimetres. */
export function toSvg(job: Job, settings: CadSettings, title: string): string {
    const paths = (Object.keys(job) as LaserOp[]).flatMap((op) => {
        const { closed, open } = job[op];
        const look = LASER[op];
        const fill = op === 'engrave' ? look.fill : 'none';
        const stroke = op === 'engrave' ? 'none' : look.stroke;
        const d = [
            ...closed.map(
                (contour) =>
                    `M${contour.map(([x, y]) => `${n(x)},${n(y)}`).join(' L')} Z`,
            ),
            ...open.map(
                (contour) =>
                    `M${contour.map(([x, y]) => `${n(x)},${n(y)}`).join(' L')}`,
            ),
        ].join(' ');

        return d
            ? [
                  `<g id="${op}" inkscape:label="${look.label}"><path d="${d}" fill="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="0.01"/></g>`,
              ]
            : [];
    });
    const name = title.replace(/[<>&"]/g, '');

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${n(settings.width)}mm" height="${n(settings.height)}mm" viewBox="0 0 ${n(settings.width)} ${n(settings.height)}">
<title>${name}</title>
<desc>${n(settings.thickness)} mm ${settings.material.replace(/[<>&"]/g, '')}; kerf ${n(settings.kerf)} mm allowed for. Red is cut, blue is scored, black is engraved.</desc>
${paths.join('\n')}
</svg>
`;
}

/**
 * The job as a DXF (R12, which every cutter's software reads): a polyline for
 * each outline, on a layer named for what is done to it, in millimetres with
 * y up from the sheet's bottom.
 */
export function toDxf(job: Job, settings: CadSettings): string {
    const out: string[] = [
        '0',
        'SECTION',
        '2',
        'HEADER',
        '9',
        '$ACADVER',
        '1',
        'AC1009',
        '9',
        '$INSUNITS',
        '70',
        '4',
        '0',
        'ENDSEC',
        '0',
        'SECTION',
        '2',
        'TABLES',
        '0',
        'TABLE',
        '2',
        'LAYER',
        '70',
        '3',
    ];
    const colours: Record<LaserOp, string> = {
        cut: '1',
        score: '5',
        engrave: '7',
    };

    for (const op of Object.keys(job) as LaserOp[]) {
        out.push(
            '0',
            'LAYER',
            '2',
            op.toUpperCase(),
            '70',
            '0',
            '62',
            colours[op],
            '6',
            'CONTINUOUS',
        );
    }

    out.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');

    for (const op of Object.keys(job) as LaserOp[]) {
        const layer = op.toUpperCase();
        const lines = [
            ...job[op].closed.map((contour) => ({ contour, closed: true })),
            ...job[op].open.map((contour) => ({ contour, closed: false })),
        ];

        for (const { contour, closed } of lines) {
            out.push(
                '0',
                'POLYLINE',
                '8',
                layer,
                '66',
                '1',
                '70',
                closed ? '1' : '0',
                '10',
                '0',
                '20',
                '0',
                '30',
                '0',
            );

            for (const [x, y] of contour) {
                out.push(
                    '0',
                    'VERTEX',
                    '8',
                    layer,
                    '10',
                    n(x),
                    '20',
                    n(settings.height - y),
                    '30',
                    '0',
                );
            }

            out.push('0', 'SEQEND', '8', layer);
        }
    }

    out.push('0', 'ENDSEC', '0', 'EOF');

    return `${out.join('\n')}\n`;
}

/** The board's drawing as a file for the cutter, named after it. */
export async function exportCad(
    items: Item[],
    settings: CadSettings,
    title: string,
    format: 'svg' | 'dxf',
): Promise<File> {
    const job = await jobOf(items, settings);
    const name = `${title.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'drawing'}.${format}`;

    return format === 'svg'
        ? new File([toSvg(job, settings, title)], name, {
              type: 'image/svg+xml',
          })
        : new File([toDxf(job, settings)], name, { type: 'image/vnd.dxf' });
}
