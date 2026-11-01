import { written } from '@/features/boards/circuit/solve';
import type { Colour, Reading } from '@/features/lab/live/resistor';

// How the Live tab shows a resistor's reading: each band colour's swatch, the
// value in ohms, and the words for a reading.

export const SWATCH: Record<Colour, string> = {
    black: '#111111',
    brown: '#7b3f1d',
    red: '#d92323',
    orange: '#f07a12',
    yellow: '#f5d20c',
    green: '#1f9d45',
    blue: '#1f5fd9',
    violet: '#8a3fc7',
    gray: '#8c8c8c',
    white: '#ffffff',
    gold: '#c9a227',
    silver: '#c4c4c8',
};

export const ohms = (value: number) =>
    value < 1 ? `${Number(value.toPrecision(3))} Ω` : written(value, 'Ω');

export const said = (reading: Reading) =>
    `${ohms(reading.ohms)} ±${reading.within}%`;

/** A reading, told apart from another by its colours and which end it reads from. */
export const keyOf = (reading: Reading) =>
    `${reading.reversed}:${reading.colours.join('-')}`;
