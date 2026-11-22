// A storey's plan out as DXF for CAD (AutoCAD, BricsCAD, LibreCAD, DraftSight,
// QCAD), and any DXF read back in as lines to trace over.
//
// Out: the plan's marks (plan2d.ts) on the US National CAD Standard's layers
// -- A-WALL the walls cut through, A-DOOR, A-GLAZ, A-AREA and A-AREA-IDEN the
// rooms' outlines, names and areas, A-FURN and A-FLOR-FIXT, A-FLOR-STRS,
// A-ANNO-DIMS and a note on A-ANNO-NOTE -- in millimetres ($INSUNITS 4) with y
// up, the board's origin kept. As the laser's DXF (cad/export.ts) it is R12
// (AC1009), which every CAD program reads: polylines are POLYLINE / VERTEX,
// and words other than plain ASCII (Thai names) are written as \U+XXXX, which
// AutoCAD and LibreCAD read in every version.
//
// In: dxfUnderlay.ts, a DXF as lines to trace over and the walls found in it.
import type { PlanItem, PlanSettings, Point } from '../model';
import type { Layer } from './plan2d';
import { DISCLAIMER, LAYERS, boundsOf, drawStorey, marksOf } from './plan2d';

/** Each layer's colour (AutoCAD's colour index): walls white, openings and rooms each their own. */
const COLOURS: Record<Layer, number> = {
    'A-WALL': 7,
    'A-DOOR': 3,
    'A-GLAZ': 4,
    'A-AREA': 9,
    'A-AREA-IDEN': 2,
    'A-FURN': 8,
    'A-FLOR-FIXT': 8,
    'A-FLOR-STRS': 6,
    'A-ANNO-DIMS': 1,
    'A-ANNO-NOTE': 7,
};

const n = (value: number) => {
    const r = Math.round(value * 1000) / 1000;

    return String(Object.is(r, -0) ? 0 : r);
};

/** Words for a DXF: anything but plain ASCII as \U+XXXX. */
export function dxfText(text: string): string {
    return Array.from(text.replace(/[\r\n]+/g, ' '))
        .map((char) => {
            const code = char.codePointAt(0)!;

            return code >= 0x20 && code <= 0x7e
                ? char
                : `\\U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
        })
        .join('');
}

export type DxfOptions = { title?: string; scale?: number };

/**
 * One storey's plan as a DXF, in millimetres, its words sized for printing
 * at 1:`scale` (1:100 unless said).
 */
export async function exportDxf(
    items: PlanItem[],
    settings: Partial<PlanSettings>,
    storeyId?: string,
    options: DxfOptions = {},
): Promise<string> {
    const scale = options.scale ?? 100;
    const drawing = await drawStorey(items, settings, storeyId);
    const marks = marksOf(drawing, scale);
    const bounds = boundsOf(marks) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    const paper = (mm: number) => (mm * scale) / 10;
    // The note under the plan: what it is, and that it is for planning only
    const note = [
        `${options.title ? `${options.title}, ` : ''}${drawing.storey.name}. Scale 1:${scale}. Millimetres.`,
        DISCLAIMER,
    ];
    note.forEach((text, i) =>
        marks.push({
            type: 'text',
            layer: 'A-ANNO-NOTE',
            at: { x: bounds.x0, y: bounds.y1 + paper(8 + i * 5) },
            text,
            size: paper(2.5),
            align: 'left',
            angle: 0,
        }),
    );
    const all = boundsOf(marks)!;
    // Board units (cm, y down) as the file's millimetres, y up
    const X = (p: Point) => n(p.x * 10);
    const Y = (p: Point) => n(-p.y * 10);
    const out: string[] = [
        '999',
        `Zyrenn floor plan: ${dxfText(options.title ?? '')} ${dxfText(drawing.storey.name)}`,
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
        '9',
        '$MEASUREMENT',
        '70',
        '1',
        '9',
        '$EXTMIN',
        '10',
        X({ x: all.x0, y: 0 }),
        '20',
        Y({ x: 0, y: all.y1 }),
        '9',
        '$EXTMAX',
        '10',
        X({ x: all.x1, y: 0 }),
        '20',
        Y({ x: 0, y: all.y0 }),
        '0',
        'ENDSEC',
        '0',
        'SECTION',
        '2',
        'TABLES',
        '0',
        'TABLE',
        '2',
        'LTYPE',
        '70',
        '1',
        '0',
        'LTYPE',
        '2',
        'CONTINUOUS',
        '70',
        '0',
        '3',
        'Solid line',
        '72',
        '65',
        '73',
        '0',
        '40',
        '0',
        '0',
        'ENDTAB',
        '0',
        'TABLE',
        '2',
        'LAYER',
        '70',
        String(Object.keys(LAYERS).length),
    ];

    for (const layer of Object.keys(LAYERS) as Layer[]) {
        out.push(
            '0',
            'LAYER',
            '2',
            layer,
            '70',
            '0',
            '62',
            String(COLOURS[layer]),
            '6',
            'CONTINUOUS',
        );
    }

    out.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');

    for (const mark of marks) {
        const layer = mark.layer;

        if (mark.type === 'poly') {
            out.push(
                '0',
                'POLYLINE',
                '8',
                layer,
                '66',
                '1',
                '70',
                mark.closed ? '1' : '0',
                '10',
                '0',
                '20',
                '0',
                '30',
                '0',
            );

            for (const p of mark.points) {
                out.push(
                    '0',
                    'VERTEX',
                    '8',
                    layer,
                    '10',
                    X(p),
                    '20',
                    Y(p),
                    '30',
                    '0',
                );
            }

            out.push('0', 'SEQEND', '8', layer);
        } else if (mark.type === 'arc') {
            // The board's angles run clockwise on screen; DXF's anticlockwise with y up
            out.push(
                '0',
                'ARC',
                '8',
                layer,
                '10',
                X(mark.centre),
                '20',
                Y(mark.centre),
                '30',
                '0',
                '40',
                n(mark.radius * 10),
                '50',
                n(((-mark.end % 360) + 360) % 360),
                '51',
                n(((-mark.start % 360) + 360) % 360),
            );
        } else {
            const justify =
                mark.align === 'center'
                    ? '1'
                    : mark.align === 'right'
                      ? '2'
                      : '0';
            out.push(
                '0',
                'TEXT',
                '8',
                layer,
                '10',
                X(mark.at),
                '20',
                Y(mark.at),
                '30',
                '0',
                '40',
                n(mark.size * 10),
                '1',
                dxfText(mark.text),
                '50',
                n(-mark.angle),
                '72',
                justify,
                '11',
                X(mark.at),
                '21',
                Y(mark.at),
                '31',
                '0',
                '73',
                '2',
            );
        }
    }

    out.push('0', 'ENDSEC', '0', 'EOF');

    return `${out.join('\n')}\n`;
}

// The plan's page reads a file through here, as it writes one
export { importDxf } from './dxfUnderlay';
