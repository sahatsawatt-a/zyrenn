// Parts drawn as they look, for building a circuit on a breadboard, are each
// kept as a record of their own (resources/parts, read by catalogue.ts):
// what is here is what more than one of them shares.
//
// A breadboard joins its holes in strips of five and along its rails; a part
// joins pins inside it too (an Uno's grounds, a button's legs). Both are
// `buses`. Where a part's leg sits on a hole is worked out from where they
// are (circuit/netlist.ts).

import LED from '../../../parts/bb_led/part.json';

/** 0.1 inch, the pitch of a breadboard's holes and a part's legs. */
export const PITCH = 20;

// An LED's colours, as its record has them (each a variant with the volts
// it drops), read here without the catalogue, which reads this file's users
const LED_COLOURS: Record<string, string> = Object.fromEntries(
    Object.entries(LED.variants as Record<string, { colour: string }>).map(
        ([name, variant]) => [name, variant.colour],
    ),
);

/** The colour an LED is, from its value ("red", "green"...). */
export const ledColour = (value: string): string => {
    const word = Object.keys(LED_COLOURS).find((name) =>
        value.toLowerCase().includes(name),
    );

    return LED_COLOURS[word ?? 'red'];
};
