import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import { createLowlight } from 'lowlight';

// The languages code in a note is coloured in (CodeBlockView offers them).
// Fetched only when a note has code to colour: see codeColours
const lowlight = createLowlight({
    bash,
    css,
    html: xml,
    javascript,
    json,
    markdown,
    php,
    python,
    rust,
    sql,
    typescript,
});

type Coloured = ReturnType<typeof lowlight.highlight>['children'][number];

/** A run of characters drawn in a colour: from, to, and its classes. */
export type Colour = [from: number, to: number, classes: string];

/** The colours of some code, in order: by its language, or the one it looks like. */
export function coloursOf(language: string, code: string): Colour[] {
    const colours: Colour[] = [];
    let at = 0;

    const read = (nodes: Coloured[], classes: string[]) => {
        for (const node of nodes) {
            if (node.type === 'element') {
                const own = node.properties.className;
                read(
                    node.children,
                    Array.isArray(own)
                        ? [...classes, ...own.map(String)]
                        : classes,
                );
            } else if (node.type === 'text') {
                const from = at;
                at += node.value.length;

                if (classes.length) {
                    colours.push([from, at, classes.join(' ')]);
                }
            }
        }
    };

    read(
        (lowlight.registered(language)
            ? lowlight.highlight(language, code)
            : lowlight.highlightAuto(code)
        ).children,
        [],
    );

    return colours;
}
