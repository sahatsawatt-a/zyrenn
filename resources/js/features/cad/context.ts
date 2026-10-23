import { inject, provide, ref } from 'vue';
import type { InjectionKey, Ref } from 'vue';
import type { Item } from '@/features/boards/model/items';

// A board made for drawing parts to laser-cut (kind = cad): what sheet they
// are cut from, and how a board's drawing reads in millimetres. Ten of the
// board's units make a millimetre, so a tenth of a millimetre is the finest
// step and the board's smallest shape (12 units) is 1.2 mm.

export type CadSettings = {
    /** The sheet, in millimetres. */
    width: number;
    height: number;
    thickness: number;
    material: string;
    /** What the beam burns away, in millimetres: allowed for on the way out. */
    kerf: number;
};

export const UNITS_PER_MM = 10;

/** Board units as millimetres, to a tenth. */
export const mm = (units: number) =>
    Math.round((units / UNITS_PER_MM) * 10) / 10;

/** Millimetres as board units. */
export const units = (millimetres: number) => millimetres * UNITS_PER_MM;

/** What the laser does along an outline, in the colours its software reads. */
export type LaserOp = 'cut' | 'score' | 'engrave';

export const LASER: Record<
    LaserOp,
    { label: string; stroke: string; fill: string }
> = {
    cut: { label: 'Cut', stroke: '#ff0000', fill: 'transparent' },
    score: { label: 'Score', stroke: '#0000ff', fill: 'transparent' },
    engrave: { label: 'Engrave', stroke: 'transparent', fill: '#000000' },
};

/** What the laser does with an item: as set, or as its colours say. */
export function laserOf(item: Item): LaserOp {
    if (item.laser) {
        return item.laser;
    }

    const stroke = (item.stroke ?? '').toLowerCase();
    const filled = item.fill && item.fill !== 'transparent';

    if (stroke === LASER.score.stroke) {
        return 'score';
    }

    if (filled && (!stroke || stroke === 'transparent')) {
        return 'engrave';
    }

    return 'cut';
}

/** The sheets offered for a new drawing, in millimetres. */
export const SHEETS = [
    { label: '300 × 200 (small cutter)', width: 300, height: 200 },
    { label: '400 × 300', width: 400, height: 300 },
    { label: '600 × 400', width: 600, height: 400 },
    { label: 'A4, 297 × 210', width: 297, height: 210 },
    { label: 'A3, 420 × 297', width: 420, height: 297 },
];

const KEY: InjectionKey<Ref<CadSettings | null>> = Symbol('cad');

/** Said by the board's canvas: drawn as a CAD board, or not (null). */
export const provideCad = (settings: Ref<CadSettings | null>) =>
    provide(KEY, settings);

/** Heard anywhere in the board: its sheet and kerf, or null on a board. */
export const useCad = (): Ref<CadSettings | null> => inject(KEY, ref(null));
