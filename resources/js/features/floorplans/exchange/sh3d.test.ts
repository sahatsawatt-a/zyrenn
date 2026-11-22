import { describe, expect, it } from 'vitest';
import { zip } from '@/lib/zip';
import {
    SAMPLE_ITEMS,
    SAMPLE_SETTINGS,
    SAMPLE_TITLE,
    planDifferences,
} from './fixtures';
import { exportSh3d, homeXml, importSh3d } from './sh3d';
import { unzip } from './unzip';
import { parseXml } from './xml';

describe('a plan out to Sweet Home 3D', () => {
    it('is a zip of Home.xml and the box its pieces are drawn with', async () => {
        const bytes = await exportSh3d(
            SAMPLE_ITEMS,
            SAMPLE_SETTINGS,
            SAMPLE_TITLE,
        );
        const files = await unzip(bytes);

        expect([...files.keys()]).toEqual(['Home.xml', 'box.obj']);

        const home = parseXml(
            new TextDecoder().decode(await files.get('Home.xml')!()),
        );
        const count = (name: string) =>
            home.children.filter((c) => c.name === name).length;

        expect(home.name).toBe('home');
        expect(home.attributes.name).toBe(SAMPLE_TITLE);
        expect(count('level')).toBe(2);
        expect(count('wall')).toBe(9);
        expect(count('doorOrWindow')).toBe(5);
        expect(count('room')).toBe(3);
        expect(count('pieceOfFurniture')).toBe(5);

        // The DTD's order: levels before furniture, furniture before walls, walls before rooms
        const order = home.children
            .map((c) => c.name)
            .filter((name, i, all) => all.indexOf(name) === i);
        expect(order).toEqual([
            'compass',
            'level',
            'doorOrWindow',
            'pieceOfFurniture',
            'wall',
            'room',
        ]);

        // Corners joined both ways: the top wall's end is the right wall's start
        const walls = home.children.filter((c) => c.name === 'wall');
        const top = walls.find(
            (w) =>
                w.attributes.xStart === '0' &&
                w.attributes.yStart === '0' &&
                w.attributes.yEnd === '0',
        )!;
        const right = walls.find(
            (w) => w.attributes.id === top.attributes.wallAtEnd,
        )!;
        expect(right.attributes.wallAtStart).toBe(top.attributes.id);

        // Every piece has a model and a level
        for (const piece of home.children.filter(
            (c) => c.name === 'doorOrWindow' || c.name === 'pieceOfFurniture',
        )) {
            expect(piece.attributes.model).toBe('box.obj');
            expect(piece.attributes.level).toMatch(/^level-\d$/);
        }
    });

    it('comes back as the same plan', async () => {
        const back = await importSh3d(
            await exportSh3d(SAMPLE_ITEMS, SAMPLE_SETTINGS, SAMPLE_TITLE),
        );

        expect(
            planDifferences(
                { settings: SAMPLE_SETTINGS, items: SAMPLE_ITEMS },
                back,
            ),
        ).toEqual([]);
        expect(back.settings.north).toBeCloseTo(15, 6);
        expect(back.settings.site!.lat).toBeCloseTo(13.7563, 6);
    });

    it('reads a Home.xml on its own, and a Sweet Home 3D home that never had our properties', async () => {
        const xml = `<?xml version='1.0'?>
<!DOCTYPE home SYSTEM "SweetHome3D.dtd">
<home version="7200" wallHeight="250">
  <level id="L0" name="Ground" elevation="0" floorThickness="12" height="250"/>
  <doorOrWindow level="L0" name="Front door" catalogId="eTeks#frontDoor" x="250" y="0" elevation="0" width="90" depth="20" height="210" angle="3.14159265"/>
  <doorOrWindow level="L0" name="Window" x="500" y="200" elevation="100" width="120" depth="20" height="110" angle="1.5707963"/>
  <pieceOfFurniture level="L0" name="Double bed" x="250" y="200" width="160" depth="200" height="50" angle="0"/>
  <wall id="w1" level="L0" wallAtEnd="w2" xStart="0" yStart="0" xEnd="500" yEnd="0" thickness="20" height="250"/>
  <wall id="w2" level="L0" wallAtStart="w1" xStart="500" yStart="0" xEnd="500" yEnd="400" thickness="20" height="250"/>
  <room level="L0" name="Bedroom &amp; study" areaVisible="true"><point x="10" y="10"/><point x="490" y="10"/><point x="490" y="390"/><point x="10" y="390"/></room>
</home>`;
        const { items, settings } = await importSh3d(xml);
        const kinds = items.map((item) => item.kind).sort();

        expect(kinds).toEqual([
            'door',
            'furniture',
            'room',
            'wall',
            'wall',
            'window',
        ]);
        expect(settings.storeys).toEqual([
            { id: 'storey1', name: 'Ground', elevation: 0, height: 262 },
        ]);

        const door = items.find((item) => item.kind === 'door')!;
        expect(door.text).toBe('Front door');
        expect(door.plan).toMatchObject({
            at: 250,
            width: 90,
            sill: 0,
            side: 'left',
        });

        const window = items.find((item) => item.kind === 'window')!;
        expect(window.plan).toMatchObject({ at: 200, sill: 100, height: 110 });

        expect(
            items.find((item) => item.kind === 'furniture')!.plan,
        ).toMatchObject({ piece: 'bed-queen' });
        const room = items.find((item) => item.kind === 'room')!;
        expect(room.text).toBe('Bedroom & study');
        expect(room.plan).toMatchObject({ use: 'bedroom', floor: 'wood' });
        expect(room.x + room.width / 2).toBe(250);
    });

    it('reads Home.xml from a zip that packs it deflated, as Sweet Home 3D does', async () => {
        const xml = await homeXml(SAMPLE_ITEMS, SAMPLE_SETTINGS, SAMPLE_TITLE);
        const packed = new Uint8Array(
            await new Response(
                new Blob([xml])
                    .stream()
                    .pipeThrough(new CompressionStream('deflate-raw')),
            ).arrayBuffer(),
        );
        // A stored zip, its one entry marked deflated with its packed bytes
        const bytes = new Uint8Array(
            await (
                await zip([{ name: 'Home.xml', data: new Blob([packed]) }])
            ).arrayBuffer(),
        );
        const view = new DataView(bytes.buffer);
        view.setUint16(8, 8, true);
        const central = view.getUint32(bytes.length - 6, true);
        view.setUint16(central + 10, 8, true);

        const back = await importSh3d(bytes);
        expect(back.items.filter((item) => item.kind === 'wall')).toHaveLength(
            9,
        );
    });

    it('says when a home is too old to have a Home.xml', async () => {
        const old = new Uint8Array(
            await (
                await zip([{ name: 'Home', data: new Blob(['java']) }])
            ).arrayBuffer(),
        );

        await expect(importSh3d(old)).rejects.toThrow(/older than 5\.3/);
    });
});
