<script setup lang="ts">
import { ExternalLink } from '@lucide/vue';
import { useResizeObserver } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { sheetPicture } from '../lib/api';
import {
    colIndex,
    colName,
    editTextOf,
    linkOf,
    mergesOf,
    nameOf,
    parseTsv,
    placeOf,
    rangeOf,
    toTsv,
    parseAt,
} from '../lib/grid';
import type { At } from '../lib/grid';
import type { Cell, Edit, Look, SheetRows } from '../lib/types';
import type { Flash, Remote } from '../lib/useSheet';
import type { FunctionDoc } from '../lib/functions';
import {
    autoCloseFormula,
    parseFormulaState,
    suggestContextFormula,
} from '../lib/functions';
import { colourFor } from '@/lib/live';

// A sheet's cells as Excel shows them: letters across, numbers down, each
// cell's text in its look, merges spanning, frozen rows and columns kept in
// view, pictures where they sit. Chosen by click, drag, Shift and the arrow
// keys; typed into where it may be changed (Enter, Tab, F2, a double click,
// or just typing), cleared with Delete, copied and pasted as spreadsheets
// copy (tab-separated). Focus lives in one input at the chosen cell, so
// typing in Thai (an input method) starts in the cell like any key.

const props = defineProps<{
    sheet: SheetRows;
    styles: Look[];
    editable: boolean;
    // Formulas shown in the cells instead of what they give
    formulas: boolean;
    fileRef: string;
    // Which bytes the file has now: its pictures' addresses change with it
    version: string;
    // Others with it open: where they are, and cells they just changed
    remotes?: Remote[];
    flashes?: Flash[];
    // Every row read: blank rows below are offered to type in
    allRead: boolean;
}>();

const emit = defineEmits<{
    edit: [
        ops: Edit[],
        undo: Edit[],
        typed: { row: number; col: number; text: string }[],
    ];
    more: [];
    link: [url: string];
}>();

const anchor = defineModel<At>('anchor', { required: true });
const focus = defineModel<At>('focus', { required: true });
const draft = defineModel<string>('draft', { required: true });

/** A text colour dark enough to vanish on the dark page: #rgb or #rrggbb. */
const nearBlack = (colour: string): boolean => {
    const hex = colour.replace('#', '');
    const full =
        hex.length === 3
            ? Array.from(hex, (one) => one + one).join('')
            : hex.slice(0, 6);

    if (!/^[0-9a-f]{6}$/i.test(full)) {
        return false;
    }

    const [r, g, b] = [0, 2, 4].map(
        (at) => parseInt(full.slice(at, at + 2), 16) / 255,
    );

    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.2;
};
const editing = defineModel<boolean>('editing', { required: true });

const HEAD = 24;
const NUMBERS = 44;

// Typed to start ("enter"): an arrow key ends it and moves; F2 or a double
// click ("edit"): arrows move the caret
const mode = ref<'enter' | 'edit'>('enter');

const rows = computed(() => {
    const read = props.sheet.grid.length;

    return props.editable && props.allRead
        ? Math.max(read + 30, 50)
        : Math.max(read, 1);
});
const cols = computed(() =>
    props.editable
        ? Math.max(props.sheet.cols + 5, 26)
        : Math.max(props.sheet.cols, 1),
);
const rowList = computed(() =>
    Array.from({ length: rows.value }, (_, i) => i + 1),
);
const colList = computed(() =>
    Array.from({ length: cols.value }, (_, i) => i + 1),
);

const hiddenRows = computed(() => new Set(props.sheet.hidden_rows));
const hiddenCols = computed(() => new Set(props.sheet.hidden_cols));
// A column or row being dragged to a new size: shown so until the server has it
const sizing = ref<{
    cols: Record<number, number>;
    rows: Record<number, number>;
}>({ cols: {}, rows: {} });
watch(
    () => props.sheet,
    () => (sizing.value = { cols: {}, rows: {} }),
);
const widthOf = (col: number) =>
    hiddenCols.value.has(col)
        ? 0
        : (sizing.value.cols[col] ??
          props.sheet.widths[col] ??
          props.sheet.width);
// A row whose height the file doesn't fix is as tall as its biggest font, as
// Excel opens it: words that spill past their cell are drawn over the cells
// beside them, so they can't make the row grow themselves (or they reach
// into the rows below)
const fittedHeights = computed(() => {
    const fitted: Record<number, number> = {};

    props.sheet.grid.forEach((cells, at) => {
        let biggest = 0;

        for (const cell of cells ?? []) {
            if (cell && cell.v !== '') {
                biggest = Math.max(biggest, lookOf(cell).pt ?? 0);
            }
        }

        if (biggest) {
            // As cellStyle draws a size: 11pt is 13px
            const tall = Math.round((biggest / 11) * 13 * 1.35);

            if (tall > props.sheet.height) {
                fitted[at + 1] = tall;
            }
        }
    });

    return fitted;
});

const heightOf = (row: number) =>
    sizing.value.rows[row] ??
    props.sheet.heights[row] ??
    fittedHeights.value[row] ??
    props.sheet.height;
const merges = computed(() => mergesOf(props.sheet.merges));

const cellOf = (row: number, col: number): Cell | null =>
    props.sheet.grid[row - 1]?.[col - 1] ?? null;
const lookOf = (cell: Cell | null): Look =>
    cell?.s !== undefined ? (props.styles[cell.s] ?? {}) : {};

const frozenRows = computed(() => props.sheet.freeze?.rows ?? 0);
const frozenCols = computed(() => props.sheet.freeze?.cols ?? 0);
// Where each frozen row and column sticks
const rowTops = computed(() => {
    const tops: number[] = [];
    let top = HEAD;

    for (let row = 1; row <= frozenRows.value; row++) {
        tops[row] = top;
        top += heightOf(row);
    }

    return tops;
});
const colLefts = computed(() => {
    const lefts: number[] = [];
    let left = NUMBERS;

    for (let col = 1; col <= frozenCols.value; col++) {
        lefts[col] = left;
        left += widthOf(col);
    }

    return lefts;
});

function cellStyle(row: number, col: number, cell: Cell | null) {
    const look = lookOf(cell);
    const right = cell?.t === 'n' || cell?.t === 'd';
    const middle = cell?.t === 'b' || cell?.t === 'e';
    const frozen = row <= frozenRows.value || col <= frozenCols.value;

    return {
        height: `${heightOf(row)}px`,
        maxWidth: `${widthOf(col)}px`,
        fontWeight: look.b ? 700 : undefined,
        fontStyle: look.i ? 'italic' : undefined,
        textDecoration:
            [look.u ? 'underline' : '', look.x ? 'line-through' : '']
                .filter(Boolean)
                .join(' ') || undefined,
        // A file's own colours are kept, but on the dark page near-black words
        // with no fill of their own would vanish: they take the page's ink
        // there (--sheet-ink is set in dark mode only), never in the file.
        // A cell with a light fill of its own keeps dark words on either page
        color:
            look.c && !look.bg && nearBlack(look.c)
                ? `var(--sheet-ink, ${look.c})`
                : (look.c ??
                  (look.bg && !nearBlack(look.bg) ? '#171717' : undefined)),
        backgroundColor: look.bg ?? (frozen ? 'var(--sheet-paper)' : undefined),
        fontSize: look.pt ? `${(look.pt / 11) * 13}px` : undefined,
        textAlign:
            look.h ??
            (props.formulas && cell?.f
                ? 'left'
                : right
                  ? 'right'
                  : middle
                    ? 'center'
                    : 'left'),
        whiteSpace: look.w ? 'pre-wrap' : 'pre',
        borderTop: look.bdt ? '1px solid var(--sheet-rule)' : undefined,
        borderBottom: look.bdb ? '1px solid var(--sheet-rule)' : undefined,
        borderLeft: look.bdl ? '1px solid var(--sheet-rule)' : undefined,
        borderRight: look.bdr ? '1px solid var(--sheet-rule)' : undefined,
        position: frozen ? ('sticky' as const) : undefined,
        top: row <= frozenRows.value ? `${rowTops.value[row]}px` : undefined,
        left: col <= frozenCols.value ? `${colLefts.value[col]}px` : undefined,
        zIndex: frozen
            ? row <= frozenRows.value && col <= frozenCols.value
                ? 4
                : 3
            : undefined,
    };
}

// Text spills into the empty cells to its right, as in Excel, up to the
// first that has something: how wide it may be then, or null when it doesn't
/**
 * Words spilling past their cell over the empty ones beside it: as wide as
 * they may go and, when their own cell has a light fill, dark over the fill
 * and in the page's ink past it -- on the dark page, dark words would vanish
 * there. (On a light page --sheet-ink is unset: dark all the way.)
 */
function spillStyle(row: number, col: number, cell: Cell | null) {
    const width = spillWidth(row, col, cell);

    if (!width) {
        return undefined;
    }

    const look = lookOf(cell);
    const ink = look.c ?? '#171717';

    if (!look.bg || nearBlack(look.bg) || !nearBlack(ink)) {
        return { width: `${width}px` };
    }

    // The words start 4px into the cell (left-1)
    const edge = Math.max(0, widthOf(col) - 4);

    return {
        width: `${width}px`,
        color: 'transparent',
        backgroundImage: `linear-gradient(to right, ${ink} ${edge}px, var(--sheet-ink, ${ink}) ${edge}px)`,
        backgroundClip: 'text',
        WebkitBackgroundClip: 'text',
    };
}

function spillWidth(
    row: number,
    col: number,
    cell: Cell | null,
): number | null {
    const look = lookOf(cell);

    if (
        !cell ||
        cell.v === '' ||
        look.w ||
        cell.t ||
        (look.h && look.h !== 'left')
    ) {
        return null;
    }

    let width = widthOf(col);

    for (let next = col + 1; next <= cols.value && width < 2000; next++) {
        const there = cellOf(row, next);
        const key = `${row}:${next}`;

        if (
            (there && there.v !== '') ||
            merges.value.covered.has(key) ||
            merges.value.spans.has(key)
        ) {
            break;
        }

        width += widthOf(next);
    }

    return width > widthOf(col) ? width - 8 : null;
}

const shownText = (cell: Cell | null) =>
    cell ? (props.formulas && cell.f ? cell.f : cell.v) : '';

// ------------------------------------------------------------- Choosing

const top = computed(() => ({
    row: Math.min(anchor.value.row, focus.value.row),
    col: Math.min(anchor.value.col, focus.value.col),
}));
const end = computed(() => ({
    row: Math.max(anchor.value.row, focus.value.row),
    col: Math.max(anchor.value.col, focus.value.col),
}));
const chosen = (row: number, col: number) =>
    row >= top.value.row &&
    row <= end.value.row &&
    col >= top.value.col &&
    col <= end.value.col;
const isFocus = (row: number, col: number) =>
    row === focus.value.row && col === focus.value.col;

const scroller = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
let dragging = false;
let draggingRef = false;

// Formula cell/range point-and-click reference
const formulaPointing = ref<{
    startAt: At;
    currentAt: At;
    prefix: string;
    suffix: string;
} | null>(null);

const formulaRefBox = computed(() => {
    if (!formulaPointing.value) return null;
    return boxOf(
        formulaPointing.value.startAt,
        formulaPointing.value.currentAt,
    );
});

function choose(at: At, extend = false): void {
    if (editing.value) commit();

    chosenPicture.value = null;

    focus.value = at;

    if (!extend) anchor.value = at;
}

function down(event: PointerEvent, row: number, col: number): void {
    if (event.button !== 0) return;

    // Point-and-click cell/range reference while writing a formula
    if (editing.value && draft.value.startsWith('=')) {
        const isSelf = row === focus.value.row && col === focus.value.col;
        if (!isSelf) {
            const cur = cellCursor.value || draft.value.length;
            const before = draft.value.slice(0, cur);
            const isRefDelimiter = /[=(,+\-*/^&:]\s*$/.test(before);

            if (formulaPointing.value || isRefDelimiter) {
                event.preventDefault();
                if (!formulaPointing.value) {
                    formulaPointing.value = {
                        startAt: { row, col },
                        currentAt: { row, col },
                        prefix: before,
                        suffix: draft.value.slice(cur),
                    };
                } else {
                    formulaPointing.value.startAt = { row, col };
                    formulaPointing.value.currentAt = { row, col };
                }

                const refStr = nameOf({ row, col });
                draft.value =
                    formulaPointing.value.prefix +
                    refStr +
                    formulaPointing.value.suffix;
                const newCur =
                    formulaPointing.value.prefix.length + refStr.length;
                cellCursor.value = newCur;
                if (input.value) {
                    input.value.value = draft.value;
                    input.value.setSelectionRange(newCur, newCur);
                }
                draggingRef = true;
                return;
            }
        }
    }

    // Ctrl/⌘ on a cell with a link follows it, as in Excel and Google Sheets;
    // a plain click only chooses the cell, and its link shows under it
    const link = linkOf(cellOf(row, col));

    if (link && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
        event.preventDefault();
        emit('link', link);
    }

    // The page's own mousedown would take the focus back from the cell's input
    if (event.pointerType === 'mouse') event.preventDefault();

    choose({ row, col }, event.shiftKey);
    dragging = event.pointerType === 'mouse';
    focusInput();
}

function over(row: number, col: number): void {
    if (draggingRef && formulaPointing.value) {
        formulaPointing.value.currentAt = { row, col };
        const refStr = rangeOf(
            formulaPointing.value.startAt,
            formulaPointing.value.currentAt,
        );
        draft.value =
            formulaPointing.value.prefix +
            refStr +
            formulaPointing.value.suffix;
        const newCur = formulaPointing.value.prefix.length + refStr.length;
        cellCursor.value = newCur;
        if (input.value) {
            input.value.value = draft.value;
            input.value.setSelectionRange(newCur, newCur);
        }
        return;
    }

    if (dragging) focus.value = { row, col };
}

const up = () => {
    dragging = false;
    draggingRef = false;
};

/** A whole column chosen by its letter, or as far as it with Shift. */
function pickColumn(col: number, event: MouseEvent): void {
    if (editing.value) commit();

    if (!event.shiftKey) anchor.value = { row: 1, col };

    focus.value = { row: rows.value, col };
    focusInput();
}

/** A whole row chosen by its number, or as far as it with Shift. */
function pickRow(row: number, event: MouseEvent): void {
    if (editing.value) commit();

    if (!event.shiftKey) anchor.value = { row, col: 1 };

    focus.value = { row, col: cols.value };
    focusInput();
}

/** The chosen cell's link, shown under it as Google Sheets does: opened from there. */
const chosenLink = computed(() =>
    editing.value ? null : linkOf(cellOf(focus.value.row, focus.value.col)),
);
const chipStyle = computed(() => {
    const top = Number.parseFloat(editStyle.value.top ?? '0');
    const tall = Number.parseFloat(editStyle.value.height ?? '0');

    return { left: editStyle.value.left, top: `${top + tall + 2}px` };
});

/** The link box pressed: a place in this book is gone to, a page opens in a new tab. */
function openChosen(event: MouseEvent): void {
    const url = chosenLink.value;

    if (url && placeOf(url)) {
        event.preventDefault();
        emit('link', url);
    }
}

function move(rowBy: number, colBy: number, extend: boolean): void {
    const from = focus.value;
    const at = {
        row: Math.min(Math.max(1, from.row + rowBy), rows.value),
        col: Math.min(Math.max(1, from.col + colBy), cols.value),
    };

    choose(at, extend);
    void nextTick(show);
}

/** The focused cell scrolled into view, past the frozen rows and columns. */
function show(): void {
    const cell = scroller.value?.querySelector<HTMLElement>(
        `[data-at="${focus.value.row}:${focus.value.col}"]`,
    );

    cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// Near the end of what has been read: read more
function scrolled(): void {
    const box = scroller.value;

    if (box && box.scrollTop + box.clientHeight > box.scrollHeight - 400) {
        emit('more');
    }
}

// ------------------------------------------------------------ Typing in

const editStyle = ref<Record<string, string>>({});

// Inline formula helper: track cursor in the cell input, parse formula state
const cellCursor = ref(0);
const selectedSuggestIndex = ref(0);

const contextFormula = computed(() => {
    if (!editing.value || draft.value !== '=') return null;
    return suggestContextFormula(
        (r, c) => cellOf(r, c),
        focus.value.row,
        focus.value.col,
        colName,
    );
});

const cellFormulaState = computed(() => {
    if (!editing.value || !draft.value.startsWith('=')) return null;
    return parseFormulaState(
        draft.value,
        cellCursor.value,
        contextFormula.value,
    );
});

// Inline ghost text suggestion right inside the active cell
const ghostText = computed(() => {
    if (!editing.value || !draft.value.startsWith('=')) return '';

    if (
        draft.value === '=' &&
        cellFormulaState.value?.mode === 'suggest' &&
        cellFormulaState.value.contextSuggestion
    ) {
        return cellFormulaState.value.contextSuggestion.label;
    }

    if (
        cellFormulaState.value?.mode === 'suggest' &&
        cellFormulaState.value.query
    ) {
        const topItem =
            cellFormulaState.value.items[selectedSuggestIndex.value] ??
            cellFormulaState.value.items[0];
        if (topItem && topItem.name.startsWith(cellFormulaState.value.query)) {
            const remainder = topItem.name.slice(
                cellFormulaState.value.query.length,
            );
            return remainder ? `${remainder}()` : '()';
        }
    }

    return '';
});

// Auto-expand the cell input horizontally to accommodate long formulas and ghost text
const cellInputWidth = computed(() => {
    const cell = scroller.value?.querySelector<HTMLElement>(
        `[data-at="${focus.value.row}:${focus.value.col}"]`,
    );
    const cellWidth = cell ? cell.offsetWidth : 80;
    const charCount =
        draft.value.length +
        (ghostText.value.length ? ghostText.value.length + 6 : 0);
    const needed = Math.max(cellWidth, charCount * 8 + 24);
    return Math.min(needed, 600);
});

// Smart positioning for the floating helper attached to the active cell
const cellFxPosition = computed(() => {
    const topNum = Number.parseFloat(editStyle.value.top ?? '0');
    const leftNum = Number.parseFloat(editStyle.value.left ?? '0');
    const heightNum = Number.parseFloat(editStyle.value.height ?? '0');

    const scrollerHeight = scroller.value?.clientHeight ?? 600;
    const scrollTop = scroller.value?.scrollTop ?? 0;
    const cellBottomRel = topNum + heightNum - scrollTop;

    const showAbove = cellBottomRel > scrollerHeight - 200 && topNum > 200;

    return {
        left: `${Math.max(NUMBERS, leftNum)}px`,
        top: showAbove ? `${topNum - 200}px` : `${topNum + heightNum + 4}px`,
    };
});

// Color palette for formula cell references on the grid (Google Sheets / Excel style)
const formulaColorPalette = [
    '#d97706', // amber-600
    '#7c3aed', // violet-600
    '#059669', // emerald-600
    '#db2777', // pink-600
    '#0284c7', // sky-600
    '#ea580c', // orange-600
];

const formulaActiveRefs = computed(() => {
    if (!editing.value || !draft.value.startsWith('=')) return [];
    const text = draft.value;
    const re =
        /(?:^|[^A-Za-z0-9_$])(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)(?=[^A-Za-z0-9_$]|$)/g;
    const refs: {
        key: string;
        box: Record<string, string>;
        color: string;
    }[] = [];
    let match: RegExpExecArray | null;
    let colorIdx = 0;

    while ((match = re.exec(text)) !== null) {
        const token = match[1].replace(/\$/g, '');
        if (token.includes(':')) {
            const [aStr, bStr] = token.split(':');
            const a = parseAt(aStr);
            const b = parseAt(bStr);
            if (a && b) {
                const box = boxOf(a, b);
                if (box) {
                    refs.push({
                        key: `${token}:${colorIdx}`,
                        box,
                        color: formulaColorPalette[
                            colorIdx % formulaColorPalette.length
                        ],
                    });
                    colorIdx++;
                }
            }
        } else {
            const at = parseAt(token);
            if (at) {
                const box = boxOf(at, at);
                if (box) {
                    refs.push({
                        key: `${token}:${colorIdx}`,
                        box,
                        color: formulaColorPalette[
                            colorIdx % formulaColorPalette.length
                        ],
                    });
                    colorIdx++;
                }
            }
        }
    }
    return refs;
});

watch([draft, cellCursor], () => {
    selectedSuggestIndex.value = 0;
});

function acceptContextSuggestion(formula: string): void {
    draft.value = formula;
    cellCursor.value = formula.length;
    nextTick(() => {
        if (input.value) {
            input.value.value = formula;
            input.value.setSelectionRange(formula.length, formula.length);
        }
    });
}

// When an inline suggestion is picked: insert the function name + open paren
function pickInlineFn(fn: FunctionDoc): void {
    const current = draft.value;
    const cursor = cellCursor.value || current.length;
    const before = current.slice(0, cursor);
    const m = /([A-Za-z0-9_]+)$/.exec(before);
    if (m && before.startsWith('=')) {
        const from = m.index;
        const text =
            current.slice(0, from) + fn.name + '(' + current.slice(cursor);
        draft.value = text;
        const newCur = from + fn.name.length + 1;
        cellCursor.value = newCur;
        nextTick(() => {
            if (input.value) {
                input.value.value = text;
                input.value.setSelectionRange(newCur, newCur);
            }
        });
    } else if (before === '=') {
        const text = `=${fn.name}(` + current.slice(cursor);
        draft.value = text;
        const newCur = fn.name.length + 2;
        cellCursor.value = newCur;
        nextTick(() => {
            if (input.value) {
                input.value.value = text;
                input.value.setSelectionRange(newCur, newCur);
            }
        });
    } else {
        // No partial prefix: insert full call
        const rng = rangeOf(top.value, end.value);
        const cell = nameOf(focus.value);
        const text = fn.defaultCall
            ? fn.defaultCall(rng, cell)
            : `=${fn.name}()`;
        draft.value = text;
        const paren = text.indexOf('(');
        const newCur =
            paren >= 0 && text.endsWith('()') ? paren + 1 : text.length;
        cellCursor.value = newCur;
        nextTick(() => {
            if (input.value) {
                input.value.value = text;
                input.value.setSelectionRange(newCur, newCur);
            }
        });
    }
}

function placeInput(): void {
    const cell = scroller.value?.querySelector<HTMLElement>(
        `[data-at="${focus.value.row}:${focus.value.col}"]`,
    );

    if (!cell) return;

    editStyle.value = {
        left: `${cell.offsetLeft}px`,
        top: `${cell.offsetTop}px`,
        minWidth: `${Math.max(cell.offsetWidth, 40)}px`,
        height: `${cell.offsetHeight}px`,
    };
}

watch([focus, editing, () => props.sheet], () => void nextTick(placeInput), {
    deep: true,
});

function focusInput(): void {
    void nextTick(() => input.value?.focus({ preventScroll: true }));
}

/** Starts typing into the focused cell: what it holds, or `text` in its place. */
function start(text?: string, how: 'enter' | 'edit' = 'edit'): void {
    if (!props.editable) return;

    mode.value = how;
    draft.value = text ?? editTextOf(cellOf(focus.value.row, focus.value.col));
    editing.value = true;
    placeInput();
    focusInput();
}

/** What was typed, saved into the focused cell. */
function commit(): void {
    if (!editing.value) return;

    formulaPointing.value = null;
    draggingRef = false;
    editing.value = false;
    const at = focus.value;
    const before = editTextOf(cellOf(at.row, at.col));
    const text = draft.value.startsWith('=')
        ? autoCloseFormula(draft.value)
        : draft.value;

    if (text !== before) {
        emit(
            'edit',
            [{ op: 'set', sheet: -1, cell: nameOf(at), value: text }],
            [{ op: 'set', sheet: -1, cell: nameOf(at), value: before }],
            [{ row: at.row, col: at.col, text }],
        );
    }
}

function cancel(): void {
    formulaPointing.value = null;
    draggingRef = false;
    editing.value = false;
    draft.value = '';
}

function typed(): void {
    if (!props.editable) return;

    formulaPointing.value = null;

    // A key that wrote into the input while only chosen: typing has started.
    // (A model set here reads its old value until the parent has it: not read back.)
    if (!editing.value) {
        mode.value = 'enter';
        editing.value = true;
        placeInput();
    }

    draft.value = input.value?.value ?? '';
    cellCursor.value = input.value?.selectionStart ?? draft.value.length;
}

function key(event: KeyboardEvent): void {
    if (event.isComposing) return;

    // A picture chosen: Delete takes it away, Escape or an arrow lets it go
    if (chosenPicture.value !== null) {
        if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            emit(
                'edit',
                [
                    {
                        op: 'picture',
                        sheet: -1,
                        n: chosenPicture.value,
                        remove: true,
                    },
                ],
                [],
                [],
            );
            chosenPicture.value = null;

            return;
        }

        chosenPicture.value = null;

        if (event.key === 'Escape') return;
    }

    const command = event.ctrlKey || event.metaKey;

    if (editing.value) {
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
            formulaPointing.value = null;
        }

        const state = cellFormulaState.value;

        if (state?.mode === 'suggest' && state.items.length > 0) {
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                selectedSuggestIndex.value =
                    (selectedSuggestIndex.value + 1) % state.items.length;
                return;
            }
            if (event.key === 'ArrowUp') {
                event.preventDefault();
                selectedSuggestIndex.value =
                    (selectedSuggestIndex.value - 1 + state.items.length) %
                    state.items.length;
                return;
            }
        }

        if (event.key === 'Enter' && !event.altKey) {
            event.preventDefault();
            commit();
            move(event.shiftKey ? -1 : 1, 0, false);
        } else if (event.key === 'Tab') {
            if (state?.mode === 'suggest') {
                if (state.contextSuggestion && draft.value === '=') {
                    event.preventDefault();
                    acceptContextSuggestion(state.contextSuggestion.formula);
                    return;
                }
                if (state.items.length > 0) {
                    event.preventDefault();
                    pickInlineFn(
                        state.items[selectedSuggestIndex.value] ??
                            state.items[0],
                    );
                    return;
                }
            }
            event.preventDefault();
            commit();
            move(0, event.shiftKey ? -1 : 1, false);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            cancel();
        } else if (mode.value === 'enter' && event.key.startsWith('Arrow')) {
            event.preventDefault();
            commit();
            arrow(event.key, false);
        }

        return;
    }

    if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        arrow(event.key, event.shiftKey);
    } else if (event.key === 'Enter') {
        event.preventDefault();
        move(event.shiftKey ? -1 : 1, 0, false);
    } else if (event.key === 'Tab') {
        event.preventDefault();
        move(0, event.shiftKey ? -1 : 1, false);
    } else if (event.key === 'F2') {
        event.preventDefault();
        start();
    } else if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        props.editable
    ) {
        event.preventDefault();
        clear();
    } else if (command && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        anchor.value = { row: 1, col: 1 };
        focus.value = { row: rows.value, col: cols.value };
    } else if (props.editable && event.key.length === 1 && !command) {
        // A key that writes: typing starts, the key written by the input itself
        mode.value = 'enter';
        draft.value = '';
        editing.value = true;

        if (input.value) input.value.value = '';

        placeInput();
    }
}

function arrow(name: string, extend: boolean): void {
    const [rowBy, colBy] = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
    }[name] ?? [0, 0];

    move(rowBy, colBy, extend);
}

/** Everything chosen emptied. */
function clear(): void {
    const range = rangeOf(top.value, end.value);
    const before: (string | null)[][] = [];
    const typedCells: { row: number; col: number; text: string }[] = [];

    for (let row = top.value.row; row <= end.value.row; row++) {
        const line: (string | null)[] = [];

        for (let col = top.value.col; col <= end.value.col; col++) {
            line.push(editTextOf(cellOf(row, col)));
            typedCells.push({ row, col, text: '' });
        }

        before.push(line);
    }

    emit(
        'edit',
        [{ op: 'clear', sheet: -1, range }],
        [{ op: 'set', sheet: -1, cell: nameOf(top.value), values: before }],
        typedCells,
    );
}

// --------------------------------------------------------- The clipboard

function copy(event: ClipboardEvent): void {
    if (editing.value) return;

    event.preventDefault();
    const lines: string[][] = [];

    for (let row = top.value.row; row <= end.value.row; row++) {
        const line: string[] = [];

        for (let col = top.value.col; col <= end.value.col; col++) {
            line.push(cellOf(row, col)?.v ?? '');
        }

        lines.push(line);
    }

    event.clipboardData?.setData('text/plain', toTsv(lines));
}

function paste(event: ClipboardEvent): void {
    if (editing.value || !props.editable) return;

    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') ?? '';

    if (text === '') return;

    const values = parseTsv(text);
    const at = top.value;
    const before = values.map((line, r) =>
        line.map((_, c) => editTextOf(cellOf(at.row + r, at.col + c))),
    );

    emit(
        'edit',
        [{ op: 'set', sheet: -1, cell: nameOf(at), values }],
        [{ op: 'set', sheet: -1, cell: nameOf(at), values: before }],
        values.flatMap((line, r) =>
            line.map((value, c) => ({
                row: at.row + r,
                col: at.col + c,
                text: value,
            })),
        ),
    );
    focus.value = {
        row: at.row + values.length - 1,
        col: at.col + Math.max(...values.map((l) => l.length)) - 1,
    };
    anchor.value = at;
}

// ------------------------------------------------------------- Pictures

// Where each column starts and each row begins, measured from the table as
// drawn (wrapped text, resized and hidden rows and columns included): what
// pictures sit by, as Excel keeps them by their cells
const table = ref<HTMLTableElement | null>(null);
const layout = ref<{ cols: number[]; rows: number[] }>({ cols: [], rows: [] });

function measure(): void {
    const drawn = table.value;

    if (!drawn) return;

    const cols: number[] = [];
    const rowsAt: number[] = [];

    drawn.querySelectorAll<HTMLElement>('th[data-col]').forEach((th) => {
        cols[Number(th.dataset.col)] = th.offsetLeft;
    });
    drawn.querySelectorAll<HTMLElement>('tr[data-row]').forEach((tr) => {
        rowsAt[Number(tr.dataset.row)] = tr.offsetTop;
    });
    cols[cols.length] = drawn.offsetWidth;
    rowsAt[rowsAt.length] = drawn.offsetHeight;
    layout.value = { cols, rows: rowsAt };
}

useResizeObserver(table, measure);
watch([() => props.sheet, sizing], () => void nextTick(measure), {
    deep: true,
});

const cellAt = (name: string) => {
    const found = /^([A-Z]+)(\d+)$/.exec(name);

    return found ? { col: colIndex(found[1]), row: Number(found[2]) } : null;
};
const leftOf = (col: number) => layout.value.cols[col] ?? null;
const topOf = (row: number) => layout.value.rows[row] ?? null;

/** The cell a point is in, and how far into it: where a picture moved to now sits. */
function cellUnder(
    left: number,
    top: number,
): { at: string; x: number; y: number } {
    let col = 1;
    let row = 1;

    while (leftOf(col + 1) !== null && (leftOf(col + 1) as number) <= left)
        col++;
    while (topOf(row + 1) !== null && (topOf(row + 1) as number) <= top) row++;

    return {
        at: nameOf({ row, col }),
        x: Math.max(0, Math.round(left - (leftOf(col) ?? 0))),
        y: Math.max(0, Math.round(top - (topOf(row) ?? 0))),
    };
}

// A picture being moved or sized: shown so until the server has it
const dragged = ref<{
    n: number;
    left: number;
    top: number;
    w: number;
    h: number;
} | null>(null);
watch(
    () => props.sheet,
    () => (dragged.value = null),
);
const chosenPicture = ref<number | null>(null);

const pictures = computed(() =>
    props.sheet.pictures
        .filter((picture) => picture.file)
        .map((picture) => {
            const from = cellAt(picture.at);
            const to = picture.to ? cellAt(picture.to) : null;
            const fromLeft = from ? leftOf(from.col) : null;
            const fromTop = from ? topOf(from.row) : null;
            const left = (fromLeft ?? 0) + picture.x;
            const top = (fromTop ?? 0) + picture.y;
            // One that grows with its cells reaches its bottom right cell
            const toLeft = to ? leftOf(to.col) : null;
            const toTop = to ? topOf(to.row) : null;
            const w =
                toLeft !== null && to
                    ? toLeft + (picture.x2 ?? 0) - left
                    : picture.w;
            const h =
                toTop !== null && to
                    ? toTop + (picture.y2 ?? 0) - top
                    : picture.h;
            const now =
                dragged.value?.n === picture.n
                    ? dragged.value
                    : {
                          left,
                          top,
                          w: w > 4 ? w : picture.w,
                          h: h > 4 ? h : picture.h,
                      };

            return {
                ...picture,
                src: sheetPicture(
                    props.fileRef,
                    picture.file as string,
                    props.version,
                ),
                box: now,
                style: {
                    left: `${now.left}px`,
                    top: `${now.top}px`,
                    width: `${now.w}px`,
                    height: `${now.h}px`,
                },
                // Below the rows read so far: shown once they are
                shown: fromLeft !== null && fromTop !== null,
            };
        }),
);

/** A picture pressed: chosen, then moved by dragging it, or sized by its corner, keeping its shape. */
function grabPicture(
    event: PointerEvent,
    picture: (typeof pictures.value)[number],
    corner: boolean,
): void {
    if (!props.editable || event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();

    if (editing.value) commit();

    chosenPicture.value = picture.n;
    focusInput();
    const start = { ...picture.box };
    const [x0, y0] = [event.clientX, event.clientY];
    let moved = false;

    const follow = (move: PointerEvent) => {
        const [dx, dy] = [move.clientX - x0, move.clientY - y0];
        // A press that wanders a little is a click, not a move
        moved ||= Math.abs(dx) > 4 || Math.abs(dy) > 4;

        if (!moved) return;

        if (corner) {
            const w = Math.max(16, start.w + dx);
            dragged.value = {
                n: picture.n,
                left: start.left,
                top: start.top,
                w,
                h: Math.round((w * start.h) / start.w),
            };
        } else {
            dragged.value = {
                n: picture.n,
                left: Math.max(NUMBERS, start.left + dx),
                top: Math.max(HEAD, start.top + dy),
                w: start.w,
                h: start.h,
            };
        }
    };
    const done = () => {
        window.removeEventListener('pointermove', follow);
        window.removeEventListener('pointerup', done);

        if (!moved || !dragged.value) {
            dragged.value = null;

            return;
        }

        const now = dragged.value;
        // Kept by the cells it covers as shown here, its top left and its
        // bottom right: Excel puts it over the same cells
        const corner2 = cellUnder(now.left + now.w, now.top + now.h);
        emit(
            'edit',
            [
                {
                    op: 'picture',
                    sheet: -1,
                    n: picture.n,
                    ...cellUnder(now.left, now.top),
                    w: Math.round(now.w),
                    h: Math.round(now.h),
                    to: corner2.at,
                    x2: corner2.x,
                    y2: corner2.y,
                },
            ],
            // Undone, it is put back exactly as the file had it
            [
                {
                    op: 'picture',
                    sheet: -1,
                    n: picture.n,
                    at: picture.at,
                    x: picture.x,
                    y: picture.y,
                    w: picture.w,
                    h: picture.h,
                    ...(picture.to
                        ? { to: picture.to, x2: picture.x2, y2: picture.y2 }
                        : {}),
                },
            ],
            [],
        );
    };

    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', done);
}

// ------------------------------------------------- Columns and rows sized

/** A column's or row's edge dragged: its new size shown as it goes, saved when let go. */
function startSizing(
    event: PointerEvent,
    which: 'col' | 'row',
    at: number,
): void {
    if (!props.editable || event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();
    const before = which === 'col' ? widthOf(at) : heightOf(at);
    const custom =
        which === 'col' ? props.sheet.widths[at] : props.sheet.heights[at];
    const from = which === 'col' ? event.clientX : event.clientY;
    let size = before;

    const follow = (move: PointerEvent) => {
        size = Math.max(
            which === 'col' ? 8 : 6,
            Math.round(
                before + (which === 'col' ? move.clientX : move.clientY) - from,
            ),
        );
        sizing.value = {
            ...sizing.value,
            [which === 'col' ? 'cols' : 'rows']: {
                ...sizing.value[which === 'col' ? 'cols' : 'rows'],
                [at]: size,
            },
        };
    };
    const done = () => {
        window.removeEventListener('pointermove', follow);
        window.removeEventListener('pointerup', done);

        if (size !== before) resize(which, at, size, custom ?? null);
    };

    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', done);
}

function resize(
    which: 'col' | 'row',
    at: number,
    px: number | null,
    was: number | null,
): void {
    emit(
        'edit',
        which === 'col'
            ? [{ op: 'width', sheet: -1, at: colName(at), px }]
            : [{ op: 'height', sheet: -1, at, px }],
        which === 'col'
            ? [{ op: 'width', sheet: -1, at: colName(at), px: was }]
            : [{ op: 'height', sheet: -1, at, px: was }],
        [],
    );
}

/** A column's edge double-clicked: as wide as its widest words; a row's: its usual height. */
function fit(which: 'col' | 'row', at: number): void {
    if (!props.editable) return;

    if (which === 'row') {
        resize('row', at, null, props.sheet.heights[at] ?? null);

        return;
    }

    let widest = 0;

    table.value
        ?.querySelectorAll<HTMLTableCellElement>(`td[data-at$=":${at}"]`)
        .forEach((td) => {
            // The words' own width, whatever box they are drawn in; a merged
            // cell spans others and says nothing of this column
            const words = td.querySelector<HTMLElement>('[data-words]');

            if (!words || td.colSpan > 1) return;

            const range = document.createRange();
            range.selectNodeContents(words);
            widest = Math.max(widest, range.getBoundingClientRect().width + 12);
        });

    if (widest > 0)
        resize(
            'col',
            at,
            Math.min(1000, Math.max(24, Math.ceil(widest))),
            props.sheet.widths[at] ?? null,
        );
}

// ------------------------------------------- Others working on it here

/** A range of cells as a box over the grid, by the cells as drawn. */
function boxOf(a: At, b: At): Record<string, string> | null {
    const [r1, r2] = [Math.min(a.row, b.row), Math.max(a.row, b.row)];
    const [c1, c2] = [Math.min(a.col, b.col), Math.max(a.col, b.col)];
    const [left, top] = [leftOf(c1), topOf(r1)];
    const right = leftOf(c2 + 1) ?? (left !== null ? left + widthOf(c2) : null);
    const bottom = topOf(r2 + 1) ?? (top !== null ? top + heightOf(r2) : null);

    if (left === null || top === null || right === null || bottom === null)
        return null;

    return {
        left: `${left}px`,
        top: `${top}px`,
        width: `${right - left}px`,
        height: `${bottom - top}px`,
    };
}

// Each other person's chosen cells, in their colour, on the sheet shown
const others = computed(() =>
    (props.remotes ?? [])
        .filter((one) => one.sheet === props.sheet.name)
        .map((one) => ({
            ...one,
            colour: colourFor(one.id),
            box: boxOf(one.anchor, one.focus),
        }))
        .filter((one) => one.box !== null),
);

// Cells someone else just changed: a moment of their colour
const flashed = computed(() =>
    (props.flashes ?? [])
        .filter((one) => one.sheet === props.sheet.name)
        .flatMap((one) =>
            one.cells.slice(0, 200).flatMap((name) => {
                const at = parseAt(name);
                const box = at ? boxOf(at, at) : null;

                return box
                    ? [
                          {
                              key: `${one.key}:${name}`,
                              box,
                              colour:
                                  one.via === 'claude'
                                      ? '#7c3aed'
                                      : colourFor(one.id ?? 0),
                          },
                      ]
                    : [];
            }),
        ),
);

defineExpose({
    start,
    commit,
    cancel,
    focus: focusInput,
    rangeChosen: () => rangeOf(top.value, end.value),
});
</script>

<template>
    <div
        ref="scroller"
        class="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-white text-[13px] text-neutral-900 select-none [--sheet-paper:#ffffff] [--sheet-rule:#171717] dark:bg-neutral-950 dark:text-neutral-100 dark:[--sheet-ink:#f5f5f5] dark:[--sheet-paper:#0a0a0a] dark:[--sheet-rule:#d4d4d4]"
        data-test="sheet-grid"
        @scroll.passive="scrolled"
        @pointerup="up"
        @pointerleave="up"
    >
        <div class="relative w-max">
            <table
                ref="table"
                class="border-separate border-spacing-0"
                style="table-layout: fixed"
            >
                <colgroup>
                    <col :style="{ width: `${NUMBERS}px` }" />
                    <col
                        v-for="col in colList"
                        :key="col"
                        :style="
                            hiddenCols.has(col)
                                ? { width: '0px', visibility: 'collapse' }
                                : { width: `${widthOf(col)}px` }
                        "
                    />
                </colgroup>
                <thead>
                    <tr :style="{ height: `${HEAD}px` }">
                        <th
                            class="sticky top-0 left-0 z-[6] border-r border-b border-neutral-300 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900"
                        />
                        <th
                            v-for="col in colList"
                            :key="col"
                            class="sticky top-0 z-[5] cursor-pointer overflow-hidden border-r border-b border-neutral-300 bg-neutral-100 px-1 text-center text-xs font-normal text-neutral-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400"
                            :class="{
                                'bg-sky-100 text-sky-900':
                                    col >= top.col && col <= end.col,
                            }"
                            :style="
                                hiddenCols.has(col)
                                    ? { visibility: 'collapse' }
                                    : undefined
                            "
                            :data-col="col"
                            @pointerdown.prevent="pickColumn(col, $event)"
                        >
                            <!-- Its right edge dragged: as wide as wanted; double-clicked: as its words -->
                            <span
                                v-if="editable"
                                class="absolute top-0 right-0 z-[1] h-full w-1.5 cursor-col-resize hover:bg-sky-500/60"
                                data-test="sheet-col-edge"
                                @pointerdown="startSizing($event, 'col', col)"
                                @dblclick.stop="fit('col', col)"
                            />
                            {{ colName(col) }}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="row in rowList"
                        :key="row"
                        :data-row="row"
                        :style="
                            hiddenRows.has(row)
                                ? { visibility: 'collapse' }
                                : { height: `${heightOf(row)}px` }
                        "
                    >
                        <th
                            class="sticky left-0 z-[3] cursor-pointer border-r border-b border-neutral-300 bg-neutral-100 px-1 text-right text-xs font-normal text-neutral-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400"
                            :class="{
                                'bg-sky-100 text-sky-900':
                                    row >= top.row && row <= end.row,
                            }"
                            :style="
                                row <= frozenRows
                                    ? { top: `${rowTops[row]}px`, zIndex: 5 }
                                    : undefined
                            "
                            @pointerdown.prevent="pickRow(row, $event)"
                        >
                            {{ row }}
                            <!-- Its bottom edge dragged: as tall as wanted; double-clicked: its usual height -->
                            <span
                                v-if="editable"
                                class="absolute bottom-0 left-0 z-[1] h-1.5 w-full cursor-row-resize hover:bg-sky-500/60"
                                data-test="sheet-row-edge"
                                @pointerdown="startSizing($event, 'row', row)"
                                @dblclick.stop="fit('row', row)"
                            />
                        </th>
                        <template v-for="col in colList" :key="col">
                            <td
                                v-if="!merges.covered.has(`${row}:${col}`)"
                                :data-at="`${row}:${col}`"
                                :rowspan="
                                    merges.spans.get(`${row}:${col}`)?.rows
                                "
                                :colspan="
                                    merges.spans.get(`${row}:${col}`)?.cols
                                "
                                class="relative border-r border-b border-neutral-200 px-1 leading-tight dark:border-neutral-800"
                                :class="[
                                    spillWidth(row, col, cellOf(row, col))
                                        ? 'overflow-visible'
                                        : 'overflow-hidden',
                                    chosen(row, col) && !isFocus(row, col)
                                        ? 'bg-sky-100/70! dark:bg-sky-900/60!'
                                        : '',
                                    isFocus(row, col)
                                        ? 'z-[2] outline-2 -outline-offset-2 outline-sky-600'
                                        : '',
                                    merges.spans.has(`${row}:${col}`)
                                        ? 'align-middle'
                                        : 'align-bottom',
                                ]"
                                :style="cellStyle(row, col, cellOf(row, col))"
                                @pointerdown="down($event, row, col)"
                                @pointerenter="over(row, col)"
                                @dblclick="start(undefined, 'edit')"
                            >
                                <span
                                    v-if="cellOf(row, col)?.c"
                                    class="absolute top-0 right-0 size-0 border-t-[6px] border-l-[6px] border-t-red-500 border-l-transparent"
                                    aria-hidden="true"
                                />
                                <!-- Spilling: drawn over the empty cells beside it, no further -->
                                <span
                                    data-words
                                    :class="
                                        spillWidth(row, col, cellOf(row, col))
                                            ? 'pointer-events-none absolute bottom-0.5 left-1 z-[1] overflow-hidden'
                                            : 'contents'
                                    "
                                    :style="
                                        spillStyle(row, col, cellOf(row, col))
                                    "
                                >
                                    <!-- Drawn as a link; opened from the box under the chosen cell, or with Ctrl/⌘ -->
                                    <span
                                        v-if="
                                            linkOf(cellOf(row, col)) &&
                                            !(formulas && cellOf(row, col)?.f)
                                        "
                                        class="text-blue-700 underline"
                                        data-link
                                        >{{ shownText(cellOf(row, col)) }}</span
                                    >
                                    <template v-else>{{
                                        shownText(cellOf(row, col))
                                    }}</template>
                                </span>
                            </td>
                        </template>
                    </tr>
                </tbody>
            </table>

            <div
                v-for="picture in pictures.filter((one) => one.shown)"
                :key="`${version}:${picture.file}`"
                class="absolute z-[2]"
                :class="[
                    editable ? 'cursor-move' : 'pointer-events-none',
                    chosenPicture === picture.n
                        ? 'outline-2 outline-offset-1 outline-sky-600'
                        : '',
                ]"
                :style="picture.style"
                data-test="sheet-picture"
                :data-n="picture.n"
                @pointerdown="grabPicture($event, picture, false)"
            >
                <img
                    :src="picture.src"
                    :alt="picture.name"
                    class="pointer-events-none size-full max-w-none object-fill"
                    loading="lazy"
                    draggable="false"
                />
                <!-- Its corner: sized, keeping its shape -->
                <span
                    v-if="editable && chosenPicture === picture.n"
                    class="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-sky-600"
                    data-test="sheet-picture-corner"
                    @pointerdown="grabPicture($event, picture, true)"
                />
            </div>

            <!-- Cells someone else just changed -->
            <div
                v-for="one in flashed"
                :key="one.key"
                class="sheet-flash pointer-events-none absolute z-[3]"
                :style="{ ...one.box, backgroundColor: one.colour }"
                data-test="sheet-flash"
            />
            <!-- Where the others are, and who is typing where -->
            <div
                v-for="one in others"
                :key="one.id"
                class="pointer-events-none absolute z-[4] border-2"
                :class="one.typing ? 'border-dashed' : ''"
                :style="{ ...one.box, borderColor: one.colour }"
                data-test="sheet-remote"
                :data-name="one.name"
            >
                <span
                    class="absolute -top-4 -left-0.5 rounded-t px-1 text-[10px] leading-4 whitespace-nowrap text-white"
                    :style="{ backgroundColor: one.colour }"
                    >{{ one.name }}{{ one.typing ? ' · typing…' : '' }}</span
                >
            </div>

            <a
                v-if="chosenLink"
                :href="chosenLink"
                target="_blank"
                rel="noopener noreferrer"
                class="absolute z-[8] flex max-w-80 items-center gap-1.5 rounded-md border bg-white px-2 py-1 text-xs text-blue-700 shadow-md hover:underline"
                :style="chipStyle"
                data-test="sheet-link-chip"
                @pointerdown.stop
                @click="openChosen"
            >
                <ExternalLink class="size-3.5 shrink-0" />
                <span class="truncate">{{ chosenLink }}</span>
            </a>

            <!-- Cell references highlighted on the grid in matching colors (Google Sheets & Excel style) -->
            <div
                v-for="refItem in formulaActiveRefs"
                :key="refItem.key"
                class="pointer-events-none absolute z-[6] border-2 border-dashed transition-all"
                :style="{
                    ...refItem.box,
                    borderColor: refItem.color,
                    backgroundColor: `${refItem.color}15`,
                }"
                data-test="sheet-formula-ref-highlight"
            />

            <!-- Point-and-click active reference box while dragging -->
            <div
                v-if="formulaRefBox"
                class="pointer-events-none absolute z-[8] border-2 border-dashed border-amber-500 bg-amber-400/10 shadow-xs transition-all"
                :style="formulaRefBox"
                data-test="sheet-formula-ref-box"
            />

            <!-- The active cell editor: auto-expanding box with inline ghost text on the cell -->
            <div
                class="absolute z-[7] flex items-center overflow-visible"
                :class="
                    editing
                        ? 'bg-white shadow-md outline-2 -outline-offset-2 outline-sky-600 dark:bg-neutral-900'
                        : 'pointer-events-none opacity-0'
                "
                :style="{
                    left: editStyle.left,
                    top: editStyle.top,
                    minWidth: editStyle.minWidth,
                    width: editing ? `${cellInputWidth}px` : editStyle.minWidth,
                    height: editStyle.height,
                }"
            >
                <input
                    ref="input"
                    :value="editing ? draft : ''"
                    :readonly="!editable"
                    :inputmode="editing ? 'text' : 'none'"
                    class="h-full border-0 bg-transparent px-1 font-mono text-[13px] text-neutral-900 outline-none dark:text-neutral-100"
                    :style="{
                        width: editing
                            ? `${Math.max(draft.length * 8 + 8, 20)}px`
                            : '100%',
                    }"
                    aria-label="Cell"
                    data-test="sheet-cell-input"
                    autocomplete="off"
                    spellcheck="false"
                    @input="typed"
                    @compositionstart="typed"
                    @keydown="key"
                    @keyup="
                        cellCursor =
                            ($event.target as HTMLInputElement)
                                .selectionStart ?? 0
                    "
                    @click="
                        cellCursor =
                            ($event.target as HTMLInputElement)
                                .selectionStart ?? 0
                    "
                    @copy="copy"
                    @paste="paste"
                />
                <span
                    v-if="editing && ghostText"
                    class="pointer-events-none flex items-center gap-1 pr-2 font-mono text-[13px] whitespace-nowrap text-neutral-400 italic select-none dark:text-neutral-500"
                    data-test="sheet-cell-ghost"
                >
                    <span>{{ ghostText }}</span>
                    <span
                        class="py-0.2 rounded border border-neutral-300 bg-neutral-100 px-1 font-sans text-[9px] text-neutral-600 not-italic dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                        >Tab</span
                    >
                </span>
            </div>

            <!-- Inline formula helper: autocomplete + argument hints at the cell -->
            <div
                v-if="editing && cellFormulaState"
                class="absolute z-[9] max-w-88 min-w-64 rounded-lg border border-neutral-200 bg-white text-xs text-neutral-900 shadow-lg dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
                :style="cellFxPosition"
                data-test="sheet-cell-fx"
                @pointerdown.prevent
            >
                <!-- Contextual formula suggestion (e.g. =SUM(A1:A5) when numbers above) -->
                <div
                    v-if="
                        cellFormulaState.mode === 'suggest' &&
                        cellFormulaState.contextSuggestion
                    "
                    class="border-b border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
                    data-test="sheet-cell-context-suggestion"
                >
                    <div class="flex items-center justify-between gap-1.5">
                        <span
                            class="flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                        >
                            ✨ Suggestion:
                        </span>
                        <code
                            class="rounded bg-amber-200/60 px-1 py-0.5 font-mono text-xs font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-100"
                        >
                            {{ cellFormulaState.contextSuggestion.formula }}
                        </code>
                        <button
                            type="button"
                            class="rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-amber-700"
                            data-test="sheet-cell-accept-context"
                            @click="
                                acceptContextSuggestion(
                                    cellFormulaState.contextSuggestion.formula,
                                )
                            "
                        >
                            Tab
                        </button>
                    </div>
                </div>

                <!-- Autocomplete suggestions -->
                <template v-if="cellFormulaState.mode === 'suggest'">
                    <div
                        class="flex items-center justify-between border-b border-neutral-200 px-2.5 py-1 text-[10px] font-medium text-neutral-500 dark:border-neutral-800 dark:text-neutral-400"
                    >
                        <span>
                            {{
                                cellFormulaState.query
                                    ? `Functions starting with “${cellFormulaState.query}”`
                                    : 'Popular functions'
                            }}
                        </span>
                        <span class="text-neutral-400 dark:text-neutral-500"
                            >Arrow keys + Tab</span
                        >
                    </div>
                    <div class="max-h-44 overflow-y-auto py-0.5">
                        <button
                            v-for="(item, idx) in cellFormulaState.items"
                            :key="item.name"
                            type="button"
                            class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors"
                            :class="
                                idx === selectedSuggestIndex
                                    ? 'bg-sky-100 font-semibold dark:bg-sky-950'
                                    : 'hover:bg-neutral-100 dark:hover:bg-neutral-800/80'
                            "
                            :data-test="`sheet-cell-fx-${item.name}`"
                            @click="pickInlineFn(item)"
                        >
                            <span
                                class="font-mono text-xs"
                                :class="
                                    idx === selectedSuggestIndex
                                        ? 'text-sky-900 dark:text-sky-200'
                                        : 'text-neutral-900 dark:text-neutral-100'
                                "
                            >
                                {{ item.name }}
                            </span>
                            <span
                                class="truncate font-mono text-[10px]"
                                :class="
                                    idx === selectedSuggestIndex
                                        ? 'text-sky-700 dark:text-sky-300'
                                        : 'text-neutral-500 dark:text-neutral-400'
                                "
                            >
                                {{ item.syntax }}
                            </span>
                        </button>
                    </div>
                </template>

                <!-- Argument helper -->
                <template v-else-if="cellFormulaState.mode === 'arg'">
                    <div class="space-y-1.5 px-2.5 py-2">
                        <div class="flex items-center gap-2">
                            <span
                                class="rounded bg-sky-100 px-1.5 py-0.5 font-mono font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-300"
                            >
                                {{ cellFormulaState.fn.name }}
                            </span>
                            <span
                                class="truncate font-mono text-[10px] text-neutral-500 dark:text-neutral-400"
                            >
                                {{ cellFormulaState.fn.syntax }}
                            </span>
                        </div>
                        <div class="flex flex-wrap items-center gap-1">
                            <span
                                v-for="(arg, idx) in cellFormulaState.allArgs"
                                :key="arg.name"
                                class="rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors"
                                :class="
                                    idx === cellFormulaState.argIndex
                                        ? 'bg-sky-600 font-bold text-white shadow-xs'
                                        : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400'
                                "
                            >
                                {{ arg.name }}{{ arg.optional ? '?' : '' }}
                            </span>
                        </div>
                        <p
                            v-if="cellFormulaState.currentArg"
                            class="text-[11px] text-neutral-700 dark:text-neutral-300"
                        >
                            <strong
                                class="font-mono text-sky-700 dark:text-sky-400"
                            >
                                {{ cellFormulaState.currentArg.name }}:
                            </strong>
                            {{ cellFormulaState.currentArg.desc }}
                        </p>
                        <p
                            class="text-[10px] text-neutral-500 dark:text-neutral-400"
                        >
                            {{ cellFormulaState.fn.desc }}
                        </p>
                    </div>
                </template>
            </div>
        </div>
    </div>
</template>

<style scoped>
.sheet-flash {
    opacity: 0.35;
    animation: sheet-flash 2.5s ease-out forwards;
}

@keyframes sheet-flash {
    to {
        opacity: 0;
    }
}
</style>
