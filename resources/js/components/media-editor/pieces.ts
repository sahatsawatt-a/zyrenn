import { held } from '@/lib/mediaEdit';
import type { Piece } from '@/lib/mediaEdit';

// The video editor's pieces worked on at the playhead: which piece it is in,
// that piece cut in two there, and its start or end set there.

/** Where the playhead is in the piece under it, in that piece's own video. */
export function inPiece(
    pieces: Piece[],
    time: number,
): { at: number; offset: number } {
    let start = 0;

    for (const [at, one] of pieces.entries()) {
        if (time < start + held(pieces, at) || at === pieces.length - 1) {
            return { at, offset: Math.max(0, time - start) * one.speed };
        }

        start += held(pieces, at);
    }

    return { at: 0, offset: 0 };
}

/** The piece under the playhead cut in two there: the second piece's place, or null if the playhead is too near its ends. */
export function splitAt(pieces: Piece[], time: number): number | null {
    const { at, offset } = inPiece(pieces, time);
    const one = pieces[at];

    // A title card isn't cut in two: its length is set in the Cut tool
    if (one.card) {
        return null;
    }

    const cut = Math.round((one.from + offset) * 1000) / 1000;

    if (cut - one.from < 0.1 || one.to - cut < 0.1) {
        return null;
    }

    // Its transition is into the next piece, so it stays with the second half
    const { transition: _, ...before } = one;
    pieces.splice(at, 1, { ...before, to: cut }, { ...one, from: cut });

    return at + 1;
}

/** Where the piece under the playhead starts or ends, set to the playhead: that piece's place. */
export function setHereAt(
    pieces: Piece[],
    time: number,
    end: 'from' | 'to',
): number {
    const { at, offset } = inPiece(pieces, time);
    const one = pieces[at];
    const here = Math.round((one.from + offset) * 1000) / 1000;

    if (end === 'from' && here < one.to - 0.1) {
        one.from = here;
    } else if (end === 'to' && here > one.from + 0.1) {
        one.to = here;
    }

    return at;
}
