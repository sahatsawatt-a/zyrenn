// A storey's plan as a sheet to print: an SVG the size of the paper in
// millimetres, so the browser prints it (and saves it as PDF) at true scale.
//
// It follows the drawing office's standards: an ISO 216 sheet (A4 or A3)
// with the ISO 5457 frame (20 mm at the left for filing, 10 mm elsewhere); the
// plan at an ISO 5455 scale (1:50, 1:100, 1:200, or the largest that fits);
// ISO 128 line widths -- the walls cut through filled solid (poché) and
// drawn heaviest, doors, windows and stairs lighter, furniture and
// dimensions finest; doors as their leaf and a quarter-circle swing, windows
// as three lines in their wall, stairs with treads and an arrow UP, each
// room's name and area in m², dimension chains in millimetres outside the
// house; a graphic scale bar and a north arrow; and an ISO 7200 title block
// 180 mm wide at the bottom right, with the line that says the plan is for
// planning only.
import type { PlanItem, PlanSettings, Point } from '../model';
import type { Layer, Mark } from './plan2d';
import { DISCLAIMER, areaWords, boundsOf, drawStorey, marksOf } from './plan2d';

export type Paper = 'A4' | 'A3';

export type SheetOptions = {
    title: string;
    paper?: Paper;
    orientation?: 'landscape' | 'portrait';
    /** The scale's denominator (100 for 1:100), or the largest standard one that fits. */
    scale?: number | 'fit';
    /** The date of issue: today unless said. */
    date?: Date | string;
};

/** ISO 216 sizes, portrait, mm. */
const PAPERS: Record<Paper, [number, number]> = {
    A4: [210, 297],
    A3: [297, 420],
};

/** ISO 5455's scales for building plans, largest first. */
export const SCALES = [20, 50, 100, 200, 500, 1000, 2000];

/** How each layer is drawn: line width (mm, ISO 128) and colour. */
const PENS: Record<Layer, { width: number; colour: string } | null> = {
    'A-WALL': { width: 0.5, colour: '#000' },
    'A-DOOR': { width: 0.25, colour: '#000' },
    'A-GLAZ': { width: 0.18, colour: '#000' },
    'A-FLOR-STRS': { width: 0.25, colour: '#000' },
    'A-FURN': { width: 0.13, colour: '#6b6b6b' },
    'A-FLOR-FIXT': { width: 0.13, colour: '#6b6b6b' },
    'A-ANNO-DIMS': { width: 0.13, colour: '#000' },
    'A-AREA-IDEN': { width: 0, colour: '#000' },
    'A-ANNO-NOTE': { width: 0, colour: '#000' },
    // Room outlines are the walls' faces already
    'A-AREA': null,
};

const ORDER: Layer[] = [
    'A-FURN',
    'A-FLOR-FIXT',
    'A-FLOR-STRS',
    'A-WALL',
    'A-GLAZ',
    'A-DOOR',
    'A-ANNO-DIMS',
    'A-AREA-IDEN',
];

const n = (value: number) => {
    const r = Math.round(value * 1000) / 1000;

    return String(Object.is(r, -0) ? 0 : r);
};

const escape = (text: string) =>
    text.replace(
        /[<>&"]/g,
        (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!,
    );

/** The frame (ISO 5457) and the parts inside it, mm from the sheet's top left. */
function layout(paper: Paper, orientation: 'landscape' | 'portrait') {
    const [short, long] = PAPERS[paper];
    const [width, height] =
        orientation === 'landscape' ? [long, short] : [short, long];
    const frame = { x0: 20, y0: 10, x1: width - 10, y1: height - 10 };
    const block = { width: Math.min(180, frame.x1 - frame.x0), height: 28 };
    // The scale bar beside the title block when the sheet is wide enough, else above it
    const beside = frame.x1 - frame.x0 - block.width >= 70;
    const bar = beside
        ? { x: frame.x0 + 6, y: frame.y1 - 12 }
        : { x: frame.x0 + 6, y: frame.y1 - block.height - 8 };
    // The plan above the title block, kept clear of the frame, the north arrow and the scale bar
    const area = {
        x0: frame.x0 + 6,
        y0: frame.y0 + 6,
        x1: frame.x1 - 22,
        y1: frame.y1 - block.height - (beside ? 4 : 16),
    };

    return { width, height, frame, block, area, bar };
}

/**
 * One storey's plan as a printable sheet: an SVG string whose width and
 * height are the paper's, in millimetres.
 */
export async function planSheet(
    items: PlanItem[],
    settings: Partial<PlanSettings>,
    storeyId: string | undefined,
    options: SheetOptions,
): Promise<string> {
    const drawing = await drawStorey(items, settings, storeyId);
    const {
        width,
        height,
        frame,
        block,
        area,
        bar: barAt,
    } = layout(options.paper ?? 'A4', options.orientation ?? 'landscape');
    const room = { width: area.x1 - area.x0, height: area.y1 - area.y0 };
    const fits = (scale: number) => {
        const bounds = boundsOf(marksOf(drawing, scale));

        return (
            !bounds ||
            (((bounds.x1 - bounds.x0) * 10) / scale <= room.width &&
                ((bounds.y1 - bounds.y0) * 10) / scale <= room.height)
        );
    };
    const scale =
        typeof options.scale === 'number' && options.scale > 0
            ? options.scale
            : (SCALES.find(fits) ?? SCALES[SCALES.length - 1]);
    const marks = marksOf(drawing, scale);
    const bounds = boundsOf(marks) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    // Board units to the sheet's millimetres, the plan in the middle of its area
    const k = 10 / scale;
    const ox = (area.x0 + area.x1) / 2 - ((bounds.x0 + bounds.x1) / 2) * k;
    const oy = (area.y0 + area.y1) / 2 - ((bounds.y0 + bounds.y1) / 2) * k;
    const P = (p: Point) => `${n(ox + p.x * k)},${n(oy + p.y * k)}`;
    const path = (points: Point[], closed: boolean) =>
        `M${points.map(P).join(' L')}${closed ? ' Z' : ''}`;
    const out: string[] = [];

    // ------------------------------------------------------------- The plan
    const poché = drawing.walls.map((points) => path(points, true)).join(' ');

    for (const layer of ORDER) {
        const pen = PENS[layer];
        const mine = marks.filter((mark) => mark.layer === layer);

        if (!pen || (!mine.length && layer !== 'A-WALL')) {
            continue;
        }

        const parts: string[] = [];

        if (layer === 'A-WALL') {
            parts.push(
                `<path d="${poché}" fill="#262626" fill-rule="evenodd" stroke="${pen.colour}" stroke-width="${pen.width}" stroke-linejoin="miter"/>`,
            );
        } else {
            const lines = mine
                .map((mark) =>
                    mark.type === 'poly' && !mark.fill
                        ? path(mark.points, mark.closed)
                        : '',
                )
                .filter(Boolean)
                .join(' ');
            const filled = mine
                .map((mark) =>
                    mark.type === 'poly' && mark.fill
                        ? path(mark.points, true)
                        : '',
                )
                .filter(Boolean)
                .join(' ');

            if (lines) {
                parts.push(`<path d="${lines}" fill="none"/>`);
            }

            if (filled) {
                parts.push(`<path d="${filled}" fill="${pen.colour}"/>`);
            }

            for (const mark of mine) {
                if (mark.type === 'arc') {
                    parts.push(arcPath(mark, ox, oy, k));
                } else if (mark.type === 'text') {
                    parts.push(textOf(mark, ox, oy, k, pen.colour));
                }
            }
        }

        out.push(
            `<g id="${layer}" stroke="${pen.colour}" stroke-width="${pen.width}" stroke-linecap="round" stroke-linejoin="round">${parts.join('')}</g>`,
        );
    }

    // ---------------------------------------------- North arrow, scale bar
    const north = settings.north ?? 0;
    const nx = area.x1 + 12;
    const ny = area.y0 + 10;
    out.push(
        `<g id="north" transform="translate(${n(nx)} ${n(ny)}) rotate(${n(north)})" stroke="#000" stroke-width="0.25">` +
            `<circle r="7" fill="none"/>` +
            `<path d="M0,-7 L3,4 L0,2 Z" fill="#000"/><path d="M0,-7 L-3,4 L0,2 Z" fill="#fff"/>` +
            `<text y="-8.6" font-size="3.5" text-anchor="middle" stroke="none" fill="#000" font-weight="bold">N</text></g>`,
    );

    // Five steps of a round length, between 30 and 60 mm on paper
    const stepMetres =
        [0.5, 1, 2, 5, 10, 20, 50, 100].find(
            (m) => (5 * m * 1000) / scale >= 30,
        ) ?? 100;
    const step = (stepMetres * 1000) / scale;
    const bx = barAt.x;
    const by = barAt.y;
    const bar: string[] = [];

    for (let i = 0; i < 5; i++) {
        bar.push(
            `<rect x="${n(bx + i * step)}" y="${n(by)}" width="${n(step)}" height="1.6" fill="${i % 2 ? '#fff' : '#000'}"/>`,
        );
    }

    for (let i = 0; i <= 5; i += 1) {
        const value = stepMetres * i;
        bar.push(
            `<text x="${n(bx + i * step)}" y="${n(by - 1.2)}" font-size="2.2" text-anchor="middle" stroke="none">${n(value)}${i === 5 ? ' m' : ''}</text>`,
        );
    }

    bar.push(
        `<text x="${n(bx + 5 * step + 6)}" y="${n(by + 1.6)}" font-size="2.5" stroke="none">1:${scale}</text>`,
    );
    out.push(
        `<g id="scale-bar" stroke="#000" stroke-width="0.18" fill="#000">${bar.join('')}</g>`,
    );

    // ------------------------------------------------------- Title block
    const date =
        typeof options.date === 'string'
            ? options.date
            : (options.date ?? new Date()).toISOString().slice(0, 10);
    const tx = frame.x1 - block.width;
    const ty = frame.y1 - block.height;
    const cells: [string, string][] = [
        ['Storey', drawing.storey.name],
        ['Scale', `1:${scale}`],
        ['Date of issue', date],
        ['Floor area (gross)', areaWords(drawing.gross)],
        ['Document type', 'Floor plan'],
    ];
    const cellWidth = block.width / cells.length;
    const title: string[] = [
        `<rect x="${n(tx)}" y="${n(ty)}" width="${n(block.width)}" height="${block.height}" fill="#fff"/>`,
        `<line x1="${n(tx)}" y1="${n(ty + 11)}" x2="${n(frame.x1)}" y2="${n(ty + 11)}"/>`,
        `<line x1="${n(tx)}" y1="${n(ty + 22)}" x2="${n(frame.x1)}" y2="${n(ty + 22)}"/>`,
        `<text x="${n(tx + 3)}" y="${n(ty + 3.4)}" font-size="1.8" stroke="none">Title</text>`,
        `<text x="${n(tx + 3)}" y="${n(ty + 9)}" font-size="5" font-weight="bold" stroke="none">${escape(options.title || 'House')}</text>`,
        `<text x="${n(frame.x1 - 3)}" y="${n(ty + 9)}" font-size="2.2" text-anchor="end" stroke="none">Zyrenn</text>`,
    ];

    cells.forEach(([label, value], i) => {
        const x = tx + i * cellWidth;

        if (i) {
            title.push(
                `<line x1="${n(x)}" y1="${n(ty + 11)}" x2="${n(x)}" y2="${n(ty + 22)}"/>`,
            );
        }

        title.push(
            `<text x="${n(x + 2)}" y="${n(ty + 14)}" font-size="1.8" stroke="none">${escape(label)}</text>`,
            `<text x="${n(x + 2)}" y="${n(ty + 19.5)}" font-size="3" stroke="none">${escape(value)}</text>`,
        );
    });

    title.push(
        `<text x="${n(tx + 3)}" y="${n(ty + 26)}" font-size="2.2" stroke="none">${escape(DISCLAIMER)}</text>`,
    );
    out.push(
        `<g id="title-block" stroke="#000" stroke-width="0.35" fill="#000">${title.join('')}</g>`,
    );

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}" font-family="Helvetica, Arial, 'Noto Sans Thai', sans-serif">
<title>${escape(`${options.title || 'House'} — ${drawing.storey.name}, 1:${scale}`)}</title>
<desc>${escape(DISCLAIMER)}</desc>
<rect width="${width}" height="${height}" fill="#fff"/>
<rect x="${frame.x0}" y="${frame.y0}" width="${frame.x1 - frame.x0}" height="${frame.y1 - frame.y0}" fill="none" stroke="#000" stroke-width="0.7"/>
${out.join('\n')}
</svg>
`;
}

/** An arc as an SVG path: its angles run clockwise on screen, as SVG's sweep does. */
function arcPath(
    mark: Extract<Mark, { type: 'arc' }>,
    ox: number,
    oy: number,
    k: number,
): string {
    const at = (degrees: number) => {
        const a = (degrees * Math.PI) / 180;

        return [
            ox + (mark.centre.x + mark.radius * Math.cos(a)) * k,
            oy + (mark.centre.y + mark.radius * Math.sin(a)) * k,
        ];
    };
    const [x1, y1] = at(mark.start);
    const [x2, y2] = at(mark.end);
    const sweep = (((mark.end - mark.start) % 360) + 360) % 360;
    const r = mark.radius * k;

    return `<path d="M${n(x1)},${n(y1)} A${n(r)},${n(r)} 0 ${sweep > 180 ? 1 : 0} 1 ${n(x2)},${n(y2)}" fill="none"/>`;
}

function textOf(
    mark: Extract<Mark, { type: 'text' }>,
    ox: number,
    oy: number,
    k: number,
    colour: string,
): string {
    const x = n(ox + mark.at.x * k);
    const y = n(oy + mark.at.y * k);
    const anchor =
        mark.align === 'center'
            ? 'middle'
            : mark.align === 'right'
              ? 'end'
              : 'start';
    const turn = mark.angle
        ? ` transform="rotate(${n(mark.angle)} ${x} ${y})"`
        : '';

    return `<text x="${x}" y="${y}" font-size="${n(mark.size * k)}" text-anchor="${anchor}" dominant-baseline="central"${mark.bold ? ' font-weight="bold"' : ''} fill="${colour}" stroke="none"${turn}>${escape(mark.text)}</text>`;
}
