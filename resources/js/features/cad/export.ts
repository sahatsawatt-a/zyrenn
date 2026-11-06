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

/** Holding tabs: how many gaps in each part's outline, and how wide each. */
export type Tabs = { count: number; width: number };

/**
 * Holding tabs: each part's outline cut short in `count` places spread evenly
 * round it, each gap `width` mm, so the part stays held in the sheet instead
 * of dropping through the bed. A part's outline is one at an even depth (not
 * inside anything, or inside a hole of something); a hole, at an odd depth,
 * is cut whole -- its scrap is meant to fall out. Holes stay closed and first,
 * in the order given; tabbed outlines come back as open runs after them.
 */
export function withTabs(
    contours: Contour[],
    { count, width }: Tabs,
): { closed: Contour[]; open: Contour[] } {
    if (count < 1 || width <= 0) {
        return { closed: contours, open: [] };
    }

    const closed: Contour[] = [];
    const open: Contour[] = [];

    for (const contour of contours) {
        const depth = contours.filter(
            (other) => other !== contour && holds(other, contour[0]),
        ).length;
        const around = lengthOf(contour, true);

        // A hole, or a part too small to leave a cut between its tabs
        if (depth % 2 === 1 || around <= count * width * 2) {
            closed.push(contour);
            continue;
        }

        // Where each gap starts and ends, along the way round
        const gaps = Array.from({ length: count }, (_, i) => {
            const middle = ((i + 0.5) * around) / count;

            return [middle - width / 2, middle + width / 2];
        });
        const ring = [...contour, contour[0]];
        const at = (distance: number): Point => {
            let gone = 0;

            for (let i = 0; i < ring.length - 1; i++) {
                const [a, b] = [ring[i], ring[i + 1]];
                const step = Math.hypot(b[0] - a[0], b[1] - a[1]);

                if (gone + step >= distance) {
                    const k = step ? (distance - gone) / step : 0;

                    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
                }

                gone += step;
            }

            return ring[ring.length - 1];
        };
        // The corners between two distances, in order
        const between = (from: number, to: number): Point[] => {
            const points: Point[] = [at(from)];
            let gone = 0;

            for (let i = 0; i < ring.length - 1; i++) {
                const [a, b] = [ring[i], ring[i + 1]];

                gone += Math.hypot(b[0] - a[0], b[1] - a[1]);

                if (gone > from && gone < to) {
                    points.push(b);
                }
            }

            points.push(at(to));

            return points;
        };

        // The cuts between one gap's end and the next one's start, the last
        // going round past the start back to the first gap
        for (let i = 0; i < count; i++) {
            const from = gaps[i][1];
            const to = i + 1 < count ? gaps[i + 1][0] : gaps[0][0] + around;

            open.push(
                to <= around
                    ? between(from, to)
                    : [
                          ...between(from, around),
                          ...between(0, to - around).slice(1),
                      ],
            );
        }
    }

    return { closed, open };
}

/** The job a CAD board makes, in millimetres from its sheet's top left. */
export async function jobOf(
    items: Item[],
    settings: CadSettings,
    tabs: Tabs = { count: 0, width: 0 },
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
    job.cut.closed = insideFirst(
        await grown(job.cut.closed, settings.kerf / 2),
    );

    // Parts held in the sheet by tabs, if asked: their outlines cut in runs
    const tabbed = withTabs(job.cut.closed, tabs);

    job.cut.closed = tabbed.closed;
    job.cut.open.push(...tabbed.open);

    return job;
}

// The order a laser follows the file in: what marks the sheet first, then what
// cuts it, so nothing moves while it is still to be marked
const ORDER: LaserOp[] = ['engrave', 'score', 'cut'];

/**
 * How the laser runs each kind of line, as this person's machine needs it:
 * speed (mm/s), passes and power (%). Left out, a line goes at the job's own
 * speed and passes. Laser software keeps these in its own layers, so a file
 * says them as a note (the SVG's description, the DXF's first lines) for
 * whoever sets those layers up.
 */
export type LineSettings = Partial<
    Record<
        LaserOp,
        { speed?: number | null; passes?: number | null; power?: number | null }
    >
>;

/** Each kind of line that has settings of its own, as words. */
export function lineNotes(lines: LineSettings = {}): string[] {
    return (['cut', 'score', 'engrave'] as LaserOp[]).flatMap((op) => {
        const line = lines[op] ?? {};
        const said = [
            line.speed ? `${n(line.speed)} mm/s` : '',
            line.passes
                ? `${line.passes} pass${line.passes === 1 ? '' : 'es'}`
                : '',
            line.power ? `${n(line.power)}% power` : '',
        ].filter(Boolean);

        return said.length ? [`${LASER[op].label}: ${said.join(', ')}`] : [];
    });
}

/** Whether a point is inside a closed line, by how many edges a ray crosses. */
const holds = (contour: Contour, [x, y]: Point): boolean => {
    let inside = false;

    contour.forEach(([ax, ay], at) => {
        const [bx, by] = contour[(at + 1) % contour.length];

        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
            inside = !inside;
        }
    });

    return inside;
};

/**
 * Cuts from the inside out. A part freed from the sheet can drop or shift, so a
 * hole has to be cut before the outline around it, however deep they nest.
 */
export function insideFirst(contours: Contour[]): Contour[] {
    const depthOf = (contour: Contour) =>
        contours.filter(
            (other) => other !== contour && holds(other, contour[0]),
        ).length;

    return contours
        .map((contour, at) => ({ contour, at, depth: depthOf(contour) }))
        .sort((a, b) => b.depth - a.depth || a.at - b.at)
        .map(({ contour }) => contour);
}

const lengthOf = (contour: Contour, closed: boolean): number => {
    let length = 0;

    contour.forEach((point, at) => {
        const next = contour[at + 1] ?? (closed ? contour[0] : null);

        if (next) {
            length += Math.hypot(next[0] - point[0], next[1] - point[1]);
        }
    });

    return length;
};

/**
 * How far the laser travels on a job, in mm, and the seconds that takes at the
 * speed given for each pass, moves between shapes left out. Engraving's time
 * depends on the machine's raster, so only its outlines' length is counted.
 */
export function jobMeasures(
    job: Job,
    {
        speed,
        passes,
        lines = {},
    }: { speed: number; passes: number; lines?: LineSettings },
) {
    const along = (op: LaserOp) =>
        job[op].closed.reduce((sum, one) => sum + lengthOf(one, true), 0) +
        job[op].open.reduce((sum, one) => sum + lengthOf(one, false), 0);
    const cut = along('cut');
    const score = along('score');

    return {
        cut,
        score,
        engrave: along('engrave'),
        // Each kind of line at its own speed and passes, when it has them
        seconds:
            speed > 0
                ? (['cut', 'score'] as const).reduce((sum, op) => {
                      const line = lines[op] ?? {};
                      const at = line.speed || speed;
                      const times = Math.max(1, line.passes || passes);

                      return sum + ((op === 'cut' ? cut : score) * times) / at;
                  }, 0)
                : 0,
    };
}

const n = (value: number) => String(Math.round(value * 1000) / 1000);

/** The job as an SVG the size of the sheet, in millimetres. */
export function toSvg(
    job: Job,
    settings: CadSettings,
    title: string,
    lines: LineSettings = {},
): string {
    const paths = ORDER.flatMap((op) => {
        const { closed, open } = job[op];
        const look = LASER[op];
        const fill = op === 'engrave' ? look.fill : 'none';
        const stroke = op === 'engrave' ? 'none' : look.stroke;
        // A line that doesn't close frees nothing: before what does
        const d = [
            ...open.map(
                (contour) =>
                    `M${contour.map(([x, y]) => `${n(x)},${n(y)}`).join(' L')}`,
            ),
            ...closed.map(
                (contour) =>
                    `M${contour.map(([x, y]) => `${n(x)},${n(y)}`).join(' L')} Z`,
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
<desc>${n(settings.thickness)} mm ${settings.material.replace(/[<>&"]/g, '')}; kerf ${n(settings.kerf)} mm allowed for. Red is cut, blue is scored, black is engraved.${lineNotes(
        lines,
    )
        .map((note) => ` ${note}.`)
        .join('')}</desc>
${paths.join('\n')}
</svg>
`;
}

/**
 * The job as a DXF (R12, which every cutter's software reads): a polyline for
 * each outline, on a layer named for what is done to it, in millimetres with
 * y up from the sheet's bottom.
 */
export function toDxf(
    job: Job,
    settings: CadSettings,
    lines: LineSettings = {},
): string {
    const out: string[] = [
        // Comments laser software skips: each kind of line's own settings
        ...lineNotes(lines).flatMap((note) => ['999', note]),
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

    for (const op of ORDER) {
        const layer = op.toUpperCase();
        const lines = [
            ...job[op].open.map((contour) => ({ contour, closed: false })),
            ...job[op].closed.map((contour) => ({ contour, closed: true })),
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
    tabs: Tabs = { count: 0, width: 0 },
    lines: LineSettings = {},
): Promise<File> {
    const job = await jobOf(items, settings, tabs);
    const name = `${title.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'drawing'}.${format}`;

    return format === 'svg'
        ? new File([toSvg(job, settings, title, lines)], name, {
              type: 'image/svg+xml',
          })
        : new File([toDxf(job, settings, lines)], name, {
              type: 'image/vnd.dxf',
          });
}
