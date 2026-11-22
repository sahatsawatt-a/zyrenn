import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    SAMPLE_ITEMS,
    SAMPLE_SETTINGS,
    SAMPLE_TITLE,
    planDifferences,
} from './fixtures';
import { exportIfc } from './ifc';
import { compressGuid, expandGuid, globalId } from './ifcIds';
import { compound, stepReal, stepString } from './stepWrite';
import { importIfc } from './ifcRead';
import {
    StepEnum,
    StepRef,
    StepTyped,
    decodeStepString,
    parseStep,
} from './stepRead';

const DATE = new Date('2026-11-14T10:00:00Z');
const sample = () =>
    exportIfc(SAMPLE_ITEMS, SAMPLE_SETTINGS, SAMPLE_TITLE, {
        date: DATE,
        salt: 'board-1',
    });

describe('IFC GlobalIds', () => {
    it('writes a GUID in the 22 characters IFC uses', () => {
        // The spec's own example
        expect(compressGuid('f70dd363-bfe3-495d-84a0-2c02dcb7d4d2')).toBe(
            '3t3TDZl_D9NOIWB0BSjzJI',
        );
        expect(compressGuid('0'.repeat(32))).toBe('0'.repeat(22));
        expect(compressGuid('f'.repeat(32))).toBe(`3${'$'.repeat(21)}`);
        expect(expandGuid('3t3TDZl_D9NOIWB0BSjzJI')).toBe(
            'f70dd363bfe3495d84a02c02dcb7d4d2',
        );
    });

    it('gives the same thing the same id each time, and different things different ones', () => {
        expect(globalId('board-1', 'w1')).toBe(globalId('board-1', 'w1'));
        expect(globalId('board-1', 'w1')).not.toBe(globalId('board-1', 'w2'));
        expect(globalId('board-2', 'w1')).not.toBe(globalId('board-1', 'w1'));
        expect(globalId('board-1', 'w1')).toMatch(/^[0-3][0-9A-Za-z_$]{21}$/);
    });
});

describe('STEP text', () => {
    it('writes reals with their point and words with their escapes', () => {
        expect(stepReal(2)).toBe('2.');
        expect(stepReal(0.1 + 0.2)).toBe('0.3');
        expect(stepReal(-0)).toBe('0.');
        expect(stepReal(1e-7)).toBe('1.E-7');
        expect(stepString("Bob's room")).toBe("'Bob''s room'");
        expect(stepString('ห้องนอน')).toBe(
            "'\\X2\\0E2B0E490E2D0E070E190E2D0E19\\X0\\'",
        );
        expect(
            decodeStepString('\\X2\\0E2B0E490E2D0E070E190E2D0E19\\X0\\ 1'),
        ).toBe('ห้องนอน 1');
        expect(decodeStepString('K\\S\\|che')).toBe('Küche');
        expect(decodeStepString('\\X\\E9t\\X\\E9')).toBe('été');
    });

    it('reads entities with strings, nested lists, typed values, enums and comments', () => {
        const entities = parseStep(`ISO-10303-21;
HEADER;FILE_NAME('a;b','x',(''),(''),'','','');ENDSEC;
DATA;
/* a comment; with a semicolon */
#1= IFCPROPERTYSINGLEVALUE('It''s',$,IFCLABEL('a(b);c'),*);
#2=IFCSITE('x',#1,$,$,$,$,$,$,.ELEMENT.,(13,45,22,680000),(-1,-2,-3,-4),1.E-3,$,$);
#3 = IFCPOLYLINE((#4, #5));
ENDSEC;
END-ISO-10303-21;`);
        const value = entities.get(1)!;
        expect(value.type).toBe('IFCPROPERTYSINGLEVALUE');
        expect(value.args[0]).toBe("It's");
        expect(value.args[2]).toEqual(new StepTyped('IFCLABEL', 'a(b);c'));
        expect((entities.get(2)!.args[8] as StepEnum).name).toBe('ELEMENT');
        expect(entities.get(2)!.args[9]).toEqual([13, 45, 22, 680000]);
        expect(entities.get(2)!.args[11]).toBe(0.001);
        expect(entities.get(3)!.args[0]).toEqual(
            [[new StepRef(4), new StepRef(5)]][0],
        );
    });

    it('writes a latitude as degrees, minutes, seconds and millionths', () => {
        expect(compound(13.7563).map((n) => n.value)).toEqual([
            13, 45, 22, 680000,
        ]);
        expect(compound(-0.5).map((n) => n.value)).toEqual([0, -30, 0, 0]);
    });
});

describe('a plan out as IFC4', () => {
    it('is a STEP file of the IFC4 schema with every part of the house', async () => {
        const text = await sample();

        expect(text.startsWith('ISO-10303-21;\nHEADER;')).toBe(true);
        expect(text).toContain("FILE_SCHEMA(('IFC4'));");
        expect(text.trimEnd().endsWith('END-ISO-10303-21;')).toBe(true);

        const entities = [...parseStep(text).values()];
        const count = (type: string) =>
            entities.filter((e) => e.type === type).length;

        expect(count('IFCPROJECT')).toBe(1);
        expect(count('IFCBUILDINGSTOREY')).toBe(2);
        expect(count('IFCWALL')).toBe(9);
        expect(count('IFCWALLSTANDARDCASE')).toBe(0);
        expect(count('IFCDOOR')).toBe(2);
        expect(count('IFCWINDOW')).toBe(3);
        expect(count('IFCOPENINGELEMENT')).toBe(5);
        expect(count('IFCRELVOIDSELEMENT')).toBe(5);
        expect(count('IFCRELFILLSELEMENT')).toBe(5);
        expect(count('IFCSPACE')).toBe(3);
        expect(count('IFCSLAB')).toBe(2);
        expect(count('IFCROOF')).toBe(1);
        expect(count('IFCSTAIR')).toBe(1);
        expect(count('IFCFURNITURE')).toBe(4);
        // Heights before widths, as IFC4 orders them
        expect(text).toMatch(
            /IFCDOOR\('[^']+',#\d+,'Front door',\$,\$,#\d+,#\d+,\$,2\.1,0\.9,\.DOOR\.,\.SINGLE_SWING_RIGHT\.,\$\)/,
        );

        // Every GlobalId once only
        const ids = [
            ...text.matchAll(/=IFC[A-Z]+\('([0-9A-Za-z_$]{22})'/g),
        ].map((match) => match[1]);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('is the same file when the same plan is sent out again', async () => {
        expect(await sample()).toBe(await sample());
    });

    it('comes back as the same plan', async () => {
        const back = importIfc(await sample());

        expect(
            planDifferences(
                { settings: SAMPLE_SETTINGS, items: SAMPLE_ITEMS },
                back,
            ),
        ).toEqual([]);
        expect(back.settings.north).toBeCloseTo(15, 6);
        expect(back.settings.site!.lat).toBeCloseTo(13.7563, 6);
        expect(back.settings.site!.lng).toBeCloseTo(100.5018, 6);
        expect(back.settings.roof).toEqual(SAMPLE_SETTINGS.roof);
        expect(back.settings.exterior).toBe(20);
        expect(back.settings.interior).toBe(10);
    });

    it('keeps a Thai name whole', async () => {
        const items = SAMPLE_ITEMS.map((item) =>
            item.id === 'gr2' ? { ...item, text: 'ห้องนอนใหญ่' } : item,
        );
        const text = await exportIfc(items, SAMPLE_SETTINGS, 'บ้าน', {
            date: DATE,
        });

        expect(/^\p{ASCII}*$/u.test(text)).toBe(true);
        expect(
            importIfc(text).items.some((item) => item.text === 'ห้องนอนใหญ่'),
        ).toBe(true);
    });
});

// A real house from ArchiCAD (KIT's FZK-Haus, IFC4), when one has been
// downloaded beside the tests' scratch files: IFC_SAMPLE=/path/AC20-FZK-Haus.ifc
const fzk = process.env.IFC_SAMPLE ?? '';

describe.skipIf(!fzk || !existsSync(fzk))('a house from ArchiCAD', () => {
    it('reads its storeys, walls, doors, windows and rooms', () => {
        const { summary, items, settings } = importIfc(
            readFileSync(fzk, 'utf8'),
        );

        console.log(JSON.stringify(summary), JSON.stringify(settings.storeys));
        expect(summary.storeys).toBe(2);
        expect(summary.walls).toBeGreaterThanOrEqual(13);
        expect(summary.doors).toBe(5);
        expect(summary.windows).toBe(11);
        expect(summary.rooms).toBe(7);
        expect(
            items
                .filter((item) => item.kind === 'room')
                .map((item) => item.text),
        ).toContain('Schlafzimmer');
    });
});
