<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { useLocalStorage } from '@vueuse/core';
import {
    Download,
    FileUp,
    HardDrive,
    LayoutPanelLeft,
    LoaderCircle,
    PackageOpen,
} from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import NumberField from '@/components/common/NumberField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import type { useBoard } from '@/features/boards/canvas/useBoard';
import { uploadToDrive } from '@/lib/drive';
import { update } from '@/routes/cad';
import BoxMakerDialog from './BoxMakerDialog.vue';
import MaterialPick from './MaterialPick.vue';
import { asPath } from './combine';
import type { CadSettings } from './context';
import { LASER, UNITS_PER_MM } from './context';
import type { Contour } from './outline';
import { readDxf } from './dxfIn';
import { packed } from './pack';
import { readSvg } from './svgIn';
import NameDialog from '@/components/common/NameDialog.vue';
import { exportCad, jobMeasures, jobOf, lineNotes, sheetOf } from './export';
import { keepMaterial, materialOf } from './materials';
import type { Material } from './materials';
import type { Job, LineSettings } from './export';

// A CAD board's own bar: the sheet it is cut from (its size, thickness,
// what it is, the kerf), a box with finger joints, and the drawing out to
// the laser as SVG or DXF.
const props = defineProps<{
    refId: string;
    cad: CadSettings;
    board: ReturnType<typeof useBoard> | null;
    title: string;
    canChange: boolean;
}>();

// ---- the sheet ----

const sheet = ref({ ...props.cad });
watch(
    () => props.cad,
    (now) => (sheet.value = { ...now }),
);

const SHEET_FIELDS = [
    { key: 'width', label: 'Width (mm)', min: 10 },
    { key: 'height', label: 'Height (mm)', min: 10 },
    { key: 'thickness', label: 'Thickness (mm)', min: 0.1 },
    { key: 'kerf', label: 'Kerf (mm)', min: 0 },
] as const;

// The laser's own speed and passes differ by machine and material, and belong to
// this person's machine, so they are kept here rather than with the board
const laser = useLocalStorage<{
    speed: number;
    passes: number;
    tabs?: number;
    tabWidth?: number;
    // Each kind of line's own speed, passes and power, when it differs
    lines?: LineSettings;
}>('zyrenn.cad.laser', { speed: 20, passes: 1, tabs: 0, tabWidth: 0.5 });
// Holding tabs, as this person's machine needs them: none unless set
const tabs = computed(() => ({
    count: laser.value.tabs ?? 0,
    width: laser.value.tabWidth ?? 0.5,
}));
const job = shallowRef<Job | null>(null);

const measureJob = async () => {
    job.value = await jobOf(
        props.board?.items.value ?? [],
        props.cad,
        tabs.value,
    );
};

// Tabs change what is cut: measured again
watch(tabs, () => void measureJob(), { deep: true });

const measures = computed(() =>
    job.value
        ? jobMeasures(job.value, {
              ...laser.value,
              lines: laser.value.lines ?? {},
          })
        : null,
);

// One kind of line's own setting; empty goes back to the job's own
const setLine = (
    op: 'cut' | 'score' | 'engrave',
    field: 'speed' | 'passes' | 'power',
    typed: string,
) => {
    const value = typed === '' ? null : Math.max(0, Number(typed));
    const lines = { ...laser.value.lines };
    lines[op] = { ...lines[op], [field]: value || null };
    laser.value = { ...laser.value, lines };
};

const inMetres = (mm: number) =>
    mm >= 1000 ? `${(mm / 1000).toFixed(2)} m` : `${Math.round(mm)} mm`;

const jobTime = computed(() => {
    const seconds = Math.round(measures.value?.seconds ?? 0);

    return seconds >= 60
        ? `${Math.floor(seconds / 60)} min ${seconds % 60} s`
        : `${seconds} s`;
});

// A material chosen brings its own figures: one's own, its tested speed too
const choseMaterial = (material: Material) => {
    sheet.value.thickness = material.thickness;
    sheet.value.kerf = material.kerf;

    if (material.speed) {
        laser.value = {
            speed: material.speed,
            passes: material.passes ?? laser.value.passes,
        };
    }
};

const namingMaterial = ref(false);

const keepAsMine = async (label: string) => {
    namingMaterial.value = false;

    try {
        const base = materialOf(sheet.value.material);

        await keepMaterial({
            label,
            thickness: sheet.value.thickness,
            kerf: sheet.value.kerf,
            colour: base.colour,
            joints: base.joints,
            speed: laser.value.speed,
            passes: laser.value.passes,
        });
        sheet.value.material = materialOf(label).key;
        toast.success(`“${label}” is kept with your materials.`);
    } catch (thrown) {
        toast.error((thrown as Error).message);
    }
};

const saveSheet = () => {
    const next = sheet.value;
    router.patch(update.url(props.refId), next, {
        preserveScroll: true,
        preserveState: true,
        onSuccess: () => {
            // The sheet's frame follows, live with everyone drawing
            const frame = props.board
                ? sheetOf(props.board.items.value)
                : undefined;

            if (frame && props.board) {
                props.board.commit();
                props.board.updateEach(
                    new Map([
                        [
                            frame.id,
                            {
                                width: next.width * UNITS_PER_MM,
                                height: next.height * UNITS_PER_MM,
                                text: `Sheet ${next.width} × ${next.height} mm, ${next.thickness} mm ${next.material}`.trim(),
                            },
                        ],
                    ]),
                );
            }
        },
    });
};

// ---- a box ----

const boxing = ref(false);

// ---- arranged on the sheet ----

// Every part on the sheet put side by side, tallest first, `gap` mm apart
// (pack.ts), as one step to undo; what doesn't fit stays where it was
const arrangeGap = ref(3);
const arrange = () => {
    const board = props.board;

    if (!board) {
        return;
    }

    const sheetItem = board.items.value.find(
        (item) => item.kind === 'frame' && item.locked,
    );
    const sheet = sheetItem
        ? {
              x: sheetItem.x,
              y: sheetItem.y,
              width: sheetItem.width,
              height: sheetItem.height,
          }
        : {
              x: 0,
              y: 0,
              width: props.cad.width * UNITS_PER_MM,
              height: props.cad.height * UNITS_PER_MM,
          };
    const pieces = board.items.value
        .filter(
            (item) =>
                item !== sheetItem && !item.locked && item.kind !== 'arrow',
        )
        .map(({ id, x, y, width, height }) => ({ id, x, y, width, height }));

    if (!pieces.length) {
        toast('Nothing on the sheet to arrange.');

        return;
    }

    const { at, over } = packed(
        pieces,
        sheet,
        Math.max(0, arrangeGap.value || 0) * UNITS_PER_MM,
    );
    board.updateEach(new Map(at));

    if (over.length) {
        toast.warning(
            `${at.size} arranged; ${over.length} don't fit on the sheet and stay where they were.`,
        );
    } else {
        toast.success(
            `${at.size} part${at.size === 1 ? '' : 's'} arranged on the sheet.`,
        );
    }
};

// ---- in from elsewhere ----

// An SVG drawn in another program, put on the sheet: red cut, blue scored,
// black engraved (svgIn.ts), each kind as one path, where the sheet starts
const svgFile = ref<HTMLInputElement | null>(null);
const bringIn = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file || !props.board) {
        return;
    }

    try {
        // A DXF is turned over on this drawing's sheet, so one sent out comes back where it was
        const text = await file.text();
        const read = /\.dxf$/i.test(file.name)
            ? readDxf(text, props.cad.height)
            : readSvg(text);
        const sheet = props.board.items.value.find(
            (item) => item.kind === 'frame' && item.locked,
        );
        const [ox, oy] = sheet ? [sheet.x, sheet.y] : [0, 0];
        const onSheet = (contour: Contour): Contour =>
            contour.map(([x, y]) => [
                ox + x * UNITS_PER_MM,
                oy + y * UNITS_PER_MM,
            ]);
        const board = props.board;
        const items = read.flatMap(({ op, outlines }) => {
            const made = [];

            if (outlines.closed.length) {
                made.push(
                    Object.assign(
                        board.makeItem('path', 0, 0, LASER[op]),
                        asPath(outlines.closed.map(onSheet)),
                        // Named for where it came from, in the layers
                        { laser: op, text: `${file.name} · ${op}` },
                    ),
                );
            }

            // Lines that don't close stay open: a slit, a fold
            if (outlines.open.length) {
                const shape = asPath(outlines.open.map(onSheet));
                made.push(
                    Object.assign(
                        board.makeItem('path', 0, 0, LASER[op]),
                        shape,
                        {
                            d: shape.d.replace(/ Z/g, ''),
                            laser: op,
                            text: `${file.name} · ${op}`,
                        },
                    ),
                );
            }

            return made;
        });

        if (!items.length) {
            toast.error(
                'Nothing to cut in that SVG: no paths, shapes or lines.',
            );

            return;
        }

        board.place(items);
        toast.success(
            `${file.name} brought in: ${read.map(({ op, outlines }) => `${outlines.closed.length + outlines.open.length} to ${op}`).join(', ')}.`,
        );
    } catch (thrown) {
        toast.error((thrown as Error).message);
    }
};

// ---- out to the laser ----

const exporting = ref(false);

const fileOf = (format: 'svg' | 'dxf') =>
    exportCad(
        props.board?.items.value ?? [],
        props.cad,
        props.title,
        format,
        tabs.value,
        laser.value.lines ?? {},
    );

const toDrive = async (format: 'svg' | 'dxf') => {
    exporting.value = true;

    try {
        const stored = await uploadToDrive(await fileOf(format));
        toast.success(`${stored.name} is in the Drive.`);
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        exporting.value = false;
    }
};

const download = async (format: 'svg' | 'dxf') => {
    exporting.value = true;

    try {
        const file = await fileOf(format);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } finally {
        exporting.value = false;
    }
};
</script>

<template>
    <div class="flex items-center gap-1" data-test="cad-bar">
        <Tip text="The sheet">
            <span class="inline-flex">
                <Popover>
                    <PopoverTrigger as-child>
                        <Button variant="ghost" size="sm" data-test="cad-sheet">
                            <LayoutPanelLeft />
                            <span class="max-md:sr-only"
                                >{{ cad.width }} × {{ cad.height }}</span
                            >
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent
                        class="w-72 space-y-3"
                        align="end"
                        @open-auto-focus="measureJob"
                    >
                        <div class="grid grid-cols-2 gap-2">
                            <label
                                v-for="field in SHEET_FIELDS"
                                :key="field.key"
                                class="text-muted-foreground space-y-1 text-xs"
                            >
                                {{ field.label }}
                                <NumberField
                                    :model-value="sheet[field.key]"
                                    :label="field.label"
                                    :min="field.min"
                                    :step="0.05"
                                    :disabled="!canChange"
                                    :data-test="`cad-sheet-${field.key}`"
                                    @update:model-value="
                                        sheet[field.key] = Number($event) || 0
                                    "
                                />
                            </label>
                        </div>
                        <label
                            class="text-muted-foreground block space-y-1 text-xs"
                        >
                            What it is
                            <MaterialPick
                                v-model="sheet.material"
                                :disabled="!canChange"
                                @chosen="choseMaterial"
                            />
                        </label>
                        <Button
                            v-if="canChange"
                            size="sm"
                            class="w-full"
                            data-test="cad-sheet-save"
                            @click="saveSheet"
                            >Keep</Button
                        >
                        <button
                            v-if="canChange"
                            type="button"
                            class="text-muted-foreground hover:text-foreground w-full text-xs"
                            data-test="cad-material-keep"
                            @click="namingMaterial = true"
                        >
                            Save these as my material, for any drawing
                        </button>
                        <!-- The parts put side by side on the sheet -->
                        <div
                            v-if="board && canChange"
                            class="flex items-end gap-2 border-t pt-3 text-xs"
                        >
                            <label class="grid w-20 gap-1 font-medium">
                                Gap (mm)
                                <NumberField
                                    v-model="arrangeGap"
                                    label="Gap between parts in millimetres"
                                    :min="0"
                                    :max="50"
                                    :step="0.5"
                                    compact
                                    data-test="cad-arrange-gap"
                                />
                            </label>
                            <Button
                                size="sm"
                                variant="outline"
                                class="flex-1"
                                data-test="cad-arrange"
                                @click="arrange"
                            >
                                Arrange the parts
                            </Button>
                        </div>
                        <!-- What this job comes to, at the speed the laser runs -->
                        <div
                            class="grid gap-2 border-t pt-3 text-xs"
                            data-test="cad-job"
                        >
                            <div class="grid grid-cols-2 gap-2">
                                <label class="grid gap-1 font-medium">
                                    Speed (mm/s)
                                    <NumberField
                                        v-model="laser.speed"
                                        label="Speed in millimetres a second"
                                        :min="1"
                                        :max="2000"
                                        compact
                                        data-test="cad-speed"
                                    />
                                </label>
                                <label class="grid gap-1 font-medium">
                                    Passes
                                    <NumberField
                                        v-model="laser.passes"
                                        label="Passes"
                                        :min="1"
                                        :max="50"
                                        compact
                                        data-test="cad-passes"
                                    />
                                </label>
                                <label class="grid gap-1 font-medium">
                                    Holding tabs
                                    <NumberField
                                        v-model="laser.tabs"
                                        label="Holding tabs on each part"
                                        :min="0"
                                        :max="12"
                                        compact
                                        data-test="cad-tabs"
                                    />
                                </label>
                                <label class="grid gap-1 font-medium">
                                    Tab width (mm)
                                    <NumberField
                                        v-model="laser.tabWidth"
                                        label="Tab width in millimetres"
                                        :min="0.1"
                                        :max="5"
                                        :step="0.1"
                                        compact
                                        data-test="cad-tab-width"
                                    />
                                </label>
                            </div>
                            <!-- Folded until wanted: each kind of line its own -->
                            <details
                                class="rounded-md border px-2 py-1.5"
                                data-test="cad-lines"
                                :open="lineNotes(laser.lines).length > 0"
                            >
                                <summary class="cursor-pointer font-medium">
                                    Each kind of line
                                </summary>
                                <p class="text-muted-foreground mt-1">
                                    Its own speed, passes and power, when it
                                    differs. Noted in the file for your laser
                                    software's layers; empty is as above.
                                </p>
                                <div
                                    class="mt-2 grid grid-cols-[auto_1fr_1fr_1fr] items-center gap-1"
                                >
                                    <span />
                                    <span class="text-muted-foreground"
                                        >mm/s</span
                                    >
                                    <span class="text-muted-foreground"
                                        >Passes</span
                                    >
                                    <span class="text-muted-foreground"
                                        >Power %</span
                                    >
                                    <template
                                        v-for="op in [
                                            'cut',
                                            'score',
                                            'engrave',
                                        ] as const"
                                        :key="op"
                                    >
                                        <span class="font-medium capitalize">{{
                                            op
                                        }}</span>
                                        <input
                                            v-for="field in [
                                                'speed',
                                                'passes',
                                                'power',
                                            ] as const"
                                            :key="field"
                                            type="number"
                                            min="0"
                                            placeholder="same"
                                            class="bg-background h-7 w-full min-w-0 rounded-md border px-1.5"
                                            :aria-label="`${op} ${field}`"
                                            :data-test="`cad-line-${op}-${field}`"
                                            :value="
                                                laser.lines?.[op]?.[field] ?? ''
                                            "
                                            @change="
                                                setLine(
                                                    op,
                                                    field,
                                                    (
                                                        $event.target as HTMLInputElement
                                                    ).value,
                                                )
                                            "
                                        />
                                    </template>
                                </div>
                            </details>
                            <p
                                v-if="measures"
                                class="text-muted-foreground"
                                data-test="cad-job-measures"
                            >
                                Cuts {{ inMetres(measures.cut) }}, scores
                                {{ inMetres(measures.score) }}: about
                                {{ jobTime }}, not counting moves between shapes
                                or engraving.
                            </p>
                        </div>
                    </PopoverContent>
                </Popover>
            </span>
        </Tip>

        <Tip v-if="canChange" text="A box with finger joints">
            <Button
                variant="ghost"
                size="sm"
                data-test="cad-box"
                @click="boxing = true"
            >
                <PackageOpen />
                <span class="max-md:sr-only">Box</span>
            </Button>
        </Tip>

        <Tip
            v-if="canChange"
            text="An SVG or DXF drawn elsewhere: red (or a CUT layer) is cut, blue (SCORE) scored, black (ENGRAVE) engraved"
        >
            <Button
                variant="ghost"
                size="sm"
                data-test="cad-bring-svg"
                @click="svgFile?.click()"
            >
                <FileUp />
                <span class="max-md:sr-only">Bring in</span>
            </Button>
        </Tip>
        <input
            ref="svgFile"
            type="file"
            accept=".svg,.dxf,image/svg+xml,image/vnd.dxf"
            class="hidden"
            data-test="cad-svg-file"
            @change="bringIn"
        />

        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <Button size="sm" :disabled="exporting" data-test="cad-export">
                    <LoaderCircle v-if="exporting" class="animate-spin" />
                    <Download v-else />
                    <span class="max-md:sr-only">For the laser</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-56">
                <DropdownMenuLabel
                    >In millimetres, kerf allowed for</DropdownMenuLabel
                >
                <DropdownMenuItem data-test="cad-svg" @select="download('svg')">
                    <Download class="size-4" /> Download SVG
                </DropdownMenuItem>
                <DropdownMenuItem data-test="cad-dxf" @select="download('dxf')">
                    <Download class="size-4" /> Download DXF
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    data-test="cad-svg-drive"
                    @select="toDrive('svg')"
                >
                    <HardDrive class="size-4" /> SVG to the Drive
                </DropdownMenuItem>
                <DropdownMenuItem
                    data-test="cad-dxf-drive"
                    @select="toDrive('dxf')"
                >
                    <HardDrive class="size-4" /> DXF to the Drive
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>

        <BoxMakerDialog
            v-if="board && canChange"
            v-model:open="boxing"
            :board="board"
            :cad="cad"
            :title="title"
        />
        <NameDialog
            v-model:open="namingMaterial"
            title="Keep as my material"
            submit-label="Keep"
            :initial="materialOf(sheet.material).label"
            @submit="keepAsMine"
        />
    </div>
</template>
