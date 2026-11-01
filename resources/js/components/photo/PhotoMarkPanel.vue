<script setup lang="ts">
import { Hash, MoveUpRight, Tag, X } from '@lucide/vue';
import type { Component } from 'vue';
import { computed } from 'vue';
import type { Mark, MarkKind, MarkSize, PhotoEdit } from '@/lib/photo';
import { inkOn, MARK_COLOURS, newMark } from '@/lib/photo';
import Tip from '@/components/common/Tip.vue';

// The photo editor's Mark tab: numbers, labels and arrows added, coloured
// and sized, a list to name or take each away, and where the numbers' names
// go.

const edit = defineModel<PhotoEdit>('edit', { required: true });
/** The mark chosen on the picture, or in the list. */
const markChosen = defineModel<number | null>('mark', { required: true });
/** The colour new marks come in: the last one picked. */
const markColour = defineModel<string>('colour', { required: true });
/** A change to keep as a step to undo. */
const emit = defineEmits<{ settle: [] }>();

const markKinds: { kind: MarkKind; label: string; icon: Component }[] = [
    { kind: 'number', label: 'Number', icon: Hash },
    { kind: 'label', label: 'Label', icon: Tag },
    { kind: 'arrow', label: 'Arrow', icon: MoveUpRight },
];

const markSizes: { size: MarkSize; label: string }[] = [
    { size: 'small', label: 'S' },
    { size: 'medium', label: 'M' },
    { size: 'large', label: 'L' },
];

const addMark = (kind: MarkKind) => {
    edit.value = {
        ...edit.value,
        marks: [
            ...edit.value.marks,
            newMark(
                edit.value.crop,
                kind,
                markColour.value,
                edit.value.marks.length,
            ),
        ],
    };
    emit('settle');
};

/** The colour picked, for the mark chosen and those to come. */
const colourMarks = (colour: string) => {
    markColour.value = colour;

    if (markChosen.value !== null) {
        changeMark(markChosen.value, { colour });
        emit('settle');
    }
};

const changeMark = (index: number, change: Partial<Mark>) => {
    edit.value = {
        ...edit.value,
        marks: edit.value.marks.map((mark, each) =>
            each === index ? { ...mark, ...change } : mark,
        ),
    };
};

const removeMark = (index: number) => {
    edit.value = {
        ...edit.value,
        marks: edit.value.marks.filter((_, each) => each !== index),
    };
    markChosen.value = null;
    emit('settle');
};

const sizeMarks = (markSize: MarkSize) => {
    edit.value = { ...edit.value, markSize };
    emit('settle');
};

/** What each mark is called in the list: numbers counted in order. */
const markNames = computed(() => {
    let number = 0;

    return edit.value.marks.map((mark) =>
        mark.kind === 'number' ? String(++number) : mark.kind,
    );
});

// Where the numbers' names go: nowhere, under the picture, or down its side
const keyPlaces = [
    { id: 'off', label: 'Off' },
    { id: 'below', label: 'Below' },
    { id: 'side', label: 'Side' },
] as const;

const keyChoice = computed(() =>
    edit.value.markKey ? edit.value.keyPlace : 'off',
);

const chooseKey = (place: 'off' | 'below' | 'side') => {
    edit.value =
        place === 'off'
            ? { ...edit.value, markKey: false }
            : { ...edit.value, markKey: true, keyPlace: place };
    emit('settle');
};

const hasNumbers = computed(() =>
    edit.value.marks.some((mark) => mark.kind === 'number'),
);
</script>

<template>
    <div class="flex flex-col gap-5" :data-test="`photo-panel-mark`">
        <section data-test="photo-marks">
            <h3 class="mb-1 text-xs font-medium">Add a mark</h3>
            <p class="text-muted-foreground mb-2 text-xs">
                Number its parts and name them, or point at one. Drag a mark, or
                the dot it points at.
            </p>
            <div class="grid grid-cols-3 gap-1">
                <button
                    v-for="each in markKinds"
                    :key="each.kind"
                    type="button"
                    class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs"
                    :data-test="`mark-add-${each.kind}`"
                    @click="addMark(each.kind)"
                >
                    <component :is="each.icon" class="size-4" />
                    {{ each.label }}
                </button>
            </div>
            <div v-if="edit.marks.length" class="mt-2 flex items-center gap-1">
                <Tip
                    v-for="colour in MARK_COLOURS"
                    :key="colour.value"
                    :text="colour.label"
                >
                    <button
                        type="button"
                        class="size-5 rounded-full border"
                        :class="
                            (markChosen !== null
                                ? edit.marks[markChosen]?.colour
                                : markColour) === colour.value &&
                            'ring-primary ring-offset-background ring-2 ring-offset-1'
                        "
                        :style="{
                            backgroundColor: colour.value,
                        }"
                        :aria-label="colour.label"
                        :data-test="`mark-colour-${colour.label.toLowerCase()}`"
                        @click="colourMarks(colour.value)"
                    />
                </Tip>
                <div class="ml-auto flex rounded-md border">
                    <button
                        v-for="each in markSizes"
                        :key="each.size"
                        type="button"
                        class="px-1.5 py-0.5 text-xs"
                        :class="
                            edit.markSize === each.size
                                ? 'bg-primary text-primary-foreground'
                                : 'hover:bg-accent'
                        "
                        :aria-pressed="edit.markSize === each.size"
                        :aria-label="`${each.label} marks`"
                        :data-test="`mark-size-${each.size}`"
                        @click="sizeMarks(each.size)"
                    >
                        {{ each.label }}
                    </button>
                </div>
            </div>
            <ul v-if="edit.marks.length" class="mt-2 space-y-1">
                <li
                    v-for="(mark, index) in edit.marks"
                    :key="index"
                    class="flex items-center gap-1.5"
                >
                    <button
                        type="button"
                        class="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                        :class="
                            markChosen === index &&
                            'ring-primary ring-offset-background ring-2 ring-offset-1'
                        "
                        :style="{
                            backgroundColor: mark.colour,
                            color: inkOn(mark.colour),
                        }"
                        :aria-label="`Choose ${markNames[index]}`"
                        @click="markChosen = index"
                    >
                        <Tag v-if="mark.kind === 'label'" class="size-3" />
                        <MoveUpRight
                            v-else-if="mark.kind === 'arrow'"
                            class="size-3"
                        />
                        <template v-else>{{ markNames[index] }}</template>
                    </button>
                    <input
                        v-if="mark.kind !== 'arrow'"
                        class="min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 text-xs"
                        maxlength="80"
                        :placeholder="
                            mark.kind === 'number'
                                ? 'Its name, for the key'
                                : 'Its words'
                        "
                        :value="mark.text"
                        :data-test="`mark-${index}-text`"
                        @focus="markChosen = index"
                        @input="
                            changeMark(index, {
                                text: ($event.target as HTMLInputElement).value,
                            })
                        "
                        @change="emit('settle')"
                    />
                    <span v-else class="text-muted-foreground flex-1 text-xs"
                        >Arrow</span
                    >
                    <Tip text="Take it away">
                        <button
                            type="button"
                            class="hover:bg-accent rounded p-1"
                            :aria-label="`Take ${markNames[index]} away`"
                            @click="removeMark(index)"
                        >
                            <X class="size-3" />
                        </button>
                    </Tip>
                </li>
            </ul>
            <div
                v-if="hasNumbers"
                class="mt-2 flex items-center justify-between gap-2 text-xs"
            >
                The names
                <div
                    class="flex rounded-md border"
                    role="radiogroup"
                    aria-label="Where the names go"
                >
                    <button
                        v-for="place in keyPlaces"
                        :key="place.id"
                        type="button"
                        role="radio"
                        class="px-2 py-0.5 text-xs"
                        :class="
                            keyChoice === place.id
                                ? 'bg-primary text-primary-foreground'
                                : 'hover:bg-accent'
                        "
                        :aria-checked="keyChoice === place.id"
                        :data-test="`mark-key-${place.id}`"
                        @click="chooseKey(place.id)"
                    >
                        {{ place.label }}
                    </button>
                </div>
            </div>
        </section>
    </div>
</template>
