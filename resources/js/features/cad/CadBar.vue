<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import {
    Download,
    HardDrive,
    LayoutPanelLeft,
    LoaderCircle,
    PackageOpen,
} from '@lucide/vue';
import { ref, watch } from 'vue';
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
import type { CadSettings } from './context';
import { UNITS_PER_MM } from './context';
import { exportCad, sheetOf } from './export';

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

// ---- out to the laser ----

const exporting = ref(false);

const fileOf = (format: 'svg' | 'dxf') =>
    exportCad(props.board?.items.value ?? [], props.cad, props.title, format);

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
                    <PopoverContent class="w-72 space-y-3" align="end">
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
                                @chosen="
                                    sheet.thickness = $event.thickness;
                                    sheet.kerf = $event.kerf;
                                "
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
    </div>
</template>
