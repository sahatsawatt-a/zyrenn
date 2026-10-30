// Each breadboard part as a 3D design (features/designs), to see what it looks
// like in the hand: kept with the part as its model.design (catalogue.ts),
// written as a design is, a part a line, at its real size in millimetres,
// sitting on z = 0 with its legs below. A resistor's bands and an LED's
// colour are its value's, as on the board. What is the same wherever it is
// used -- the Uno, the motor, an AA cell and its holder -- is one of the
// system's own designs (features/designs/system), used whole.
import { MODELLED, partModel } from './catalogue';
import { editedModel } from './edits';

/** A breadboard part's 3D design as kept with it, for its value. */
export const builtModelOf = (symbol: string, value: string): string | null =>
    partModel(symbol, value);

/**
 * A breadboard part's 3D design as a design's text, for its value: as an
 * admin changed it, else as kept; none for a part without one.
 */
export const modelOf = (symbol: string, value: string): string | null => {
    const built = builtModelOf(symbol, value);

    return editedModel(symbol, value, built) ?? built;
};

/** As many copies as a full breadboard's holes come to, and some. */
export const MODEL_COPIES = 1200;

export { MODELLED };
