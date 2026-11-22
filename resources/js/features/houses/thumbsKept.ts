// The catalogue pieces' pictures drawn so far (pieceThumbs), kept apart from
// the drawing: a floor plan's "Things" panel asks for one before three.js is
// loaded, and loads the drawing only for a piece not drawn yet.

/** Each piece's picture as a data URL, or null where none could be drawn. */
export const kept = new Map<string, string | null>();

/** Whether a piece's picture is drawn already. */
export const thumbKept = (id: string): string | null => kept.get(id) ?? null;
