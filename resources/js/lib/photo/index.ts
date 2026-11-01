// The photo editor's arithmetic: what an edit is, how the crop box moves and
// turns with the picture, and how the edited picture is drawn. An edit is
// applied in one order -- turn, then flip, then straighten, then the areas
// hidden, then crop, then light and colour, then the marks drawn over it,
// then the shape cut out, then the key under it -- and the crop, the hidden
// areas and the marks are in fractions of the turned picture, so they hold
// at any size.
//
// edit.ts holds what an edit is and how it turns, flips and crops;
// marks.ts the marks and their key; pixels.ts the hidden areas and the
// light put into the pixels; render.ts how it is drawn and saved.

export * from './edit';
export * from './marks';
export * from './pixels';
export * from './render';
