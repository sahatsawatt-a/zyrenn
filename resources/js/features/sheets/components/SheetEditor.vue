<script setup lang="ts">
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    Bold,
    Bot,
    Columns3,
    ExternalLink,
    ImagePlus,
    Italic,
    Link2,
    PaintBucket,
    Redo2,
    Rows3,
    Sigma,
    Trash2,
    Type,
    Undo2,
} from '@lucide/vue';
import { useDebounceFn } from '@vueuse/core';
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import PresenceAvatars from '@/components/common/PresenceAvatars.vue';
import NameDialog from '@/components/common/NameDialog.vue';
import Tip from '@/components/common/Tip.vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import type { PickedMedia } from '@/components/media/MediaPickerDialog.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import SheetGrid from '@/features/sheets/components/SheetGrid.vue';
import SheetTabs from '@/features/sheets/components/SheetTabs.vue';
import {
    colName,
    editTextOf,
    linkOf,
    nameOf,
    parseAt,
    placeOf,
} from '@/features/sheets/lib/grid';
import type { At } from '@/features/sheets/lib/grid';
import type { Edit } from '@/features/sheets/lib/types';
import { useSheet } from '@/features/sheets/lib/useSheet';
import type { DriveFile } from '@/lib/drive';
import { driveRefOf } from '@/lib/drive';

// A spreadsheet seen and changed as in Excel: its sheets as tabs, its cells
// in a grid, the chosen cell's formula, link and note above it. Where it may
// be changed (the Spreadsheets app; the Drive only previews, `readonly`):
// typed into, a few looks, rows, columns, sheets and links, each saved as
// made -- by the same edits Claude makes over MCP (edit-spreadsheet), so
// both can work on it at once.
const props = defineProps<{ file: DriveFile; readonly?: boolean }>();
const emit = defineEmits<{ moved: [file: DriveFile] }>();

// The file open: a Numbers file edited becomes the xlsx saved beside it
const current = ref<DriveFile>(props.file);
watch(
    () => current.value.ref_id,
    () => emit('moved', current.value),
);
const sheet = useSheet(current);
const grid = useTemplateRef<InstanceType<typeof SheetGrid>>('grid');

const anchor = ref<At>({ row: 1, col: 1 });
const focus = ref<At>({ row: 1, col: 1 });
const draft = ref('');
const editing = ref(false);
const formulas = ref(false);

onMounted(() => void sheet.open());

const editable = computed(
    () => !props.readonly && !!sheet.book.value?.editable,
);
const about = computed(() => sheet.sheets.value[sheet.index.value]);
const chosenCell = computed(() =>
    sheet.cellAt(focus.value.row, focus.value.col),
);
const chosenLook = computed(() => {
    const cell = chosenCell.value;

    return cell?.s !== undefined
        ? (sheet.book.value?.styles[cell.s] ?? {})
        : {};
});
const chosenLink = computed(() => linkOf(chosenCell.value));
const place = computed(() => {
    const [a, b] = [anchor.value, focus.value];

    return a.row === b.row && a.col === b.col
        ? nameOf(b)
        : `${nameOf({ row: Math.min(a.row, b.row), col: Math.min(a.col, b.col) })}:${nameOf({ row: Math.max(a.row, b.row), col: Math.max(a.col, b.col) })}`;
});

const description = computed(() => {
    const book = sheet.book.value;

    if (!book) return 'Reading it…';

    const bits = [
        `${book.sheets.length} sheet${book.sheets.length === 1 ? '' : 's'}`,
        about.value?.cut ? 'only its first rows are read' : null,
        props.readonly
            ? 'preview'
            : !editable.value
              ? 'view only'
              : !book.writable
                ? 'edits are saved as a new .xlsx beside it'
                : null,
    ];

    return bits.filter(Boolean).join(' · ');
});

// Where this person is, said to the others on it: as they choose and type
const sayWhere = useDebounceFn(
    () => sheet.tellWhere(anchor.value, focus.value, editing.value),
    80,
);
watch([anchor, focus, editing, sheet.index], () => void sayWhere(), {
    deep: true,
});
// Someone new opens it: where everyone is, again, for them
watch(
    () => sheet.others.value.length,
    () => void sayWhere(),
);
const claudeEditing = computed(() =>
    sheet.flashes.value.some((one) => one.via === 'claude'),
);

// Back to the first cell on another sheet
watch(sheet.index, () => {
    anchor.value = { row: 1, col: 1 };
    focus.value = { row: 1, col: 1 };
    editing.value = false;
});

// --------------------------------------------------------------- Edits

/** Edits for the sheet shown (a grid edit names its sheet -1). */
function edit(
    ops: Edit[],
    undo: Edit[] | null = null,
    typed: { row: number; col: number; text: string }[] = [],
) {
    const mine = (list: Edit[]) =>
        list.map((op) =>
            'sheet' in op && op.sheet === -1
                ? { ...op, sheet: sheet.index.value }
                : op,
        );

    sheet.edit(mine(ops), undo?.length ? mine(undo) : null, typed);
}

const range = () => grid.value?.rangeChosen() ?? place.value;
const top = () => ({
    row: Math.min(anchor.value.row, focus.value.row),
    col: Math.min(anchor.value.col, focus.value.col),
});
const height = () => Math.abs(anchor.value.row - focus.value.row) + 1;
const width = () => Math.abs(anchor.value.col - focus.value.col) + 1;

function style(
    change: Omit<Extract<Edit, { op: 'style' }>, 'op' | 'sheet' | 'range'>,
): void {
    edit([{ op: 'style', sheet: -1, range: range(), ...change }]);
    grid.value?.focus();
}

const insertRows = () =>
    edit(
        [{ op: 'insert_rows', sheet: -1, at: top().row, count: height() }],
        [{ op: 'delete_rows', sheet: -1, at: top().row, count: height() }],
    );
const deleteRows = () =>
    edit([{ op: 'delete_rows', sheet: -1, at: top().row, count: height() }]);
const insertCols = () =>
    edit(
        [
            {
                op: 'insert_cols',
                sheet: -1,
                at: colName(top().col),
                count: width(),
            },
        ],
        [
            {
                op: 'delete_cols',
                sheet: -1,
                at: colName(top().col),
                count: width(),
            },
        ],
    );
const deleteCols = () =>
    edit([
        {
            op: 'delete_cols',
            sheet: -1,
            at: colName(top().col),
            count: width(),
        },
    ]);

const ALIGNS = [
    { align: 'left', icon: AlignLeft, words: 'Align left' },
    { align: 'center', icon: AlignCenter, words: 'Centre' },
    { align: 'right', icon: AlignRight, words: 'Align right' },
] as const;

const COLOURS = [
    '#000000',
    '#7F7F7F',
    '#C00000',
    '#E26B0A',
    '#FFC000',
    '#00B050',
    '#0070C0',
    '#7030A0',
];
const FILLS = [
    '#FFFFFF',
    '#F2F2F2',
    '#FDE9D9',
    '#FCE4D6',
    '#FFF2CC',
    '#E2EFDA',
    '#DDEBF7',
    '#E4DFEC',
];

// ------------------------------------------------------- The formula bar

function barFocused(): void {
    if (editable.value && !editing.value) {
        draft.value = editTextOf(chosenCell.value);
        editing.value = true;
    }
}

function barKey(event: KeyboardEvent): void {
    if (event.isComposing) return;

    if (event.key === 'Enter') {
        event.preventDefault();
        grid.value?.commit();
        grid.value?.focus();
    } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        grid.value?.cancel();
        grid.value?.focus();
    }
}

const goingTo = ref('');

/** A cell's name typed in the name box: chosen. */
function goTo(): void {
    const [a, b] = goingTo.value
        .toUpperCase()
        .split(':')
        .map((one) => parseAt(one));

    if (!a) {
        toast.error('A cell is named like “B3”.');

        return;
    }

    anchor.value = a;
    focus.value = b ?? a;
    goingTo.value = '';
    grid.value?.focus();
}

/** A link followed: a place in this book is gone to; a page is opened. */
function followLink(url: string): void {
    const there = placeOf(url);

    if (!there) {
        window.open(url, '_blank', 'noopener,noreferrer');

        return;
    }

    const index = sheet.sheets.value.findIndex(
        (one) => one.name.toLowerCase() === there.sheet.toLowerCase(),
    );

    if (index < 0) return;

    void sheet.show(index).then(() => {
        const at = there.cell ? parseAt(there.cell) : null;

        if (at) {
            anchor.value = at;
            focus.value = at;
        }
    });
}

// ---------------------------------------------------- Sheets and links

const adding = ref(false);
const renaming = ref<number | null>(null);
const removing = ref<number | null>(null);
const linking = ref(false);

function addSheet(name: string): void {
    adding.value = false;
    const at = sheet.sheets.value.length;
    edit([{ op: 'add_sheet', name, at }]);
    // Shown once the server has it
    const stop = watch(sheet.sheets, (now) => {
        if (now.length > at) {
            stop();
            void sheet.show(at);
        }
    });
}

function renameSheet(name: string): void {
    if (renaming.value !== null) {
        edit([{ op: 'rename_sheet', sheet: renaming.value, name }]);
    }

    renaming.value = null;
}

function removeSheet(): void {
    if (removing.value !== null) {
        edit([{ op: 'delete_sheet', sheet: removing.value }]);
        sheet.index.value = Math.max(0, removing.value - 1);
    }

    removing.value = null;
}

function setLink(url: string): void {
    linking.value = false;
    const full = /^(https?:|mailto:)/i.test(url) ? url : `https://${url}`;
    edit([{ op: 'link', sheet: -1, cell: nameOf(focus.value), url: full }]);
}

// Pictures from the device or the Drive, put where the chosen cell is
const picking = ref(false);

function addPictures(picked: PickedMedia<'image'>[]): void {
    picking.value = false;
    const files = picked
        .map((one) => driveRefOf(one.src))
        .filter((ref): ref is string => !!ref);

    if (files.length < picked.length) {
        toast.error('Only a picture in the Drive can go on a sheet.');
    }

    if (files.length) {
        edit(
            files.map((file) => ({
                op: 'add_picture' as const,
                sheet: -1,
                file,
                at: nameOf(focus.value),
            })),
        );
    }
}

const nextSheetName = () => {
    const names = new Set(
        sheet.sheets.value.map((one) => one.name.toLowerCase()),
    );
    let n = sheet.sheets.value.length + 1;

    while (names.has(`sheet${n}`)) n++;

    return `Sheet${n}`;
};

// Keys for the whole editor while a cell is chosen (not while typing in one)
function editorKey(event: KeyboardEvent): void {
    const command = event.ctrlKey || event.metaKey;

    if (!command || editing.value || !editable.value) return;

    const key = event.key.toLowerCase();

    if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        sheet.undo();
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        sheet.redo();
    } else if (key === 'b') {
        event.preventDefault();
        style({ bold: !chosenLook.value.b });
    } else if (key === 'i') {
        event.preventDefault();
        style({ italic: !chosenLook.value.i });
    }
}
defineExpose({ focus: () => grid.value?.focus() });
</script>

<template>
    <div
        class="flex min-h-0 flex-1 flex-col"
        data-test="sheet-editor"
        @keydown="editorKey"
    >
        <!-- How it stands: its sheets, whether it saves, and saving now -->
        <div
            class="text-muted-foreground flex shrink-0 items-center gap-2 border-b px-3 py-1 text-xs"
        >
            <span class="truncate" data-test="sheet-about">{{
                description
            }}</span>
            <span class="flex-1" />
            <!-- Claude, while its edit lands -->
            <span
                v-if="claudeEditing"
                class="flex shrink-0 items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-medium text-violet-800 dark:bg-violet-900/50 dark:text-violet-100"
                data-test="sheet-claude"
                ><Bot class="size-3" /> Claude is editing</span
            >
            <span
                v-if="sheet.state.value !== 'saved'"
                class="flex shrink-0 items-center gap-1"
                data-test="sheet-saving"
            >
                <template v-if="sheet.state.value === 'saving'"
                    ><Spinner class="size-3" /> Saving…</template
                >
                <template v-else>Not saved</template>
            </span>
            <!-- Who else has it open -->
            <PresenceAvatars :others="sheet.others.value" class="shrink-0" />
        </div>

        <div
            v-if="sheet.failed.value"
            class="text-destructive p-6 text-sm"
            data-test="sheet-failed"
        >
            {{ sheet.failed.value }}
        </div>

        <template v-else>
            <!-- What can be done to the chosen cells: a row that scrolls on a phone -->
            <div
                class="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b px-2 py-1"
                data-test="sheet-tools"
            >
                <template v-if="editable">
                    <Tip text="Undo (Ctrl+Z)">
                        <button
                            type="button"
                            class="sheet-tool"
                            aria-label="Undo"
                            :disabled="!sheet.undos.value.length"
                            @click="sheet.undo()"
                        >
                            <Undo2 />
                        </button>
                    </Tip>
                    <Tip text="Redo (Ctrl+Y)">
                        <button
                            type="button"
                            class="sheet-tool"
                            aria-label="Redo"
                            :disabled="!sheet.redos.value.length"
                            @click="sheet.redo()"
                        >
                            <Redo2 />
                        </button>
                    </Tip>
                    <span class="bg-border mx-1 h-5 w-px shrink-0" />
                    <Tip text="Bold (Ctrl+B)">
                        <button
                            type="button"
                            class="sheet-tool"
                            :class="{ 'bg-accent': chosenLook.b }"
                            aria-label="Bold"
                            data-test="sheet-bold"
                            @click="style({ bold: !chosenLook.b })"
                        >
                            <Bold />
                        </button>
                    </Tip>
                    <Tip text="Italic (Ctrl+I)">
                        <button
                            type="button"
                            class="sheet-tool"
                            :class="{ 'bg-accent': chosenLook.i }"
                            aria-label="Italic"
                            @click="style({ italic: !chosenLook.i })"
                        >
                            <Italic />
                        </button>
                    </Tip>
                    <Tip text="Text colour">
                        <span class="inline-flex">
                            <Popover>
                                <PopoverTrigger as-child>
                                    <button
                                        type="button"
                                        class="sheet-tool"
                                        aria-label="Text colour"
                                    >
                                        <Type
                                            :style="{ color: chosenLook.c }"
                                        />
                                    </button>
                                </PopoverTrigger>
                                <PopoverContent
                                    class="grid w-auto grid-cols-4 gap-1 p-2"
                                >
                                    <button
                                        v-for="colour in COLOURS"
                                        :key="colour"
                                        type="button"
                                        class="size-7 rounded border"
                                        :style="{ backgroundColor: colour }"
                                        :aria-label="colour"
                                        @click="style({ color: colour })"
                                    />
                                </PopoverContent>
                            </Popover>
                        </span>
                    </Tip>
                    <Tip text="Fill">
                        <span class="inline-flex">
                            <Popover>
                                <PopoverTrigger as-child>
                                    <button
                                        type="button"
                                        class="sheet-tool"
                                        aria-label="Fill"
                                        data-test="sheet-fill"
                                    >
                                        <PaintBucket
                                            :style="{
                                                color: chosenLook.bg,
                                            }"
                                        />
                                    </button>
                                </PopoverTrigger>
                                <PopoverContent
                                    class="grid w-auto grid-cols-4 gap-1 p-2"
                                >
                                    <button
                                        v-for="colour in FILLS"
                                        :key="colour"
                                        type="button"
                                        class="size-7 rounded border"
                                        :style="{ backgroundColor: colour }"
                                        :aria-label="
                                            colour === '#FFFFFF'
                                                ? 'No fill'
                                                : colour
                                        "
                                        :data-test="`sheet-fill-${colour.slice(1)}`"
                                        @click="
                                            style({
                                                fill:
                                                    colour === '#FFFFFF'
                                                        ? null
                                                        : colour,
                                            })
                                        "
                                    />
                                </PopoverContent>
                            </Popover>
                        </span>
                    </Tip>
                    <span class="bg-border mx-1 h-5 w-px shrink-0" />
                    <Tip
                        v-for="one in ALIGNS"
                        :key="one.align"
                        :text="one.words"
                    >
                        <button
                            type="button"
                            class="sheet-tool"
                            :class="{
                                'bg-accent': chosenLook.h === one.align,
                            }"
                            :aria-label="one.words"
                            @click="
                                style({
                                    align:
                                        chosenLook.h === one.align
                                            ? ''
                                            : one.align,
                                })
                            "
                        >
                            <component :is="one.icon" />
                        </button>
                    </Tip>
                    <span class="bg-border mx-1 h-5 w-px shrink-0" />
                    <Tip text="Rows">
                        <span class="inline-flex">
                            <DropdownMenu>
                                <DropdownMenuTrigger as-child>
                                    <button
                                        type="button"
                                        class="sheet-tool"
                                        aria-label="Rows"
                                        data-test="sheet-rows"
                                    >
                                        <Rows3 />
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent>
                                    <DropdownMenuItem
                                        data-test="sheet-insert-rows"
                                        @select="insertRows"
                                    >
                                        Insert
                                        {{
                                            height() === 1
                                                ? 'a row'
                                                : `${height()} rows`
                                        }}
                                        above
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        data-test="sheet-delete-rows"
                                        @select="deleteRows"
                                    >
                                        <Trash2 /> Delete
                                        {{
                                            height() === 1
                                                ? `row ${top().row}`
                                                : `${height()} rows`
                                        }}
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </span>
                    </Tip>
                    <Tip text="Columns">
                        <span class="inline-flex">
                            <DropdownMenu>
                                <DropdownMenuTrigger as-child>
                                    <button
                                        type="button"
                                        class="sheet-tool"
                                        aria-label="Columns"
                                        data-test="sheet-cols"
                                    >
                                        <Columns3 />
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent>
                                    <DropdownMenuItem @select="insertCols">
                                        Insert
                                        {{
                                            width() === 1
                                                ? 'a column'
                                                : `${width()} columns`
                                        }}
                                        left
                                    </DropdownMenuItem>
                                    <DropdownMenuItem @select="deleteCols">
                                        <Trash2 /> Delete
                                        {{
                                            width() === 1
                                                ? `column ${colName(top().col)}`
                                                : `${width()} columns`
                                        }}
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </span>
                    </Tip>
                    <Tip
                        :text="chosenCell?.l ? 'Change the link' : 'Add a link'"
                    >
                        <button
                            type="button"
                            class="sheet-tool"
                            aria-label="Link"
                            data-test="sheet-link"
                            @click="linking = true"
                        >
                            <Link2 />
                        </button>
                    </Tip>
                    <Tip text="Add a picture">
                        <button
                            type="button"
                            class="sheet-tool"
                            aria-label="Add a picture"
                            data-test="sheet-add-picture"
                            @click="picking = true"
                        >
                            <ImagePlus />
                        </button>
                    </Tip>
                    <span class="bg-border mx-1 h-5 w-px shrink-0" />
                </template>
                <Tip :text="formulas ? 'Show results' : 'Show formulas'">
                    <button
                        type="button"
                        class="sheet-tool"
                        :class="{ 'bg-accent': formulas }"
                        :aria-label="
                            formulas ? 'Show results' : 'Show formulas'
                        "
                        :aria-pressed="formulas"
                        data-test="sheet-formulas"
                        @click="formulas = !formulas"
                    >
                        <Sigma />
                    </button>
                </Tip>
            </div>

            <!-- The chosen cell: its name, what it holds (its formula), its link and note -->
            <div
                class="flex shrink-0 items-center gap-1 border-b px-2 py-1 text-sm"
            >
                <input
                    v-model="goingTo"
                    :placeholder="place"
                    class="bg-muted/50 placeholder:text-foreground w-20 shrink-0 rounded px-1.5 py-0.5 font-mono text-xs"
                    aria-label="Go to a cell"
                    data-test="sheet-place"
                    @keydown.enter.prevent="goTo"
                />
                <span
                    class="text-muted-foreground shrink-0 px-1 font-serif italic"
                    >fx</span
                >
                <input
                    :value="editing ? draft : editTextOf(chosenCell)"
                    :readonly="!editable"
                    class="min-w-0 flex-1 rounded px-1.5 py-0.5 outline-none focus:ring-1 focus:ring-sky-600"
                    aria-label="What the cell holds"
                    data-test="sheet-formula"
                    autocomplete="off"
                    spellcheck="false"
                    @focus="barFocused"
                    @input="draft = ($event.target as HTMLInputElement).value"
                    @keydown="barKey"
                />
                <Tip v-if="chosenLink" text="Open the link">
                    <button
                        type="button"
                        class="sheet-tool"
                        aria-label="Open the link"
                        data-test="sheet-open-link"
                        @click="followLink(chosenLink)"
                    >
                        <ExternalLink />
                    </button>
                </Tip>
            </div>
            <p
                v-if="chosenCell?.c"
                class="shrink-0 border-b bg-amber-50 px-3 py-1 text-xs whitespace-pre-wrap text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
                data-test="sheet-note"
            >
                {{ chosenCell.c }}
            </p>

            <div
                v-if="!sheet.page.value"
                class="flex flex-1 items-center justify-center"
            >
                <Spinner />
            </div>
            <SheetGrid
                v-else
                ref="grid"
                v-model:anchor="anchor"
                v-model:focus="focus"
                v-model:draft="draft"
                v-model:editing="editing"
                :sheet="sheet.page.value"
                :styles="sheet.book.value?.styles ?? []"
                :editable="editable"
                :formulas="formulas"
                :file-ref="current.ref_id"
                :version="sheet.page.value.version"
                :remotes="sheet.remotes.value"
                :flashes="sheet.flashes.value"
                :all-read="sheet.allRead.value"
                @edit="edit"
                @more="sheet.more()"
                @link="followLink"
            />

            <SheetTabs
                :sheets="sheet.sheets.value"
                :index="sheet.index.value"
                :editable="editable"
                @show="sheet.show($event)"
                @add="adding = true"
                @rename="renaming = $event"
                @remove="removing = $event"
            />
        </template>

        <MediaPickerDialog
            v-if="editable"
            v-model:open="picking"
            kind="image"
            destination="the sheet"
            @insert="addPictures"
        />
        <NameDialog
            v-model:open="adding"
            title="Add a sheet"
            submit-label="Add"
            :initial="nextSheetName()"
            @submit="addSheet"
        />
        <NameDialog
            :open="renaming !== null"
            title="Rename the sheet"
            submit-label="Rename"
            :initial="
                renaming !== null ? sheet.sheets.value[renaming]?.name : ''
            "
            @update:open="!$event && (renaming = null)"
            @submit="renameSheet"
        />
        <NameDialog
            v-model:open="linking"
            :title="`Link ${nameOf(focus)} to`"
            submit-label="Link"
            :initial="chosenCell?.l ?? ''"
            @submit="setLink"
        />
        <DeleteDialog
            :open="removing !== null"
            :name="
                removing !== null
                    ? (sheet.sheets.value[removing]?.name ?? '')
                    : ''
            "
            description="The sheet and everything on it go. Undo can’t bring it back, but the spreadsheet as it was first is kept as “(original)”."
            @update:open="!$event && (removing = null)"
            @confirm="removeSheet"
        />
    </div>
</template>

<style scoped>
@reference '../../../../css/app.css';

.sheet-tool {
    @apply text-foreground hover:bg-accent flex size-8 shrink-0 items-center justify-center rounded disabled:opacity-40 [&_svg]:size-4;
}
</style>
