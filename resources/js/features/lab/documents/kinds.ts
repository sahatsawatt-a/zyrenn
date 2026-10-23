import type { DocMethod, DocScores, RegionKind } from '@/features/lab/api';

// Each kind of region keeps one colour on every card, in this order -- the
// legend lists them so -- whichever method found it (#86)
export const KINDS: { kind: RegionKind; label: string; color: string }[] = [
    { kind: 'title', label: 'Title', color: '#7c3aed' },
    { kind: 'text', label: 'Text', color: '#2563eb' },
    { kind: 'list', label: 'List', color: '#0891b2' },
    { kind: 'table', label: 'Table', color: '#16a34a' },
    { kind: 'figure', label: 'Figure', color: '#d97706' },
    { kind: 'formula', label: 'Formula', color: '#db2777' },
    { kind: 'caption', label: 'Caption', color: '#65a30d' },
    { kind: 'form', label: 'Form', color: '#dc2626' },
    { kind: 'header', label: 'Header', color: '#64748b' },
    { kind: 'footer', label: 'Footer', color: '#94a3b8' },
];

export const colorOf = (kind: RegionKind) =>
    KINDS.find((k) => k.kind === kind)?.color ?? '#64748b';

/** How each score reads, and which way is better. */
export const MEASURES: {
    key: keyof Omit<DocScores, 'error'>;
    label: string;
    about: string;
    higher: boolean;
}[] = [
    {
        key: 'cer',
        label: 'Text errors',
        about: 'Characters wrong against the page’s text, in reading order',
        higher: false,
    },
    {
        key: 'cer_spaced',
        label: 'With spaces',
        about: 'Text errors again, where words are split by spaces counted: a word broken by a space, or two run together',
        higher: false,
    },
    {
        key: 'found',
        label: 'Found',
        about: 'How much of the answer is in what it read (handwriting, forms, receipts)',
        higher: true,
    },
    {
        key: 'regions',
        label: 'Regions',
        about: 'Boxes found, by kind, against the marked ones (F1)',
        higher: true,
    },
    {
        key: 'order',
        label: 'Order',
        about: 'Regions read in the marked order (1 is the same)',
        higher: true,
    },
    {
        key: 'table_cells',
        label: 'Table cells',
        about: 'A table’s cells read right (F1)',
        higher: true,
    },
    {
        key: 'table_shape',
        label: 'Table rows',
        about: 'Tables with as many rows as the real one',
        higher: true,
    },
];

/** A method's name with its variant: "Tesseract · psm3". */
export const methodLabel = (m: Pick<DocMethod, 'name' | 'variant'>) =>
    m.variant ? `${m.name} · ${m.variant}` : m.name;

export const percent = (v: number | null | undefined) =>
    v === null || v === undefined ? '–' : `${(v * 100).toFixed(1)}%`;

export const seconds = (ms: number | null | undefined) =>
    ms === null || ms === undefined
        ? '–'
        : ms < 1000
          ? `${Math.round(ms)} ms`
          : `${(ms / 1000).toFixed(1)} s`;
