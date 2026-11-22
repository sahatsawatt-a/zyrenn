// What every importer and exporter of a floor plan shares: the shape of what
// an import gives back, items made whole from what a file says (a wall's box
// from its centre line, a room's name in a label box, a door's box on its
// wall), the turn of a box about its top left corner as the board turns it,
// and finding the catalogue's piece a file's furniture is most like.
import { PIECES, pieceOf } from '../furniture';
import type { Piece } from '../furniture';
import { openingBox } from '../geometry';
import type {
    DoorStyle,
    Finish,
    FurniturePart,
    OpeningPart,
    PlanItem,
    PlanSettings,
    Point,
    RoomPart,
    RoomUse,
    StairPart,
    WallPart,
    WindowStyle,
} from '../model';
import { wallBox } from '../model';

/** What an importer gives back: the board's settings it found, and the items, each with a fresh id. */
export type Imported = { settings: Partial<PlanSettings>; items: PlanItem[] };

/** Fresh ids for what is read in: imp1, imp2, ... */
export function idMaker(prefix = 'imp'): () => string {
    let next = 0;

    return () => `${prefix}${++next}`;
}

/** A length rounded to a hundredth of a board unit: files carry noise below that. */
export const round = (value: number, places = 2): number => {
    const k = 10 ** places;
    const r = Math.round(value * k) / k;

    return Object.is(r, -0) ? 0 : r;
};

/** A box's corner turned about its top left by the board's rotation (degrees, clockwise on screen). */
export function turn(
    origin: Point,
    rotation: number,
    u: number,
    v: number,
): Point {
    const a = (rotation * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);

    return { x: origin.x + u * c - v * s, y: origin.y + u * s + v * c };
}

/** The middle of an item's box, turned as the item is. */
export const middleOf = (
    item: Pick<PlanItem, 'x' | 'y' | 'width' | 'height' | 'rotation'>,
): Point => turn(item, item.rotation, item.width / 2, item.height / 2);

/** The top left of a box with this middle, size and turn. */
export function topLeftFrom(
    middle: Point,
    width: number,
    height: number,
    rotation: number,
): Point {
    const off = turn({ x: 0, y: 0 }, rotation, width / 2, height / 2);

    return { x: middle.x - off.x, y: middle.y - off.y };
}

/** A box's four corners on the board, clockwise on screen from its top left. */
export function cornersOf(
    item: Pick<PlanItem, 'x' | 'y' | 'width' | 'height' | 'rotation'>,
): Point[] {
    return [
        turn(item, item.rotation, 0, 0),
        turn(item, item.rotation, item.width, 0),
        turn(item, item.rotation, item.width, item.height),
        turn(item, item.rotation, 0, item.height),
    ];
}

const base = (id: string, kind: string, text: string) => ({
    id,
    kind,
    text,
    rotation: 0,
});

/** A wall's item: its box from its centre line, grown by half its thickness. */
export const wallItem = (
    id: string,
    part: WallPart,
    text = '',
): PlanItem<WallPart> => ({
    ...base(id, 'wall', text),
    ...wallBox(part),
    plan: part,
});

/** The box a room's name is written in: 120 × 40, its middle where the name goes. */
export const ROOM_LABEL = { width: 120, height: 40 };

export const roomItem = (
    id: string,
    at: Point,
    text: string,
    part: RoomPart,
): PlanItem<RoomPart> => ({
    ...base(id, 'room', text),
    x: round(at.x - ROOM_LABEL.width / 2),
    y: round(at.y - ROOM_LABEL.height / 2),
    width: ROOM_LABEL.width,
    height: ROOM_LABEL.height,
    plan: part,
});

/** A door's or a window's item: the box round its opening in its wall. */
export function openingItem(
    id: string,
    kind: 'door' | 'window',
    wall: WallPart,
    part: OpeningPart,
    text = '',
): PlanItem<OpeningPart> {
    const corners = openingBox(wall, part, 0);
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);

    return {
        ...base(id, kind, text),
        x: round(x),
        y: round(y),
        width: round(Math.max(...xs) - x),
        height: round(Math.max(...ys) - y),
        plan: part,
    };
}

/** A piece of furniture's or a stair's item: its box, top left and turn as the board keeps them. */
export const boxItem = <P extends FurniturePart | StairPart>(
    id: string,
    kind: 'furniture' | 'stair',
    topLeft: Point,
    width: number,
    height: number,
    rotation: number,
    text: string,
    part: P,
): PlanItem<P> => ({
    ...base(id, kind, text),
    x: round(topLeft.x),
    y: round(topLeft.y),
    width: round(width),
    height: round(height),
    rotation: round(((rotation % 360) + 360) % 360, 3),
    plan: part,
});

// ------------------------------------------------------------- Words to kinds

const DOOR_STYLES: DoorStyle[] = [
    'single',
    'double',
    'sliding',
    'double-sliding',
    'folding',
    'opening',
];
const WINDOW_STYLES: WindowStyle[] = [
    'casement',
    'double-casement',
    'sliding',
    'fixed',
    'awning',
];

export const isDoorStyle = (style: string): style is DoorStyle =>
    (DOOR_STYLES as string[]).includes(style);
export const isWindowStyle = (style: string): style is WindowStyle =>
    (WINDOW_STYLES as string[]).includes(style);

const FINISHES: Finish[] = [
    'paint',
    'plaster',
    'brick',
    'concrete',
    'wood',
    'tile',
    'marble',
    'carpet',
    'vinyl',
    'stone',
];

/** A finish named in a file, if it is one of ours ("Tile", "timber floor" → wood). */
export function finishOf(word: string | null | undefined): Finish | null {
    const said = (word ?? '').toLowerCase();

    if (!said) {
        return null;
    }

    const exact = FINISHES.find((finish) => said === finish);

    if (exact) {
        return exact;
    }

    if (/timber|parquet|laminate|oak|teak/.test(said)) {
        return 'wood';
    }

    if (/ceramic|porcelain/.test(said)) {
        return 'tile';
    }

    return FINISHES.find((finish) => said.includes(finish)) ?? null;
}

const USES: [RoomUse, RegExp][] = [
    ['bathroom', /bath|shower|\bbad\b|ห้องน้ำ/],
    ['toilet', /toilet|\bwc\b|lavatory|restroom|powder/],
    ['bedroom', /bed|schlaf|kinder|ห้องนอน/],
    ['kitchen', /kitchen|küche|kueche|pantry|ครัว/],
    ['dining', /dining|\bess|ห้องอาหาร/],
    ['living', /living|lounge|family|wohn|ห้องนั่งเล่น|ห้องรับแขก/],
    ['office', /office|study|work|büro|buero|ห้องทำงาน/],
    ['garage', /garage|carport|parking|โรงรถ|ที่จอดรถ/],
    ['laundry', /laundry|utility|wasch|ซักล้าง/],
    ['storage', /stor|closet|abstell|lager|ห้องเก็บของ/],
    ['balcony', /balcon|terrace|veranda|patio|deck|loggia|ระเบียง/],
    ['hall', /hall|corridor|entr|foyer|lobby|flur|diele|ทางเดิน|โถง/],
];

const ROOM_USES: RoomUse[] = [
    'living',
    'bedroom',
    'kitchen',
    'dining',
    'bathroom',
    'toilet',
    'hall',
    'garage',
    'office',
    'laundry',
    'storage',
    'balcony',
    'other',
];

/** What a room is for: its own word if it is one of ours, else guessed from its name. */
export function useOf(
    type: string | null | undefined,
    name: string | null | undefined,
): RoomUse | undefined {
    const said = (type ?? '').toLowerCase();

    if ((ROOM_USES as string[]).includes(said)) {
        return said as RoomUse;
    }

    const words = `${said} ${(name ?? '').toLowerCase()}`;

    return USES.find(([, pattern]) => pattern.test(words))?.[0];
}

/** The floor a room has when the file doesn't say: tiles where it gets wet, wood where one sleeps. */
export function floorFor(use: RoomUse | undefined): Finish {
    switch (use) {
        case 'bedroom':
        case 'office':
            return 'wood';
        case 'garage':
            return 'concrete';
        default:
            return 'tile';
    }
}

// --------------------------------------------------------------- Furniture

/** A plain box: what a piece no catalogue piece is like goes in as. */
export const BOX_PIECE = 'box';

/**
 * The catalogue piece a file's piece is: by its id or label when the file
 * names one of ours, else by words in its name, else the nearest in size of
 * the same IFC class (within a third either way); else a plain box.
 */
export function matchPiece(
    name: string | null | undefined,
    size?: { width: number; depth: number },
    ifc?: Piece['ifc'],
): string {
    const said = (name ?? '').trim().toLowerCase();

    if (said) {
        const named = PIECES.find(
            (piece) => piece.id === said || piece.label.toLowerCase() === said,
        );

        if (named) {
            return named.id;
        }

        const words: [string, RegExp][] = [
            ['bed-king', /king|6\s*ft|180\s*x\s*200/],
            ['bed-single', /single bed|3(\.5)?\s*ft/],
            ['bed-queen', /bed|queen|double bed|bett|เตียง/],
            ['sofa-2', /sofa.*2|2.*seat|loveseat/],
            ['sofa-3', /sofa|couch|โซฟา/],
            ['armchair', /armchair|sessel/],
            ['coffee-table', /coffee/],
            ['office-chair', /office chair|desk chair|swivel/],
            ['desk', /desk|schreibtisch|โต๊ะทำงาน/],
            ['dining-6', /dining.*6|table.*6/],
            ['round-table', /round table/],
            ['dining-4', /dining|table|tisch|โต๊ะ/],
            ['chair', /chair|stuhl|เก้าอี้/],
            ['wardrobe', /wardrobe|closet|schrank|ตู้เสื้อผ้า/],
            ['bookshelf', /shelf|book|regal/],
            ['tv-unit', /\btv\b|television|media/],
            ['nightstand', /night|bedside/],
            ['dresser', /dresser|dressing/],
            ['toilet', /toilet|\bwc\b|pan|โถส้วม/],
            ['basin', /basin|lavatory|waschbecken|อ่างล้างหน้า/],
            ['bathtub', /bath|tub|wanne|อ่างอาบน้ำ/],
            ['shower', /shower|dusche|ฝักบัว/],
            ['sink', /sink|spüle/],
            ['stove', /stove|hob|cooker|herd|เตา/],
            ['fridge', /fridge|refrigerator|kühl|ตู้เย็น/],
            ['washer', /wash|laundry/],
            ['wall-cabinet', /wall cabinet|upper cabinet/],
            ['island', /island/],
            ['counter', /counter|kitchen|cabinet/],
            ['car', /\bcar\b|vehicle|รถ/],
            ['plant', /plant|tree|ต้นไม้/],
            ['rug', /rug|carpet/],
        ];
        const word = words.find(([, pattern]) => pattern.test(said));

        if (word) {
            return word[0];
        }
    }

    if (size && ifc) {
        let best: Piece | null = null;
        let off = Infinity;

        for (const piece of PIECES.filter((p) => p.ifc === ifc)) {
            // Either way round: a file's piece may be turned a quarter
            const one =
                Math.abs(piece.width - size.width) +
                Math.abs(piece.depth - size.depth);
            const other =
                Math.abs(piece.width - size.depth) +
                Math.abs(piece.depth - size.width);
            const by = Math.min(one, other) / (piece.width + piece.depth);

            if (by < off) {
                off = by;
                best = piece;
            }
        }

        if (best && off <= 1 / 3) {
            return best.id;
        }
    }

    return BOX_PIECE;
}

/** A piece's label, or a box's. */
export const pieceLabel = (id: string): string => pieceOf(id)?.label ?? 'Box';
