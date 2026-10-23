<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { FileUp, LoaderCircle } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import NumberField from '@/components/common/NumberField.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { useBoard } from '@/features/boards/canvas/useBoard';
import type { BoardSpec } from '@/features/designs/lib/enclosure';
import { BOARDS } from '@/features/designs/lib/enclosure';
import { boardFromKicad } from '@/features/designs/lib/kicad';
import { owned } from '@/lib/projects';
import { store as designStore } from '@/routes/designs';
import { store as projectDesignStore } from '@/routes/projects/designs';
import { asPath } from './combine';
import type { BoxChoice } from './box';
import { assembled, boxPanels, boxRound, laidOut } from './box';
import type { CadSettings } from './context';
import { LASER, UNITS_PER_MM } from './context';
import { materialOf } from './materials';

// A box with finger joints, from its outside size and the sheet's thickness
// -- or round a board (one of the usual ones, or a KiCad file), with holes
// for its screws and ports -- laid out flat on the sheet as cut lines. It
// can be seen built, too: a 3D design of the panels put together, the board
// inside, in the sheet's colour.
const open = defineModel<boolean>('open', { required: true });
const props = defineProps<{
    board: ReturnType<typeof useBoard>;
    cad: CadSettings;
    title: string;
}>();

const size = ref({ width: 100, depth: 60, height: 40, finger: 10 });
const lidless = ref(false);
const built = ref(true);
const making = ref(false);
const round = ref('none');
const kicad = ref<BoardSpec | null>(null);
const material = computed(() => materialOf(props.cad.material));

const pcb = computed<BoardSpec | null>(() =>
    round.value === 'kicad'
        ? kicad.value
        : (BOARDS.find((one) => one.key === round.value) ?? null),
);

/** The box as it will be made: round the board when there is one. */
const choice = computed<BoxChoice>(() =>
    pcb.value
        ? boxRound(
              pcb.value,
              props.cad.thickness,
              size.value.finger,
              lidless.value,
          )
        : {
              ...size.value,
              thickness: props.cad.thickness,
              open: lidless.value,
          },
);

const FIELDS = [
    { key: 'width', label: 'Width (mm)' },
    { key: 'depth', label: 'Depth (mm)' },
    { key: 'height', label: 'Height (mm)' },
    { key: 'finger', label: 'Finger (mm)' },
] as const;

const fileInput = ref<HTMLInputElement | null>(null);

const readKicad = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file) {
        return;
    }

    const read = boardFromKicad(
        await file.text(),
        file.name.replace(/\.kicad_pcb$/i, ''),
    );

    if (!read) {
        toast.error(
            'That file has no board outline (Edge.Cuts) to make a box round.',
        );

        return;
    }

    kicad.value = read;
    round.value = 'kicad';
};

const make = async () => {
    making.value = true;

    try {
        const panels = await boxPanels(choice.value);
        const sheet = props.board.items.value.find(
            (item) => item.kind === 'frame' && item.locked,
        );
        const [ox, oy] = sheet ? [sheet.x, sheet.y] : [0, 0];

        props.board.place(
            laidOut(panels, props.cad.width).map((panel) =>
                Object.assign(
                    props.board.makeItem('path', 0, 0, LASER.cut),
                    asPath(
                        panel.contours.map((contour) =>
                            contour.map(
                                ([x, y]) =>
                                    [
                                        ox + x * UNITS_PER_MM,
                                        oy + y * UNITS_PER_MM,
                                    ] as [number, number],
                            ),
                        ),
                    ),
                    { laser: 'cut' as const, text: panel.name },
                ),
            ),
        );
        open.value = false;

        // And put together, to see: a design beside the drawing
        if (built.value) {
            router.post(owned(designStore, projectDesignStore).url(), {
                title: `${props.title || 'Box'}, built`,
                source: assembled(
                    choice.value,
                    panels,
                    material.value,
                    pcb.value ?? undefined,
                ),
            });
        }
    } finally {
        making.value = false;
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-md" data-test="box-maker">
            <DialogHeader>
                <DialogTitle>A box with finger joints</DialogTitle>
                <DialogDescription>
                    The fingers are as deep as the sheet is thick ({{
                        cad.thickness
                    }}
                    mm {{ material.label.toLowerCase() }}). Laid out on the
                    sheet to cut.
                </DialogDescription>
            </DialogHeader>

            <div class="space-y-1.5">
                <div class="text-sm font-medium">Round a board</div>
                <Select v-model="round">
                    <SelectTrigger class="w-full" data-test="box-round">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="none"
                            >No board: a size of my own</SelectItem
                        >
                        <SelectSeparator />
                        <SelectItem
                            v-for="one in BOARDS"
                            :key="one.key"
                            :value="one.key"
                        >
                            {{ one.name }}
                        </SelectItem>
                        <SelectItem v-if="kicad" value="kicad"
                            >{{ kicad.name }} (KiCad)</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Button
                    variant="link"
                    size="sm"
                    class="h-auto p-0"
                    data-test="box-kicad"
                    @click="fileInput?.click()"
                >
                    <FileUp class="size-3.5" /> From a KiCad board file
                </Button>
                <input
                    ref="fileInput"
                    type="file"
                    accept=".kicad_pcb"
                    class="hidden"
                    @change="readKicad"
                />
            </div>

            <div
                v-if="pcb"
                class="text-muted-foreground text-sm"
                data-test="box-round-size"
            >
                {{ Math.round(choice.width * 10) / 10 }} ×
                {{ Math.round(choice.depth * 10) / 10 }} ×
                {{ Math.round(choice.height * 10) / 10 }} mm outside: a hole
                under each of its {{ pcb.holes.length }} screws, and in the
                walls for
                {{
                    pcb.ports.length
                        ? pcb.ports
                              .map((port) => port.name.replace('_', ' '))
                              .join(', ')
                        : 'nothing (add port holes by hand)'
                }}.
            </div>
            <div v-else class="grid grid-cols-2 gap-3">
                <label
                    v-for="field in FIELDS"
                    :key="field.key"
                    class="text-muted-foreground space-y-1 text-xs"
                >
                    {{ field.label }}
                    <NumberField
                        :model-value="size[field.key]"
                        :label="field.label"
                        :min="field.key === 'finger' ? 2 : 10"
                        :max="1000"
                        :data-test="`box-${field.key}`"
                        @update:model-value="
                            size[field.key] = Number($event) || 0
                        "
                    />
                </label>
            </div>

            <p
                v-if="!material.joints"
                class="text-sm text-amber-700 dark:text-amber-400"
            >
                {{ material.label }} is usually sewn rather than jointed: draw
                its parts and give them stitch holes instead.
            </p>

            <label class="flex items-center gap-2 text-sm">
                <Switch v-model="lidless" data-test="box-open" />
                Open at the top
            </label>
            <label class="flex items-center gap-2 text-sm">
                <Switch v-model="built" data-test="box-built" />
                And see it built in 3D
            </label>

            <DialogFooter>
                <Button :disabled="making" data-test="box-make" @click="make">
                    <LoaderCircle v-if="making" class="size-4 animate-spin" />
                    Make the box
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
