import type { Articulation } from './perform';
import type { Note } from './song';

// What a tap on a note or a step changes, besides putting it there or taking it
// away: how loud, how likely, how it is played. A tap goes round the choices, so it
// works on a phone as it does with a mouse.

export type TapDoes = 'hit' | 'loud' | 'chance' | 'art';

export const TAP_CHANGES: { value: TapDoes; label: string }[] = [
    { value: 'hit', label: 'Put or remove' },
    { value: 'loud', label: 'Change loudness' },
    { value: 'chance', label: 'Change chance' },
    { value: 'art', label: 'Change how it’s played' },
];

const LOUD = [1, 0.8, 0.5, 0.25];
const CHANCES = [1, 0.75, 0.5, 0.25];
const ARTS: (Articulation | undefined)[] = [
    undefined,
    'staccato',
    'legato',
    'accent',
    'ghost',
];

/** The next after `now` in `from`, or the first when it isn't among them. */
const nextOf = <T>(from: T[], now: T): T =>
    from[(from.indexOf(now) + 1) % from.length];

/** A note changed by a tap. */
export function changeByTap(note: Note, does: TapDoes): void {
    if (does === 'loud') {
        const nearest = LOUD.reduce((best, one) =>
            Math.abs(one - note.v) < Math.abs(best - note.v) ? one : best,
        );

        note.v = nextOf(LOUD, nearest);
    } else if (does === 'chance') {
        const chance = nextOf(CHANCES, note.chance ?? 1);

        if (chance === 1) {
            delete note.chance;
        } else {
            note.chance = chance;
        }
    } else if (does === 'art') {
        const art = nextOf(ARTS, note.art);

        if (art) {
            note.art = art;
        } else {
            delete note.art;
        }
    }
}
