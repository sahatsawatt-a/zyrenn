// Ends -- pins and named points -- gathered into nets as wires join them: a
// circuit read from text (parse.ts) and one drawn on a board (netlist.ts)
// both find their nets this way.

export function netsOf() {
    // Each end's way up to the end that names its net
    const parent = new Map<string, string>();

    /** The end naming this end's net; an end not seen before is its own. */
    const find = (node: string): string => {
        const up = parent.get(node) ?? node;

        if (up === node) {
            parent.set(node, node);

            return node;
        }

        const root = find(up);
        parent.set(node, root);

        return root;
    };

    /** A wire: its two ends are one net. */
    const join = (a: string, b: string) => parent.set(find(a), find(b));

    /** Every end seen, in the order first seen. */
    const allEnds = () => parent.keys();

    return { find, join, allEnds };
}
