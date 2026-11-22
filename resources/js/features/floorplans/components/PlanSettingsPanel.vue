<script setup lang="ts">
// A floor plan's panel with nothing picked (#140): its rooms and how big
// they are, what looks wrong by the usual rules, and the plan's own settings
// -- its storeys, how thick new walls are, the roof, north and where it is.
import { ChevronDown, CircleX, Plus, Trash2, TriangleAlert } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import Tip from '@/components/common/Tip.vue';
import type { Item } from '@/features/boards/model/items';
import { checkStorey } from '../checks';
import { useRoomTypes } from '../useRoomTypes';
import type { PlanContext } from '../context';
import type { PlanSettings, Storey } from '../model';
import { areaText, lengthText, storeyOf, withHeight } from '../model';
import PlanNumber from './PlanNumber.vue';
import PlanSelect from './PlanSelect.vue';
import { ROOFS, ROOF_FINISHES, WALL_FINISHES } from './choices';

const props = defineProps<{
    plan: PlanContext;
    items: Item[];
    editable: boolean;
}>();

const emit = defineEmits<{
    settings: [changes: Partial<PlanSettings>];
    addStorey: [copyWalls: boolean];
    pick: [id: string];
    /** A room with no name yet, to be given one where its name goes. */
    name: [at: { x: number; y: number }];
}>();

const settings = computed(() => props.plan.settings.value);
const shape = computed(() => props.plan.shape.value);

const rooms = computed(() =>
    shape.value.rooms.map((room, index) => ({
        key: room.room?.id ?? `open${index}`,
        id: room.room?.id ?? null,
        name: room.room?.text || 'Unnamed room',
        area: areaText(room.area),
        at: room.label,
    })),
);

const findings = computed(() =>
    checkStorey(
        settings.value,
        props.plan.storey.value,
        shape.value.rooms,
        shape.value.walls,
        shape.value.pieces.openings,
        shape.value.pieces.stairs,
        shape.value.pieces.furniture,
    ),
);

// Walls lying on each other, made one in a click (#187)
const roomTypes = useRoomTypes();
const overlaps = computed(() =>
    props.editable && roomTypes ? roomTypes.overlaps() : 0,
);

const checksOpen = ref(false);
const moreOpen = ref(false);
const copyWalls = ref(true);

const setStorey = (id: string, patch: Partial<Storey>) =>
    emit('settings', {
        storeys: settings.value.storeys.map((one) =>
            one.id === id ? { ...one, ...patch } : one,
        ),
    });

// A storey made taller or lower carries the storeys above it with it
const setHeight = (id: string, height: number) =>
    emit('settings', {
        storeys: withHeight(settings.value.storeys, id, height),
    });

const empty = (id: string) =>
    !props.items.some((item) => storeyOf(item) === id);

const removeStorey = (id: string) => {
    if (settings.value.storeys.length > 1 && empty(id)) {
        emit('settings', {
            storeys: settings.value.storeys.filter((one) => one.id !== id),
        });
    }
};

const sorted = computed(() =>
    [...settings.value.storeys].sort((a, b) => b.elevation - a.elevation),
);
</script>

<template>
    <div class="inspector-body plan-panel space-y-3" data-test="plan-settings">
        <!-- Its rooms and how big -->
        <div class="inspector-section space-y-1">
            <p class="inspector-label">
                Rooms on
                {{
                    settings.storeys.find((one) => one.id === plan.storey.value)
                        ?.name ?? 'this storey'
                }}
            </p>
            <p v-if="!rooms.length" class="plan-note" data-test="plan-no-rooms">
                Draw walls that close a space, or a room with the Room tool: its
                area shows here.
            </p>
            <button
                v-for="room in rooms"
                :key="room.key"
                type="button"
                class="hover:bg-muted flex w-full items-center justify-between rounded px-1 py-0.5 text-left text-xs"
                :data-test="`plan-room-${room.key}`"
                @click="
                    room.id
                        ? emit('pick', room.id)
                        : editable && emit('name', room.at)
                "
            >
                <span class="truncate">{{ room.name }}</span>
                <span class="text-muted-foreground tabular-nums">{{
                    room.area
                }}</span>
            </button>
            <div
                v-if="rooms.length"
                class="flex justify-between border-t pt-1 text-xs font-medium"
                data-test="plan-totals"
            >
                <span>Floor inside rooms</span>
                <span class="tabular-nums">{{ areaText(shape.net) }}</span>
            </div>
            <div
                v-if="shape.gross"
                class="text-muted-foreground flex justify-between text-xs"
            >
                <span>Built, to outside walls</span>
                <span class="tabular-nums">{{ areaText(shape.gross) }}</span>
            </div>
        </div>

        <!-- What is drawn wrong: always open, ringed on the plan too -->
        <div
            v-if="plan.mistakes.value.length"
            class="inspector-section"
            data-test="plan-mistakes"
        >
            <p
                class="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400"
            >
                <CircleX class="size-3.5" />
                {{ plan.mistakes.value.length }}
                {{ plan.mistakes.value.length === 1 ? 'mistake' : 'mistakes' }}
                in the drawing
            </p>
            <div class="mt-2 space-y-1.5">
                <button
                    v-for="(mistake, index) in plan.mistakes.value"
                    :key="index"
                    type="button"
                    class="block w-full text-left text-xs text-red-700 hover:underline dark:text-red-400"
                    :data-test="`plan-mistake-${index}`"
                    @click="emit('pick', mistake.id)"
                >
                    {{ mistake.text }}
                </button>
            </div>
            <Button
                v-if="overlaps"
                variant="outline"
                size="sm"
                class="mt-2 w-full"
                data-test="plan-merge-all"
                @click="roomTypes?.merge()"
            >
                Merge all walls lying on each other ({{ overlaps }})
            </Button>
        </div>

        <!-- What the usual rules would query -->
        <div v-if="findings.length" class="inspector-section">
            <button
                type="button"
                class="flex w-full items-center gap-1.5 text-xs"
                data-test="plan-checks"
                @click="checksOpen = !checksOpen"
            >
                <TriangleAlert class="size-3.5 text-amber-600" />
                <span class="flex-1 text-left"
                    >{{ findings.length }}
                    {{ findings.length === 1 ? 'thing' : 'things' }} to look
                    at</span
                >
                <ChevronDown
                    class="size-3.5 transition-transform"
                    :class="{ 'rotate-180': checksOpen }"
                />
            </button>
            <div v-if="checksOpen" class="mt-2 space-y-1.5">
                <button
                    v-for="(finding, index) in findings"
                    :key="index"
                    type="button"
                    class="block w-full text-left text-xs"
                    :class="
                        finding.level === 'warn'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-muted-foreground'
                    "
                    @click="finding.id && emit('pick', finding.id)"
                >
                    {{ finding.text }}
                </button>
                <p class="plan-note pt-1">
                    Rules of thumb from Thailand's building rules, to plan by.
                    Not a check of structure, the law or cost.
                </p>
            </div>
        </div>

        <!-- Storeys -->
        <div class="inspector-section space-y-1.5">
            <p class="inspector-label">Storeys</p>
            <div
                v-for="storey in sorted"
                :key="storey.id"
                class="space-y-1 border-b pb-1.5 last-of-type:border-b-0"
                :data-test="`plan-storey-${storey.id}`"
            >
                <div class="flex items-center gap-1.5">
                    <Input
                        :model-value="storey.name"
                        class="h-8 min-w-0 flex-1 text-xs"
                        aria-label="The storey's name"
                        :disabled="!editable"
                        @change="
                            (event: Event) =>
                                setStorey(storey.id, {
                                    name:
                                        (event.target as HTMLInputElement)
                                            .value || storey.name,
                                })
                        "
                    />
                    <Tip
                        :text="
                            empty(storey.id)
                                ? 'Remove this storey'
                                : 'Only an empty storey can be removed'
                        "
                    >
                        <Button
                            variant="ghost"
                            size="icon"
                            class="size-8"
                            :disabled="
                                !editable ||
                                settings.storeys.length < 2 ||
                                !empty(storey.id)
                            "
                            aria-label="Remove this storey"
                            @click="removeStorey(storey.id)"
                        >
                            <Trash2 class="size-3.5" />
                        </Button>
                    </Tip>
                </div>
                <PlanNumber
                    label="Floor to floor"
                    unit="cm"
                    :min="200"
                    :max="1000"
                    :model-value="storey.height"
                    :disabled="!editable"
                    :test="`plan-storey-height-${storey.id}`"
                    @update:model-value="
                        (height) => height && setHeight(storey.id, height)
                    "
                />
                <p class="text-muted-foreground text-[11px]">
                    Its floor at {{ lengthText(storey.elevation) }}, ceiling at
                    {{ lengthText(storey.elevation + storey.height) }}
                </p>
            </div>
            <PlanNumber
                label="Floor above ground"
                unit="cm"
                :min="0"
                :max="300"
                :model-value="settings.raised"
                :disabled="!editable"
                test="plan-raised"
                @update:model-value="
                    (raised) => raised !== null && emit('settings', { raised })
                "
            />
            <div
                v-if="editable && settings.storeys.length < 8"
                class="space-y-1.5"
            >
                <label
                    class="text-muted-foreground flex items-center gap-1.5 text-xs"
                >
                    <Switch
                        v-model="copyWalls"
                        aria-label="With the outside walls of the one below"
                    />
                    A new storey has the outside walls of the one below
                </label>
                <Button
                    variant="outline"
                    size="sm"
                    class="w-full"
                    data-test="plan-add-storey"
                    @click="emit('addStorey', copyWalls)"
                >
                    <Plus class="size-4" /> Storey above
                </Button>
            </div>
        </div>

        <!-- The roof -->
        <div class="inspector-section space-y-1.5">
            <p class="inspector-label">Roof</p>
            <PlanSelect
                label="Kind"
                :model-value="settings.roof.kind"
                :options="ROOFS"
                :disabled="!editable"
                test="plan-roof-kind"
                @update:model-value="
                    (kind) =>
                        emit('settings', { roof: { ...settings.roof, kind } })
                "
            />
            <template v-if="settings.roof.kind !== 'none'">
                <PlanNumber
                    v-if="settings.roof.kind !== 'flat'"
                    label="Pitch"
                    unit="°"
                    :min="0"
                    :max="60"
                    :model-value="settings.roof.pitch"
                    :disabled="!editable"
                    test="plan-roof-pitch"
                    @update:model-value="
                        (pitch) =>
                            pitch !== null &&
                            emit('settings', {
                                roof: { ...settings.roof, pitch },
                            })
                    "
                />
                <PlanNumber
                    v-if="settings.roof.kind !== 'flat'"
                    label="Eaves"
                    unit="cm"
                    :min="0"
                    :max="200"
                    :model-value="settings.roof.overhang"
                    :disabled="!editable"
                    @update:model-value="
                        (overhang) =>
                            overhang !== null &&
                            emit('settings', {
                                roof: { ...settings.roof, overhang },
                            })
                    "
                />
                <PlanSelect
                    label="Covered in"
                    :model-value="settings.roof.finish"
                    :options="ROOF_FINISHES"
                    :disabled="!editable"
                    @update:model-value="
                        (finish) =>
                            emit('settings', {
                                roof: { ...settings.roof, finish },
                            })
                    "
                />
            </template>
        </div>

        <!-- Seldom changed -->
        <div class="inspector-section">
            <button
                type="button"
                class="flex w-full items-center text-xs"
                data-test="plan-more"
                @click="moreOpen = !moreOpen"
            >
                <span class="inspector-label flex-1 text-left"
                    >Walls, north and place</span
                >
                <ChevronDown
                    class="size-3.5 transition-transform"
                    :class="{ 'rotate-180': moreOpen }"
                />
            </button>
            <div v-if="moreOpen" class="mt-2 space-y-1.5">
                <PlanNumber
                    label="Outside"
                    unit="cm"
                    :min="5"
                    :max="80"
                    :model-value="settings.exterior"
                    :disabled="!editable"
                    @update:model-value="
                        (exterior) => exterior && emit('settings', { exterior })
                    "
                />
                <PlanNumber
                    label="Inside"
                    unit="cm"
                    :min="5"
                    :max="60"
                    :model-value="settings.interior"
                    :disabled="!editable"
                    @update:model-value="
                        (interior) => interior && emit('settings', { interior })
                    "
                />
                <PlanSelect
                    label="Above walls"
                    :model-value="settings.walls.above ?? 'none'"
                    :options="[
                        { value: 'none', label: 'As the walls' },
                        ...WALL_FINISHES,
                    ]"
                    :disabled="!editable"
                    test="plan-walls-above"
                    @update:model-value="
                        (above) =>
                            emit('settings', {
                                walls: {
                                    ...settings.walls,
                                    above: above === 'none' ? null : above,
                                },
                            })
                    "
                />
                <PlanNumber
                    v-if="settings.walls.above"
                    label="Solid up to"
                    unit="cm"
                    nullable
                    :min="0"
                    :max="5000"
                    placeholder="The walls' top"
                    :model-value="settings.walls.upTo ?? null"
                    :disabled="!editable"
                    test="plan-walls-up-to"
                    @update:model-value="
                        (upTo) =>
                            emit('settings', {
                                walls: { ...settings.walls, upTo },
                            })
                    "
                />
                <label v-if="settings.walls.above" class="plan-row">
                    <span class="plan-key">Its colour</span>
                    <input
                        type="color"
                        :value="settings.walls.aboveColour ?? '#3a4354'"
                        :disabled="!editable"
                        class="h-8 w-12 rounded border"
                        aria-label="The cladding's colour"
                        data-test="plan-walls-above-colour"
                        @change="
                            (event: Event) =>
                                emit('settings', {
                                    walls: {
                                        ...settings.walls,
                                        aboveColour: (
                                            event.target as HTMLInputElement
                                        ).value,
                                    },
                                })
                        "
                    />
                </label>
                <PlanSelect
                    label="Outside in"
                    :model-value="settings.walls.outside"
                    :options="WALL_FINISHES"
                    :disabled="!editable"
                    @update:model-value="
                        (outside) =>
                            emit('settings', {
                                walls: { ...settings.walls, outside },
                            })
                    "
                />
                <PlanSelect
                    label="Inside in"
                    :model-value="settings.walls.inside"
                    :options="WALL_FINISHES"
                    :disabled="!editable"
                    @update:model-value="
                        (inside) =>
                            emit('settings', {
                                walls: { ...settings.walls, inside },
                            })
                    "
                />
                <label class="plan-row">
                    <span class="plan-key">Wall colour</span>
                    <input
                        type="color"
                        :value="settings.walls.colour"
                        :disabled="!editable"
                        class="h-8 w-12 rounded border"
                        aria-label="The walls' colour"
                        @change="
                            (event: Event) =>
                                emit('settings', {
                                    walls: {
                                        ...settings.walls,
                                        colour: (
                                            event.target as HTMLInputElement
                                        ).value,
                                    },
                                })
                        "
                    />
                </label>
                <PlanNumber
                    label="North"
                    unit="°"
                    :min="-360"
                    :max="360"
                    :step="5"
                    :model-value="settings.north"
                    :disabled="!editable"
                    test="plan-north"
                    @update:model-value="
                        (north) => north !== null && emit('settings', { north })
                    "
                />
                <PlanNumber
                    label="Latitude"
                    unit="°"
                    :min="-90"
                    :max="90"
                    :step="0.0001"
                    :model-value="settings.site.lat"
                    :disabled="!editable"
                    @update:model-value="
                        (lat) =>
                            lat !== null &&
                            emit('settings', {
                                site: { ...settings.site, lat },
                            })
                    "
                />
                <PlanNumber
                    label="Longitude"
                    unit="°"
                    :min="-180"
                    :max="180"
                    :step="0.0001"
                    :model-value="settings.site.lng"
                    :disabled="!editable"
                    @update:model-value="
                        (lng) =>
                            lng !== null &&
                            emit('settings', {
                                site: { ...settings.site, lng },
                            })
                    "
                />
                <p class="plan-note">
                    North is how far it is turned from straight up the plan,
                    clockwise; the place is for where the sun is.
                </p>
            </div>
        </div>
    </div>
</template>

<style scoped>
.plan-panel :deep(.plan-row) {
    display: flex;
    align-items: center;
    gap: 0.5rem;
}

.plan-panel :deep(.plan-key) {
    width: 4.5rem;
    flex: none;
    font-size: 0.75rem;
    color: var(--muted-foreground);
}

.plan-note {
    font-size: 0.75rem;
    color: var(--muted-foreground);
}
</style>
