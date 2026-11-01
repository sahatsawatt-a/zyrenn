<script setup lang="ts">
import { Maximize2, Pencil } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { writtenValue } from '@/features/boards/circuit/symbols';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import ArtEditor from '@/features/circuits/ArtEditor.vue';
import { markedOf } from '@/features/circuits/catalogue';
import type { PartRecord } from '@/features/circuits/catalogue';
import { artOf } from '@/features/circuits/edits';
import LightTint from '@/features/circuits/LightTint.vue';
import MarkingChip from '@/features/circuits/MarkingChip.vue';
import { modelOf } from '@/features/circuits/models';
import { shines, tints } from '@/features/circuits/motion';
import type { Tint } from '@/features/circuits/motion';
import PartModel from '@/features/circuits/PartModel.vue';
import PartModelDialog from '@/features/circuits/PartModelDialog.vue';
import RoomLights from '@/features/circuits/RoomLights.vue';
import SeeItWork from '@/features/circuits/SeeItWork.vue';
import { symbolPicture } from '@/features/circuits/symbolPicture';
import { edited as editedParts } from '@/features/designs/system/edited';
import { changedNote, isDesign } from './list';
import type { Changed, Model } from './list';
import PartModelEditor from './PartModelEditor.vue';

// How a part looks, at the top of its page: drawn on a breadboard, its
// symbol on a schematic and its 3D side by side, at the value chosen to see
// it at; an admin changes its drawing or its 3D here.

const props = defineProps<{
    model: Model;
    title: string;
    record: PartRecord | null;
    symbol: SymbolDef | null;
    schematic: SymbolDef | null;
    canEdit: boolean;
    changedArt: Changed | null;
    changedModel: Changed | null;
}>();
const emit = defineEmits<{ done: []; pick: [key: string] }>();

// Changing it in place: which part of it, while an admin does
const editing = defineModel<'about' | 'drawing' | 'model' | null>('editing', {
    required: true,
});
// Drawn at a value it comes in: the one chosen to see it at
const drawnAt = defineModel<string>('drawnAt', { required: true });
const tint = defineModel<Tint>('tint', { required: true });

// Its 3D as large as the window lets it be, and shown working -- in the
// dark, if it shines, lit as soon as the lights go out
const larger = ref(false);
const playing = ref(false);
const lightsOut = ref(false);
watch(lightsOut, (out) => out && (playing.value = true));
watch(
    () => props.model.key,
    () => {
        playing.value = false;
        lightsOut.value = false;
    },
);

const drawingValues = computed(() =>
    (props.symbol?.choices ?? []).map((value) => ({
        value,
        label: props.symbol ? writtenValue(props.symbol, value) : value,
    })),
);
const drawn = computed(() => {
    // Drawn again when the changes come in
    void editedParts.value;

    return props.symbol ? artOf(props.symbol, drawnAt.value) : '';
});
const markedNow = computed(() => markedOf(props.model.key, drawnAt.value));
// How many pictures of it there are side by side: on a breadboard, on a
// schematic, in 3D
const lookPanes = computed(
    () => 1 + (props.symbol?.art ? 1 : 0) + (props.schematic ? 1 : 0),
);
const modelAt = computed(() => {
    void editedParts.value;

    return modelOf(props.model.key, drawnAt.value) ?? '';
});
</script>

<template>
    <section class="space-y-3" data-test="part-look">
        <ArtEditor
            v-if="editing === 'drawing' && symbol"
            :symbol="symbol"
            :changed="changedArt"
            @close="emit('done')"
        />
        <PartModelEditor
            v-else-if="editing === 'model'"
            :name="model.key"
            :title="isDesign(model) ? model.title : `${model.title} in 3D`"
            :source="model.source"
            :changed="!!changedModel"
            @close="emit('done')"
        />
        <template v-else>
            <div class="flex flex-wrap items-center gap-2">
                <PickOrAdd
                    v-if="drawingValues.length"
                    v-model="drawnAt"
                    :options="drawingValues"
                    :adding="false"
                    label="Shown at"
                    class="h-8 w-40 px-2 text-xs"
                    data-test="part-drawn-at"
                />
                <MarkingChip :marked="markedNow" />
                <template v-if="canEdit">
                    <Button
                        v-if="symbol?.art"
                        size="sm"
                        variant="outline"
                        data-test="part-edit-drawing"
                        @click="editing = 'drawing'"
                    >
                        <Pencil /> Change its drawing
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        data-test="part-edit-model"
                        @click="editing = 'model'"
                    >
                        <Pencil /> Change it in 3D
                    </Button>
                </template>
                <Badge v-if="changedArt" variant="secondary"
                    >Drawing: {{ changedNote(changedArt) }}</Badge
                >
                <Badge
                    v-if="changedModel"
                    variant="secondary"
                    data-test="part-changed-model"
                    >3D: {{ changedNote(changedModel) }}</Badge
                >
            </div>

            <!-- How the value shown is marked, in words -->
            <p v-if="markedNow" class="text-sm" data-test="part-value-reads">
                {{ markedNow.said }}
            </p>

            <!-- On a breadboard, on a schematic and in the hand, side by side -->
            <div
                class="grid gap-3"
                :class="{
                    'sm:grid-cols-2': lookPanes === 2,
                    'grid-cols-2 lg:grid-cols-3': lookPanes === 3,
                }"
            >
                <figure v-if="symbol?.art" class="space-y-1">
                    <!-- Drawn from the part's own record, or an admin's checked SVG -->
                    <div
                        class="flex aspect-[4/3] items-center justify-center rounded-lg border bg-[#f4f2ec] p-4 [&>svg]:h-auto [&>svg]:max-h-full [&>svg]:w-full"
                        data-test="part-drawing"
                        v-html="drawn"
                    />
                    <figcaption class="text-muted-foreground text-xs">
                        On a breadboard, {{ symbol.width }} ×
                        {{ symbol.height }}: a hole is 20 across.
                    </figcaption>
                </figure>
                <!-- Its symbol on a schematic: any part of its kind -->
                <figure
                    v-if="schematic"
                    class="space-y-1"
                    data-test="part-schematic"
                >
                    <div
                        class="text-foreground flex aspect-[4/3] items-center justify-center rounded-lg border p-6 [&>svg]:h-auto [&>svg]:max-h-full [&>svg]:w-full"
                        v-html="symbolPicture(schematic)"
                    />
                    <figcaption class="text-muted-foreground text-xs">
                        On a schematic, a
                        <button
                            type="button"
                            class="text-foreground underline underline-offset-2"
                            @click="emit('pick', `symbol:${schematic.id}`)"
                        >
                            {{ schematic.label.toLowerCase() }}</button
                        >: the symbol for any part of its kind.
                    </figcaption>
                </figure>
                <figure
                    class="space-y-1"
                    :class="{
                        'col-span-2 lg:col-span-1': lookPanes === 3,
                    }"
                >
                    <div
                        class="relative aspect-[4/3] overflow-hidden rounded-lg border"
                        data-test="part-model-view"
                    >
                        <PartModel
                            :key="`${model.key}-${drawnAt}`"
                            :source="modelAt || model.source"
                            :motion="record?.motion"
                            :playing="playing"
                            :lights-out="lightsOut"
                            :tint="tint"
                        />
                        <div class="absolute top-2 right-2 flex gap-1">
                            <LightTint
                                v-if="tints(record?.motion)"
                                v-model="tint"
                            />
                            <RoomLights
                                v-if="shines(record?.motion)"
                                v-model="lightsOut"
                            />
                            <SeeItWork
                                v-if="record?.motion?.length"
                                v-model="playing"
                            />
                            <Button
                                variant="secondary"
                                size="icon-sm"
                                class="opacity-80 hover:opacity-100"
                                aria-label="See it larger"
                                data-test="part-model-larger"
                                @click="larger = true"
                            >
                                <Maximize2 />
                            </Button>
                        </div>
                    </div>
                    <PartModelDialog
                        v-model:open="larger"
                        v-model:playing="playing"
                        v-model:lights-out="lightsOut"
                        v-model:tint="tint"
                        :title="title"
                        :about="model.about"
                        :source="modelAt || model.source"
                        :motion="record?.motion"
                    />
                    <figcaption class="text-muted-foreground text-xs">
                        {{ model.about }}
                    </figcaption>
                </figure>
            </div>
        </template>
    </section>
</template>
