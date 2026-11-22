// A small XML reader for the files homes come in (Sweet Home 3D's Home.xml):
// elements with their attributes and children, entities undone. It works the
// same in the page and under Node, which has no DOMParser; text between
// elements, comments, CDATA and the DOCTYPE are passed over.

export type XmlElement = {
    name: string;
    attributes: Record<string, string>;
    children: XmlElement[];
};

const ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
};

/** Text with its entities (&amp;, &#3585;, &#x0E01;) undone. */
export const unescapeXml = (text: string): string =>
    text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) =>
        name[0] === '#'
            ? String.fromCodePoint(
                  name[1].toLowerCase() === 'x'
                      ? parseInt(name.slice(2), 16)
                      : Number(name.slice(1)),
              )
            : (ENTITIES[name] ?? whole),
    );

/** Text made safe in an attribute. */
export const escapeXml = (text: string): string =>
    text
        .replace(
            /[<>&"]/g,
            (c) =>
                ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!,
        )
        .replace(/\n/g, '&#10;');

/** An XML document's root element. */
export function parseXml(text: string): XmlElement {
    const root: XmlElement = {
        name: '#document',
        attributes: {},
        children: [],
    };
    const stack = [root];
    const tag =
        /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^[>]|\[[\s\S]*?\])*>/g;

    for (const match of text.matchAll(tag)) {
        const [, closing, name, attributes, selfClosing] = match;

        if (!name) {
            continue;
        }

        if (closing) {
            if (stack.length > 1) {
                stack.pop();
            }

            continue;
        }

        const element: XmlElement = { name, attributes: {}, children: [] };

        for (const [, key, double, single] of (attributes ?? '').matchAll(
            /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
        )) {
            element.attributes[key] = unescapeXml(double ?? single ?? '');
        }

        stack[stack.length - 1].children.push(element);

        if (!selfClosing) {
            stack.push(element);
        }
    }

    const first = root.children[0];

    if (!first) {
        throw new Error('That isn’t an XML file.');
    }

    return first;
}
