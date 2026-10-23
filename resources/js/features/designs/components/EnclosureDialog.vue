<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { FileUp, LoaderCircle } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import NumberField from '@/components/common/NumberField.vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { owned } from '@/lib/projects';
import { store } from '@/routes/designs';
import { store as projectStore } from '@/routes/projects/designs';
import type { BoardSpec } from '../lib/enclosure';
import { BOARDS, enclosureSource } from '../lib/enclosure';
import { boardFromKicad } from '../lib/kicad';

// The enclosure maker: a board -- one of the usual ones, a KiCad board file,
// or a size typed in -- and how its case should be, made into a design with
// a slider for each size, to change from there.
const open = defineModel<boolean>('open', { required: true });
const props = defineProps<{ folder: string | null }>();

const choice = ref<string>(BOARDS[0].key);
const kicad = ref<BoardSpec | null>(null);
const own = ref({ width: 60, depth: 40, tallest: 10 });
const ports = ref<string[]>([]);
const wall = ref(2);
const clearance = ref(0.5);
const headroom = ref(5);
const vents = ref(true);
const making = ref(false);

const board = computed<BoardSpec>(() => {
    if (choice.value === 'kicad' && kicad.value) {
        return kicad.value;
    }

    if (choice.value === 'own') {
        return {
            key: 'own',
            name: `a ${own.value.width} × ${own.value.depth} mm board`,
            width: own.value.width,
            depth: own.value.depth,
            thickness: 1.6,
            holes: [],
            ports: [],
            tallest: own.value.tallest,
        };
    }

    return BOARDS.find((one) => one.key === choice.value) ?? BOARDS[0];
});

// A board's ports are all offered, all chosen to begin with
watch(board, (now) => (ports.value = now.ports.map((port) => port.name)), {
    immediate: true,
});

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
            'That file has no board outline (Edge.Cuts) to make a case round.',
        );

        return;
    }

    kicad.value = read;
    choice.value = 'kicad';
};

const make = () => {
    making.value = true;
    router.post(
        owned(store, projectStore).url(),
        {
            title: `Case for ${board.value.name}`,
            source: enclosureSource({
                board: board.value,
                ports: ports.value,
                wall: wall.value,
                clearance: clearance.value,
                headroom: headroom.value,
                vents: vents.value,
            }),
            folder: props.folder,
        },
        { onFinish: () => (making.value = false) },
    );
};

const togglePort = (name: string, on: boolean) => {
    ports.value = on
        ? [...ports.value, name]
        : ports.value.filter((port) => port !== name);
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-lg" data-test="enclosure-maker">
            <DialogHeader>
                <DialogTitle>A case for a board</DialogTitle>
                <DialogDescription>
                    Made as a design with a slider for each size: change
                    anything after.
                </DialogDescription>
            </DialogHeader>

            <div class="space-y-4">
                <div class="space-y-1.5">
                    <div class="text-sm font-medium">Board</div>
                    <Select v-model="choice">
                        <SelectTrigger
                            class="w-full"
                            data-test="enclosure-board"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="one in BOARDS"
                                :key="one.key"
                                :value="one.key"
                            >
                                {{ one.name }}
                            </SelectItem>
                            <SelectSeparator />
                            <SelectItem v-if="kicad" value="kicad">
                                {{ kicad.name }} (KiCad)
                            </SelectItem>
                            <SelectItem value="own">My own size</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button
                        variant="link"
                        size="sm"
                        class="h-auto p-0"
                        data-test="enclosure-kicad"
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
                    <p class="text-muted-foreground text-xs">
                        {{ board.width }} × {{ board.depth }} mm,
                        {{
                            board.holes.length
                                ? `${board.holes.length} screw holes`
                                : 'no screw holes: it sits on ledges'
                        }}
                    </p>
                </div>

                <div v-if="choice === 'own'" class="grid grid-cols-3 gap-2">
                    <label
                        v-for="field in [
                            { key: 'width', label: 'Width (mm)', max: 300 },
                            { key: 'depth', label: 'Depth (mm)', max: 300 },
                            {
                                key: 'tallest',
                                label: 'Tallest part (mm)',
                                max: 80,
                            },
                        ] as const"
                        :key="field.key"
                        class="text-muted-foreground space-y-1 text-xs"
                    >
                        {{ field.label }}
                        <NumberField
                            :model-value="own[field.key]"
                            :label="field.label"
                            :min="0"
                            :max="field.max"
                            @update:model-value="
                                own[field.key] = Number($event) || 0
                            "
                        />
                    </label>
                </div>

                <div v-if="board.ports.length" class="space-y-1.5">
                    <div class="text-sm font-medium">Holes for</div>
                    <div class="flex flex-wrap gap-x-4 gap-y-2">
                        <label
                            v-for="port in board.ports"
                            :key="port.name"
                            class="flex items-center gap-2 text-sm"
                        >
                            <Checkbox
                                :model-value="ports.includes(port.name)"
                                :data-test="`enclosure-port-${port.name}`"
                                @update:model-value="
                                    togglePort(port.name, Boolean($event))
                                "
                            />
                            {{ port.name.replace('_', ' ') }}
                        </label>
                    </div>
                </div>

                <div class="grid gap-3 sm:grid-cols-3">
                    <div class="space-y-1">
                        <div class="text-muted-foreground text-xs">Wall</div>
                        <RangeField
                            v-model="wall"
                            label="Wall"
                            :min="1.2"
                            :max="4"
                            :step="0.2"
                            unit=" mm"
                        />
                    </div>
                    <div class="space-y-1">
                        <div class="text-muted-foreground text-xs">
                            Room round it
                        </div>
                        <RangeField
                            v-model="clearance"
                            label="Room round it"
                            :min="0.2"
                            :max="3"
                            :step="0.1"
                            unit=" mm"
                        />
                    </div>
                    <div class="space-y-1">
                        <div class="text-muted-foreground text-xs">
                            Room above
                        </div>
                        <RangeField
                            v-model="headroom"
                            label="Room above"
                            :min="2"
                            :max="30"
                            :step="1"
                            unit=" mm"
                        />
                    </div>
                </div>

                <label class="flex items-center gap-2 text-sm">
                    <Switch v-model="vents" data-test="enclosure-vents" />
                    Vents in the lid
                </label>
            </div>

            <DialogFooter>
                <Button
                    :disabled="making"
                    data-test="enclosure-make"
                    @click="make"
                >
                    <LoaderCircle v-if="making" class="size-4 animate-spin" />
                    Make the case
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
