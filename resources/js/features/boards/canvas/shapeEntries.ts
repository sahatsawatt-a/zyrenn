// What the tool bar along the bottom of the canvas offers (ShapeLibrary):
// the everyday tools either side of the shapes, and the shapes' flyout, a
// group for each kind of diagram -- the electrical symbols a group for each
// kind of part.
import { PARTS, headsFamily } from '@/features/circuits/catalogue';
import {
    ArrowUpRight,
    Circle,
    Cloud,
    Columns3,
    Database,
    Diamond,
    Eraser,
    FileText,
    Frame,
    Hexagon,
    MousePointer2,
    PenTool,
    Pencil,
    RectangleHorizontal,
    Shapes,
    Sigma,
    Square,
    Star,
    StickyNote,
    Triangle,
    Type,
} from '@lucide/vue';
import type { Component } from 'vue';
import { SYMBOL_GROUPS } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import type { Tool } from '@/features/boards/model/items';
import { SHAPE_GROUPS } from '@/features/boards/model/shapes';
import type { ShapeDef } from '@/features/boards/model/shapes';

// A shape has an icon and a key; one from the shape library, or an
// electrical symbol, is drawn as itself
export type Entry = {
    tool: Tool;
    icon?: Component;
    symbol?: SymbolDef;
    shape?: ShapeDef;
    label: string;
    key?: string;
};

// A set of shapes for one kind of diagram, kept to a single row until wanted
export type Fold =
    | 'UI kit'
    | 'Software'
    | 'Architecture'
    | 'Electrical'
    | 'Breadboard';

export type Group = { name: string; fold?: Fold; entries: Entry[] };

/** The library's shapes filed under a heading, as entries of the flyout. */
const fromLibrary = (name: string): Entry[] =>
    (SHAPE_GROUPS.find((group) => group.name === name)?.shapes ?? []).map(
        (shape) => ({ tool: shape.id, shape, label: shape.label }),
    );

export const titleOf = (entry: Entry) =>
    entry.key ? `${entry.label} (${entry.key})` : entry.label;

export const before: Entry[] = [
    { tool: 'select', icon: MousePointer2, label: 'Select', key: 'V' },
    { tool: 'sticky', icon: StickyNote, label: 'Sticky note', key: 'S' },
    { tool: 'text', icon: Type, label: 'Text', key: 'T' },
];

export const after: Entry[] = [
    { tool: 'arrow', icon: ArrowUpRight, label: 'Connector', key: 'A' },
    { tool: 'draw', icon: Pencil, label: 'Pencil', key: 'D' },
    {
        tool: 'eraser',
        icon: Eraser,
        label: 'Eraser: takes away pencil marks',
        key: 'X',
    },
    {
        tool: 'path',
        icon: PenTool,
        label: 'Vector pen: click for corners, drag for curves',
        key: 'L',
    },
    { tool: 'frame', icon: Frame, label: 'Frame', key: 'F' },
    { tool: 'math', icon: Sigma, label: 'Formula', key: 'E' },
];

// The electrical symbols, a group for each kind of part
const electrical = SYMBOL_GROUPS.map((group): Group => ({
    name: group.name,
    // Parts drawn as they look, for building on a breadboard, fold apart
    fold: group.name === 'Breadboard' ? 'Breadboard' : 'Electrical',
    // A family shown once, by its first -- one Battery, its type chosen
    // once it is placed (PartSettings)
    entries: group.symbols
        .filter((symbol) => headsFamily(symbol.id))
        .map((symbol): Entry => ({
            tool: `symbol:${symbol.id}`,
            symbol,
            label: PARTS[symbol.id]?.family?.name ?? symbol.label,
        })),
}));

export const groups: Group[] = [
    {
        name: 'Shapes',
        entries: [
            { tool: 'rect', icon: Square, label: 'Rectangle', key: 'R' },
            {
                tool: 'pill',
                icon: RectangleHorizontal,
                label: 'Pill',
                key: 'P',
            },
            { tool: 'ellipse', icon: Circle, label: 'Ellipse', key: 'O' },
            { tool: 'triangle', icon: Triangle, label: 'Triangle', key: 'G' },
            { tool: 'diamond', icon: Diamond, label: 'Decision', key: 'M' },
            { tool: 'hexagon', icon: Hexagon, label: 'Hexagon', key: 'H' },
            { tool: 'star', icon: Star, label: 'Star', key: 'K' },
            ...fromLibrary('Shapes'),
        ],
    },
    {
        name: 'Flowchart',
        entries: [
            { tool: 'cylinder', icon: Database, label: 'Database', key: 'B' },
            { tool: 'parallelogram', icon: Shapes, label: 'Data', key: 'I' },
            { tool: 'document', icon: FileText, label: 'Document', key: 'U' },
            { tool: 'process', icon: Columns3, label: 'Process', key: 'N' },
            { tool: 'cloud', icon: Cloud, label: 'Cloud', key: 'C' },
            ...fromLibrary('Flowchart'),
        ],
    },
    { name: 'UI kit', fold: 'UI kit', entries: fromLibrary('UI kit') },
    { name: 'Software', fold: 'Software', entries: fromLibrary('Software') },
    {
        name: 'Architecture',
        fold: 'Architecture',
        entries: fromLibrary('Architecture'),
    },
    ...electrical,
];

export const shapes = groups.flatMap((group) => group.entries);
