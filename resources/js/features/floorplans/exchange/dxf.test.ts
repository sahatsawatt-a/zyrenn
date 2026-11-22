import { describe, expect, it } from 'vitest';
import type { WallPart } from '../model';
import { dxfText, exportDxf, importDxf } from './dxf';
import { plainDxfText } from './dxfUnderlay';
import { SAMPLE_ITEMS, SAMPLE_SETTINGS, SAMPLE_TITLE } from './fixtures';

const sample = () =>
    exportDxf(SAMPLE_ITEMS, SAMPLE_SETTINGS, 'ground', { title: SAMPLE_TITLE });

describe('a storey out as DXF', () => {
    it('is an R12 DXF in millimetres, on the CAD standard layers', async () => {
        const text = await sample();
        const lines = text.split('\n');
        const after = (name: string) => lines[lines.indexOf(name) + 2];

        expect(after('$ACADVER')).toBe('AC1009');
        expect(after('$INSUNITS')).toBe('4');
        expect(text.trimEnd().endsWith('EOF')).toBe(true);

        for (const layer of [
            'A-WALL',
            'A-DOOR',
            'A-GLAZ',
            'A-AREA-IDEN',
            'A-FURN',
            'A-FLOR-STRS',
            'A-ANNO-DIMS',
            'A-ANNO-NOTE',
        ]) {
            expect(text).toContain(`\n8\n${layer}\n`);
        }

        // The front door's swing and the rooms' names
        expect(text).toContain('\nARC\n8\nA-DOOR\n');
        expect(text).toContain('\nLiving room\n');
        expect(text).toContain(
            'For planning only \\U+2014 not checked for structure, regulations or cost.',
        );
        // Its pairs come in twos: a group code, then its value
        expect(lines.length % 2).toBe(1);
    });

    it('writes Thai as \\U+ escapes, which CAD reads back', () => {
        expect(dxfText('ห้อง 1')).toBe('\\U+0E2B\\U+0E49\\U+0E2D\\U+0E07 1');
        expect(plainDxfText(dxfText('ห้อง 1'))).toBe('ห้อง 1');
        expect(plainDxfText('{\\fArial|b1;Kitchen}\\PFloor')).toBe(
            'Kitchen\nFloor',
        );
    });
});

describe('a DXF read in', () => {
    it('brings back the plan it sent, where it was, with its layers and words', async () => {
        const underlay = importDxf(await sample());

        expect(underlay.units).toBe('millimetres');
        expect(underlay.layers).toEqual(
            expect.arrayContaining(['A-WALL', 'A-DOOR', 'A-AREA-IDEN']),
        );
        const words = underlay.shapes.filter((s) => s.kind === 'text');
        const living = words.find(
            (s) => s.kind === 'text' && s.text === 'Living room',
        );
        expect(living).toBeDefined();
        // The living room's name is in the room, on the board as it was
        expect(living!.kind === 'text' && living!.at.x).toBeCloseTo(250, 0);

        // The outside walls' outer corner, at the board's (-10, -10)
        const walls = underlay.shapes.filter(
            (s) => s.layer === 'A-WALL' && s.kind === 'polyline',
        );
        const xs = walls.flatMap((s) =>
            s.kind === 'text' ? [] : s.points.map((p) => p.x),
        );
        const ys = walls.flatMap((s) =>
            s.kind === 'text' ? [] : s.points.map((p) => p.y),
        );
        expect(Math.min(...xs)).toBeCloseTo(-10, 2);
        expect(Math.min(...ys)).toBeCloseTo(-10, 2);
        expect(Math.max(...xs)).toBeCloseTo(810, 2);
    });

    it('finds the walls drawn as pairs of lines', async () => {
        const { walls } = importDxf(await sample(), 'ground');
        const sent = SAMPLE_ITEMS.filter(
            (item) =>
                item.kind === 'wall' &&
                (item.plan as WallPart).storey === 'ground',
        );

        expect(walls).toHaveLength(sent.length);

        for (const item of sent) {
            const w = item.plan as WallPart;
            const found = walls.find(({ plan }) => {
                const ends = [plan!.a, plan!.b];
                const at = (p: { x: number; y: number }) =>
                    ends.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1);

                return at(w.a) && at(w.b);
            });

            expect(found, `wall ${item.id}`).toBeDefined();
            expect(found!.plan!.thickness).toBeCloseTo(w.thickness, 1);
        }
    });

    it('reads units, blocks and curved polylines from elsewhere', () => {
        const dxf = [
            '0',
            'SECTION',
            '2',
            'HEADER',
            '9',
            '$INSUNITS',
            '70',
            '6',
            '0',
            'ENDSEC',
            '0',
            'SECTION',
            '2',
            'BLOCKS',
            '0',
            'BLOCK',
            '8',
            '0',
            '2',
            'DOOR',
            '10',
            '0',
            '20',
            '0',
            '0',
            'LINE',
            '8',
            '0',
            '10',
            '0',
            '20',
            '0',
            '11',
            '1',
            '21',
            '0',
            '0',
            'ENDBLK',
            '0',
            'ENDSEC',
            '0',
            'SECTION',
            '2',
            'ENTITIES',
            '0',
            'INSERT',
            '8',
            'A-DOOR',
            '2',
            'DOOR',
            '10',
            '2',
            '20',
            '3',
            '50',
            '90',
            '0',
            'LWPOLYLINE',
            '8',
            'A-FURN',
            '90',
            '2',
            '70',
            '0',
            '10',
            '0',
            '20',
            '0',
            '42',
            '1',
            '10',
            '2',
            '20',
            '0',
            '0',
            'TEXT',
            '8',
            'A-AREA-IDEN',
            '10',
            '1',
            '20',
            '1',
            '40',
            '0.25',
            '1',
            'Kitchen',
            '0',
            'ENDSEC',
            '0',
            'EOF',
        ].join('\n');
        const { units, shapes } = importDxf(dxf);

        expect(units).toBe('metres');
        // The block's line, turned a quarter and moved to (2, 3) m: up the file, so up the board
        const door = shapes.find((s) => s.layer === 'A-DOOR');
        expect(
            door?.kind === 'line' &&
                door.points.map((p) => [Math.round(p.x), Math.round(p.y)]),
        ).toEqual([
            [200, -300],
            [200, -400],
        ]);
        // A half circle from (0, 0) to (2, 0) m, bulging below
        const arc = shapes.find((s) => s.layer === 'A-FURN');
        const lowest = Math.max(
            ...(arc?.kind === 'polyline' ? arc.points.map((p) => p.y) : []),
        );
        expect(lowest).toBeCloseTo(100, 0);
        const text = shapes.find((s) => s.kind === 'text');
        expect(text?.kind === 'text' && [text.text, text.size]).toEqual([
            'Kitchen',
            25,
        ]);
    });
});
