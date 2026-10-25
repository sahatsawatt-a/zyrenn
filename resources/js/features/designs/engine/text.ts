// Words as outlines, for a design's text part: a bold sans-serif (KaTeX's,
// already shipped with the app for formulas), read by opentype.js when a
// design first has text in it. Latin letters, digits and signs; a letter the
// font doesn't have is left out.
import { onThisPage } from '@/lib/onThisPage';

type Command =
    | { type: 'M' | 'L'; x: number; y: number }
    | { type: 'Q'; x1: number; y1: number; x: number; y: number }
    | {
          type: 'C';
          x1: number;
          y1: number;
          x2: number;
          y2: number;
          x: number;
          y: number;
      }
    | { type: 'Z' };

type Font = {
    getPath: (
        text: string,
        x: number,
        y: number,
        size: number,
    ) => { commands: Command[] };
};

let font: Promise<Font> | null = null;

const loadFont = (): Promise<Font> => {
    font ??= (async () => {
        const [{ parse }, { default: url }] = await Promise.all([
            import('opentype.js') as Promise<{
                parse: (bytes: ArrayBuffer) => Font;
            }>,
            import('katex/dist/fonts/KaTeX_SansSerif-Bold.ttf?url'),
        ]);

        // On the page's own address: the renderer draws text for MCP too
        return parse(await (await fetch(onThisPage(url))).arrayBuffer());
    })();

    font.catch(() => (font = null));

    return font;
};

/** Steps a curve is cut into, at most. */
const STEPS = 8;

/**
 * How far a curve's straight steps may stray from it, against the letters'
 * height: a small label needs few, and each is triangles to build and draw.
 */
const STRAY = 0.01;

/**
 * Steps enough for a curve that bends `bend` (how far its middle point is
 * off the line between its ends, roughly) to stray no more than `stray`.
 */
const stepsFor = (bend: number, stray: number) =>
    Math.min(STEPS, Math.max(1, Math.ceil(Math.sqrt(bend / stray))));

/**
 * The outlines of `text`, `size` high from the foot of a capital to its top,
 * centred on 0, 0 with y up: every closed line, for an even-odd fill.
 */
export async function textOutlines(
    text: string,
    size: number,
): Promise<[number, number][][]> {
    const { commands } = (await loadFont()).getPath(text, 0, 0, size / 0.7);
    const stray = size * STRAY;
    const outlines: [number, number][][] = [];
    let current: [number, number][] = [];
    let last: [number, number] = [0, 0];

    const to = (x: number, y: number) => {
        last = [x, -y];
        current.push(last);
    };

    for (const command of commands) {
        if (command.type === 'M') {
            if (current.length > 2) {
                outlines.push(current);
            }
            current = [];
            to(command.x, command.y);
        } else if (command.type === 'L') {
            to(command.x, command.y);
        } else if (command.type === 'Q') {
            const [x0, y0] = [last[0], -last[1]];
            const steps = stepsFor(
                Math.hypot(
                    x0 - 2 * command.x1 + command.x,
                    y0 - 2 * command.y1 + command.y,
                ) / 4,
                stray,
            );

            for (let i = 1; i <= steps; i++) {
                const t = i / steps;
                const u = 1 - t;
                to(
                    u * u * x0 + 2 * u * t * command.x1 + t * t * command.x,
                    u * u * y0 + 2 * u * t * command.y1 + t * t * command.y,
                );
            }
        } else if (command.type === 'C') {
            const [x0, y0] = [last[0], -last[1]];
            const steps = stepsFor(
                (3 / 4) *
                    Math.max(
                        Math.hypot(
                            x0 - 2 * command.x1 + command.x2,
                            y0 - 2 * command.y1 + command.y2,
                        ),
                        Math.hypot(
                            command.x1 - 2 * command.x2 + command.x,
                            command.y1 - 2 * command.y2 + command.y,
                        ),
                    ),
                stray,
            );

            for (let i = 1; i <= steps; i++) {
                const t = i / steps;
                const u = 1 - t;
                to(
                    u ** 3 * x0 +
                        3 * u * u * t * command.x1 +
                        3 * u * t * t * command.x2 +
                        t ** 3 * command.x,
                    u ** 3 * y0 +
                        3 * u * u * t * command.y1 +
                        3 * u * t * t * command.y2 +
                        t ** 3 * command.y,
                );
            }
        } else if (current.length > 2) {
            outlines.push(current);
            current = [];
        }
    }

    if (current.length > 2) {
        outlines.push(current);
    }

    // Centred where the words are
    const all = outlines.flat();
    const middle = (axis: 0 | 1) =>
        (Math.min(...all.map((p) => p[axis])) +
            Math.max(...all.map((p) => p[axis]))) /
        2;
    const [cx, cy] = all.length ? [middle(0), middle(1)] : [0, 0];

    return outlines.map((outline) =>
        outline.map(([x, y]) => [x - cx, y - cy] as [number, number]),
    );
}
