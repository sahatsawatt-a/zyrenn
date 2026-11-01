import { STICKY_COLOURS, makeItem } from '../model/items';
import type { Item } from '../model/items';

// What a board opens with when it is given nothing (the demo), and a heap of
// sticky notes to try a big board with.

/** The sample board: two frames, a title, three notes and a box. */
export const sampleItems = (): Item[] => {
    const frameOne = makeItem('frame', 0, 0);
    frameOne.text = 'What we shipped';

    const frameTwo = makeItem('frame', 1120, 0);
    frameTwo.text = 'What is next';

    const title = makeItem('text', 60, 60);
    title.text = 'Zyrenn, this quarter';
    title.fontSize = 44;
    title.width = 640;
    title.height = 60;

    const notes: Item[] = ['Notes', 'Drive', 'MCP tools'].map(
        (label, index) => {
            const sticky = makeItem('sticky', 80 + index * 220, 200);
            sticky.text = label;
            sticky.fill = STICKY_COLOURS[index];

            return sticky;
        },
    );

    const heading = makeItem('text', 1180, 60);
    heading.text = 'Next up';
    heading.fontSize = 44;
    heading.width = 400;
    heading.height = 60;

    const box = makeItem('rect', 1180, 200);
    box.width = 420;
    box.height = 180;

    const boxLabel = makeItem('text', 1210, 250);
    boxLabel.text = 'Pick a canvas library';
    boxLabel.fontSize = 24;

    return [frameOne, frameTwo, title, ...notes, heading, box, boxLabel];
};

/** `count` sticky notes in rows of twenty, numbered on from `start`. */
export const manyStickies = (start: number, count: number): Item[] =>
    Array.from({ length: count }, (_, index) => {
        const sticky = makeItem(
            'sticky',
            -1400 + (index % 20) * 200,
            700 + Math.floor(index / 20) * 200,
        );
        sticky.text = `Note ${start + index}`;

        return sticky;
    });
