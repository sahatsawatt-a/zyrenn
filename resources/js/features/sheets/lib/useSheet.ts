import { computed, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import { bookOf, editSheet, rowsOf } from './api';
import { nameOf, parseAt } from './grid';
import type { At } from './grid';
import type { Book, Cell, Edit, SheetRows } from './types';
import { usePage } from '@inertiajs/vue3';
import { usePresence } from '@/composables/usePresence';
import type { DriveFile } from '@/lib/drive';

/** Rows asked for at a time as the grid scrolls down. */
const PAGE = 200;

/** The most rows asked for in one request (DriveSheets::MOST_ROWS). */
const MOST = 500;

export type SaveState = 'saved' | 'saving' | 'error';

/** Someone else with it open: where they are, and whether they are typing there. */
export type Remote = {
    id: number;
    name: string;
    sheet: string;
    anchor: At;
    focus: At;
    typing: boolean;
};

/** Cells someone else just changed: drawn in their colour a moment. */
export type Flash = {
    key: number;
    id: number | null;
    name: string;
    via: string;
    sheet: string;
    cells: string[];
};

/**
 * A Drive spreadsheet open in the Drive: its book, the sheet shown and its
 * rows as far as they have been read, and edits sent one batch at a time
 * (SheetEdits on the server takes one batch at a time per file, so a person
 * here and Claude over MCP never undo each other). Worked on together:
 * everyone with it open is on its channel (`sheets.{ref}`) -- who is there
 * and where (whispered), what they type (whispered, before their save), what
 * was saved (SheetChanged: the cells as they show now, then the rows read
 * again for whatever followed). Undo and redo for what was typed here.
 */
export function useSheet(file: Ref<DriveFile>) {
    const book = shallowRef<Book | null>(null);
    const index = ref(0);
    const page = shallowRef<SheetRows | null>(null);
    const failed = ref('');
    const loading = ref(false);
    const state = ref<SaveState>('saved');
    let pending: Edit[] = [];
    let sending = false;
    // Which load is the latest: an older one answering late is left
    let asked = 0;

    const sheets = computed(() => book.value?.sheets ?? []);
    const allRead = computed(
        () => !!page.value && page.value.to >= page.value.rows,
    );

    async function open(): Promise<void> {
        loading.value = true;
        failed.value = '';

        try {
            book.value = await bookOf(file.value.ref_id);
            // The first sheet that isn't hidden
            const shown = book.value.sheets.findIndex((sheet) => !sheet.hidden);
            index.value = Math.max(0, shown);
            await read(index.value, PAGE);
        } catch (error) {
            failed.value = (error as Error).message;
        } finally {
            loading.value = false;
        }
    }

    /** Rows 1..`to` of a sheet, read again, a request per 500. */
    async function read(sheet: number, to: number): Promise<void> {
        const mine = ++asked;
        let got: SheetRows | null = null;

        for (let from = 1; from <= Math.max(to, 1); from += MOST) {
            const part = (
                await rowsOf(
                    file.value.ref_id,
                    sheet,
                    from,
                    Math.min(to, from + MOST - 1),
                )
            ).sheet;

            got = got
                ? {
                      ...part,
                      from: 1,
                      grid: [...got.grid, ...part.grid],
                      merges: [...new Set([...got.merges, ...part.merges])],
                  }
                : part;

            if (part.to >= part.rows) break;
        }

        if (mine === asked && got) {
            page.value = got;
        }
    }

    /** The next rows down, as the grid nears its end. */
    async function more(): Promise<void> {
        const now = page.value;

        if (!now || allRead.value || loading.value) return;

        loading.value = true;

        try {
            const part = (
                await rowsOf(
                    file.value.ref_id,
                    index.value,
                    now.to + 1,
                    now.to + PAGE,
                )
            ).sheet;

            if (page.value === now) {
                page.value = {
                    ...part,
                    from: 1,
                    grid: [...now.grid, ...part.grid],
                    merges: [...new Set([...now.merges, ...part.merges])],
                };
            }
        } catch (error) {
            toast.error((error as Error).message);
        } finally {
            loading.value = false;
        }
    }

    async function show(sheet: number): Promise<void> {
        index.value = sheet;
        page.value = null;
        loading.value = true;

        try {
            await read(sheet, PAGE);
        } catch (error) {
            toast.error((error as Error).message);
        } finally {
            loading.value = false;
        }
    }

    /** What is shown read again, as far down as it had been read. */
    async function again(): Promise<void> {
        book.value = await bookOf(file.value.ref_id);
        index.value = Math.min(index.value, book.value.sheets.length - 1);
        await read(index.value, Math.max(page.value?.to ?? 0, PAGE));
    }

    // ------------------------------------------------------------- Editing

    /** A cell of the sheet shown, as last read or typed. */
    function cellAt(row: number, col: number): Cell | null {
        return page.value?.grid[row - 1]?.[col - 1] ?? null;
    }

    /** Cells shown as typed until the server says what they show. */
    function showTyped(cells: { row: number; col: number; text: string }[]) {
        const now = page.value;

        if (!now) return;

        const grid = now.grid.map((row) => [...row]);

        for (const { row, col, text } of cells) {
            while (grid.length < row) grid.push([]);

            const was = grid[row - 1][col - 1];
            grid[row - 1][col - 1] =
                text === ''
                    ? was?.s !== undefined
                        ? { v: '', s: was.s }
                        : null
                    : {
                          v: text,
                          ...(was?.s !== undefined ? { s: was.s } : {}),
                      };
        }

        page.value = { ...now, grid };
    }

    type Step = { undo: Edit[]; redo: Edit[] };
    const undos = ref<Step[]>([]);
    const redos = ref<Step[]>([]);

    /**
     * Edits sent as made. `undo` is what puts them back, kept for Ctrl+Z;
     * `typed` is shown at once, before the server answers.
     */
    function edit(
        ops: Edit[],
        undo: Edit[] | null = null,
        typed: { row: number; col: number; text: string }[] = [],
    ): void {
        if (typed.length) {
            showTyped(typed);
            // The others see it before the save is through
            const sheet = sheets.value[index.value]?.name;

            if (sheet) {
                whisper('typed', {
                    id: me.id,
                    name: me.name,
                    sheet,
                    cells: Object.fromEntries(
                        typed.map((one) => [nameOf(one), one.text]),
                    ),
                });
            }
        }

        if (undo) {
            undos.value.push({ undo, redo: ops });
            redos.value = [];
        }

        pending.push(...ops);
        void send();
    }

    function undoOne(): void {
        const step = undos.value.pop();

        if (!step) return;

        redos.value.push(step);
        pending.push(...step.undo);
        void send();
    }

    function redoOne(): void {
        const step = redos.value.pop();

        if (!step) return;

        undos.value.push(step);
        pending.push(...step.redo);
        void send();
    }

    async function send(): Promise<void> {
        if (sending || !pending.length) return;

        sending = true;
        state.value = 'saving';
        const batch = pending;
        pending = [];

        try {
            const after = await editSheet(file.value.ref_id, batch);

            if (after.moved_to) {
                // A Numbers or xlsb file is saved as an xlsx beside it: that one is open now
                toast.success(`Saved as “${after.moved_to.name}” beside it`);
                file.value = after.moved_to;
            } else if (after.kept_original) {
                toast.info(
                    'The spreadsheet as it was is kept beside it, as “(original)”',
                );
            }

            book.value = after;

            if (!pending.length) {
                await read(
                    Math.min(index.value, after.sheets.length - 1),
                    Math.max(page.value?.to ?? 0, PAGE),
                );
                index.value = Math.min(index.value, after.sheets.length - 1);
            }

            state.value = 'saved';
        } catch (error) {
            state.value = 'error';
            pending = [];
            toast.error((error as Error).message);
            await again().catch(() => {});
        } finally {
            sending = false;
            void send();
        }
    }

    // ------------------------------------------- Working on it together

    // Who is on it and where (`cursor` whispers), each as last said
    const where = ref<Record<number, Remote>>({});
    // Cells someone else just changed, drawn in their colour a moment
    const flashes = ref<Flash[]>([]);
    const me = usePage().props.auth.user as { id: number; name: string };

    /** Cells as another page or the server says they are now, on the sheet shown. */
    function patch(
        sheetName: string,
        cells: Record<string, Cell | null>,
    ): void {
        const now = page.value;
        const shown = sheets.value[index.value]?.name;

        if (!now || sheetName !== shown) return;

        const grid = now.grid.map((row) => [...row]);

        for (const [name, cell] of Object.entries(cells)) {
            const at = parseAt(name);

            if (!at) continue;

            while (grid.length < at.row) grid.push([]);

            grid[at.row - 1][at.col - 1] = cell;
        }

        page.value = { ...now, grid };
    }

    function flash(
        by: { id: number | null; name: string; via: string },
        sheetName: string,
        cells: string[],
    ): void {
        const one = {
            key: Date.now() + Math.random(),
            sheet: sheetName,
            cells,
            ...by,
        };
        flashes.value = [...flashes.value, one];
        setTimeout(
            () =>
                (flashes.value = flashes.value.filter(
                    (other) => other !== one,
                )),
            2500,
        );
    }

    // What changed is read again once, a moment after the last word of it
    let catching: ReturnType<typeof setTimeout> | null = null;

    function catchUp(): void {
        if (catching) clearTimeout(catching);

        catching = setTimeout(async () => {
            catching = null;

            // An edit of ours on its way: its answer reads it again
            if (!book.value || sending || pending.length) return;

            try {
                const now = await bookOf(file.value.ref_id);

                if (now.version !== page.value?.version && !sending) {
                    book.value = now;
                    await read(
                        Math.min(index.value, now.sheets.length - 1),
                        Math.max(page.value?.to ?? 0, PAGE),
                    );
                }
            } catch {
                // Gone, or no longer to be seen
            }
        }, 250);
    }

    /** Saved elsewhere -- another person, Claude, a file put in its place: shown at once, read again after. */
    function heard(change: {
        change: 'edited' | 'version';
        version: string;
        by?: { id: number | null; name: string; via: string };
        cells?: Record<string, Record<string, Cell | null>>;
        reload?: boolean;
    }): void {
        if (change.change === 'edited' && change.by) {
            for (const [sheetName, cells] of Object.entries(
                change.cells ?? {},
            )) {
                patch(sheetName, cells);
                flash(change.by, sheetName, Object.keys(cells));
            }
        }

        if (change.version !== page.value?.version) catchUp();
    }

    const { others, whisper } = usePresence(
        () => `sheets.${file.value.ref_id}`,
        { changed: heard },
        // Back after a break: what changed meanwhile
        catchUp,
        {
            cursor: (said: Remote) =>
                (where.value = { ...where.value, [said.id]: said }),
            // What someone typed, shown before their save is through
            typed: (said: {
                id: number;
                name: string;
                sheet: string;
                cells: Record<string, string>;
            }) => {
                patch(
                    said.sheet,
                    Object.fromEntries(
                        Object.entries(said.cells).map(([at, text]) => [
                            at,
                            text === '' ? null : { v: text },
                        ]),
                    ),
                );
                flash(
                    { id: said.id, name: said.name, via: 'app' },
                    said.sheet,
                    Object.keys(said.cells),
                );
            },
        },
    );

    // Only those still here, the same person once
    const remotes = computed(() => {
        const here = new Set(others.value.map((one) => one.id));

        return Object.values(where.value).filter(
            (one) => here.has(one.id) && one.id !== me.id,
        );
    });

    /** Where this person is now, said to the others. */
    function tellWhere(anchor: At, focus: At, typing: boolean): void {
        const sheet = sheets.value[index.value]?.name;

        if (sheet)
            whisper('cursor', {
                id: me.id,
                name: me.name,
                sheet,
                anchor,
                focus,
                typing,
            });
    }

    watch(
        () => file.value.ref_id,
        (now, was) => now !== was && !sending && void open(),
    );

    return {
        book,
        index,
        page,
        sheets,
        failed,
        loading,
        state,
        allRead,
        undos,
        redos,
        open,
        show,
        more,
        again,
        cellAt,
        edit,
        undo: undoOne,
        redo: redoOne,
        others,
        remotes,
        flashes,
        tellWhere,
    };
}

export type SheetState = ReturnType<typeof useSheet>;
