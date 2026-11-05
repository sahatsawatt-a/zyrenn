<script setup lang="ts">
import { Head, Link, router } from '@inertiajs/vue3';
import { LoaderCircle, PencilRuler, Plus } from '@lucide/vue';
import { ref } from 'vue';
import EmptyState from '@/components/common/EmptyState.vue';
import NumberField from '@/components/common/NumberField.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import MaterialPick from '@/features/cad/MaterialPick.vue';
import type { CadSettings } from '@/features/cad/context';
import { SHEETS } from '@/features/cad/context';
import { canChange, owned } from '@/lib/projects';
import { formatRelativeTime } from '@/lib/utils';
import { show, store } from '@/routes/cad';
import { store as projectStore } from '@/routes/projects/cad';

// The drawings of parts to laser-cut, newest first, and a new one on a sheet
// of a size chosen. Each is a board drawn to the millimetre (#97).
defineProps<{
    drawings: {
        ref_id: string;
        title: string;
        sheet: CadSettings;
        parts: number;
        updated_at: string;
        edited_by: string | null;
    }[];
}>();

// A drawing made, renamed or deleted elsewhere shows here too: they are boards
useSpaceChanges(['boards'], ['drawings']);

const editable = canChange();
// Opened from New on the dashboard: asks straight away
const starting = ref(new URLSearchParams(window.location.search).has('new'));
const making = ref(false);
const fresh = ref({
    title: '',
    sheet: '0',
    width: SHEETS[0].width,
    height: SHEETS[0].height,
    thickness: 3,
    material: 'plywood',
    kerf: 0.15,
});

const chooseSheet = (at: string) => {
    fresh.value.sheet = at;

    if (at !== 'own') {
        fresh.value.width = SHEETS[Number(at)].width;
        fresh.value.height = SHEETS[Number(at)].height;
    }
};

const make = () => {
    making.value = true;
    const { title, width, height, thickness, material, kerf } = fresh.value;
    router.post(
        owned(store, projectStore).url(),
        { title, width, height, thickness, material, kerf },
        { onFinish: () => (making.value = false) },
    );
};
</script>

<template>
    <Head title="Laser CAD" />

    <div class="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
        <PageHeader
            :icon="PencilRuler"
            title="Laser CAD"
            description="Parts drawn to the millimetre on a sheet, cut, scored or engraved by a laser."
        >
            <Button
                v-if="editable"
                data-test="cad-new"
                @click="starting = true"
            >
                <Plus />
                New drawing
            </Button>
        </PageHeader>

        <div
            v-if="drawings.length"
            class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
            <Link
                v-for="drawing in drawings"
                :key="drawing.ref_id"
                :href="show(drawing.ref_id)"
                class="bg-card hover:border-primary/40 flex flex-col gap-2 rounded-xl border p-4 transition-all hover:shadow-sm"
                data-test="cad-drawing"
            >
                <span class="truncate font-medium">{{
                    drawing.title || 'Untitled drawing'
                }}</span>
                <span class="text-muted-foreground text-xs">
                    {{ drawing.sheet.width }} × {{ drawing.sheet.height }} mm,
                    {{ drawing.sheet.thickness }} mm
                    {{ drawing.sheet.material }}
                </span>
                <span class="text-muted-foreground mt-auto text-xs">
                    {{ drawing.parts }}
                    {{ drawing.parts === 1 ? 'part' : 'parts' }} ·
                    {{ formatRelativeTime(drawing.updated_at) }}
                    <template v-if="drawing.edited_by">
                        · {{ drawing.edited_by }}</template
                    >
                </span>
            </Link>
        </div>

        <EmptyState v-else :icon="PencilRuler" title="No drawings yet">
            <p class="text-muted-foreground text-sm">
                Draw parts on a sheet to the millimetre, join and cut them into
                one, and send them to the laser as SVG or DXF.
            </p>
        </EmptyState>
    </div>

    <Dialog v-model:open="starting">
        <DialogContent class="sm:max-w-md" data-test="cad-new-dialog">
            <DialogHeader>
                <DialogTitle>A new drawing</DialogTitle>
                <DialogDescription>
                    The sheet it is cut from: change it any time.
                </DialogDescription>
            </DialogHeader>
            <div class="space-y-3">
                <Input
                    v-model="fresh.title"
                    placeholder="Untitled drawing"
                    aria-label="Title"
                />
                <Select
                    :model-value="fresh.sheet"
                    @update:model-value="chooseSheet(String($event))"
                >
                    <SelectTrigger class="w-full" data-test="cad-new-sheet">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="(one, at) in SHEETS"
                            :key="one.label"
                            :value="String(at)"
                        >
                            {{ one.label }}
                        </SelectItem>
                        <SelectItem value="own">My own size</SelectItem>
                    </SelectContent>
                </Select>
                <div class="grid grid-cols-3 gap-2">
                    <label
                        v-for="field in [
                            { key: 'width', label: 'Width (mm)' },
                            { key: 'height', label: 'Height (mm)' },
                            { key: 'thickness', label: 'Thick (mm)' },
                        ] as const"
                        :key="field.key"
                        class="text-muted-foreground space-y-1 text-xs"
                    >
                        {{ field.label }}
                        <NumberField
                            :model-value="fresh[field.key]"
                            :label="field.label"
                            :min="0.1"
                            :disabled="
                                field.key !== 'thickness' &&
                                fresh.sheet !== 'own'
                            "
                            @update:model-value="
                                fresh[field.key] = Number($event) || 0
                            "
                        />
                    </label>
                </div>
                <MaterialPick
                    v-model="fresh.material"
                    @chosen="
                        fresh.thickness = $event.thickness;
                        fresh.kerf = $event.kerf;
                    "
                />
            </div>
            <DialogFooter>
                <Button
                    :disabled="making"
                    data-test="cad-new-make"
                    @click="make"
                >
                    <LoaderCircle v-if="making" class="size-4 animate-spin" />
                    Start drawing
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
