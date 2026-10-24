<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import CodeEditor from '@/components/common/CodeEditor.vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { writtenValue } from '@/features/boards/circuit/symbols';
import { edited, followSystemParts } from '@/features/designs/system/edited';
import { xsrfToken } from '@/lib/utils';
import artRoutes from '@/routes/admin/models/art';
import { artWords, filledArt, templateArt } from './edits';

// A breadboard part's drawing changed by an admin: its SVG, written or
// opened from a file, seen as the board will draw it -- over the holes, its
// legs where its pins are -- for a value it may have. Kept, it is drawn so
// everywhere, for everyone; "Back to built-in" puts the app's own back.
const props = defineProps<{
    symbol: SymbolDef;
    // Who changed it last, and when; null while it is as built
    changed: { updated_at: string | null; by: string | null } | null;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ saved: [] }>();

const text = ref('');
const sample = ref('');
const problem = ref('');
const busy = ref(false);

watch(
    open,
    (now) => {
        if (now) {
            text.value =
                edited.value.art[props.symbol.id] ?? templateArt(props.symbol);
            sample.value = props.symbol.value ?? '';
            problem.value = '';
        }
    },
    { immediate: true },
);

const { width, height } = props.symbol;
const PAD = 20;
const box = `${-PAD} ${-PAD} ${width + 2 * PAD} ${height + 2 * PAD}`;

// The holes round it, a pitch apart, as the board has them under a part
const holes = computed(() => {
    const spots: { x: number; y: number }[] = [];

    for (let x = 0; x <= width; x += 20) {
        for (let y = 0; y <= height; y += 20) {
            spots.push({ x, y });
        }
    }

    return spots;
});

const words = computed(() => artWords(props.symbol));
const choices = computed(() =>
    (props.symbol.choices ?? []).map((value) => ({
        value,
        label: writtenValue(props.symbol, value),
    })),
);

// What is written, read as a picture: drawn if it is one, said if not
const read = computed(() => {
    const filled = filledArt(text.value, props.symbol.id, sample.value);
    const parsed = new DOMParser().parseFromString(filled, 'image/svg+xml');
    const root = parsed.documentElement;

    if (parsed.querySelector('parsererror') || root.nodeName !== 'svg') {
        return { url: null, warning: 'It is not an SVG picture yet.' };
    }

    const view = root
        .getAttribute('viewBox')
        ?.trim()
        .split(/[\s,]+/);

    return {
        url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(filled)}`,
        warning:
            view?.join(' ') === `0 0 ${width} ${height}`
                ? ''
                : `Its viewBox should be "0 0 ${width} ${height}", the part's size, or its legs won't meet the holes.`,
    };
});

const fromFile = async (event: Event) => {
    const file = (event.target as HTMLInputElement).files?.[0];

    if (file) {
        text.value = await file.text();
    }

    (event.target as HTMLInputElement).value = '';
};

const send = async (method: 'PUT' | 'DELETE') => {
    busy.value = true;
    problem.value = '';

    try {
        const route =
            method === 'PUT'
                ? artRoutes.save(props.symbol.id)
                : artRoutes.reset(props.symbol.id);
        const answer = await fetch(route.url, {
            method,
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: method === 'PUT' ? JSON.stringify({ svg: text.value }) : null,
        });
        const got = await answer.json().catch(() => ({}));

        if (!answer.ok) {
            problem.value =
                got.errors?.svg?.[0] ?? got.message ?? 'It wasn’t kept.';

            return;
        }

        followSystemParts(got.version);
        toast.success(
            method === 'PUT'
                ? `${props.symbol.label}: drawn so everywhere now.`
                : `${props.symbol.label}: back to the built-in drawing.`,
        );
        emit('saved');
        open.value = false;
    } finally {
        busy.value = false;
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-4xl" data-test="art-editor">
            <DialogHeader>
                <DialogTitle>Drawing of the {{ symbol.label }}</DialogTitle>
                <DialogDescription>
                    An SVG {{ width }} × {{ height }}: a hole is 20 across, and
                    its legs go where the blue dots are.
                    <template v-if="changed">
                        Changed{{ changed.by ? ` by ${changed.by}` : '' }}.
                    </template>
                </DialogDescription>
            </DialogHeader>

            <div class="grid min-w-0 gap-3 md:grid-cols-2">
                <div class="min-w-0 space-y-2">
                    <CodeEditor
                        v-model="text"
                        language="html"
                        label="Its SVG"
                        :height="340"
                        wrap
                        data-test="art-source"
                    />
                    <p class="text-muted-foreground text-xs">
                        Filled from its value:
                        <code
                            v-for="word in words"
                            :key="word"
                            class="bg-muted mr-1 rounded px-1"
                            >{{ `\{\{${word}\}\}` }}</code
                        >
                    </p>
                </div>

                <div class="min-w-0 space-y-2">
                    <div
                        class="flex aspect-[4/3] items-center justify-center rounded-md border bg-[#f4f2ec] p-2"
                        data-test="art-preview"
                    >
                        <svg
                            :viewBox="box"
                            class="h-full w-full"
                            aria-label="As the board will draw it"
                        >
                            <rect
                                v-for="(hole, at) in holes"
                                :key="`h${at}`"
                                :x="hole.x - 3.5"
                                :y="hole.y - 3.5"
                                width="7"
                                height="7"
                                rx="1"
                                fill="#3f3f46"
                                opacity="0.35"
                            />
                            <image
                                v-if="read.url"
                                :href="read.url"
                                x="0"
                                y="0"
                                :width="width"
                                :height="height"
                            />
                            <circle
                                v-for="pin in symbol.pins"
                                :key="pin.name"
                                :cx="pin.x"
                                :cy="pin.y"
                                r="2.5"
                                fill="#2563eb"
                            />
                        </svg>
                    </div>
                    <label
                        v-if="choices.length"
                        class="text-muted-foreground flex items-center gap-2 text-xs"
                    >
                        Seen as
                        <PickOrAdd
                            v-model="sample"
                            :options="choices"
                            :adding="false"
                            :label="`${symbol.label} value`"
                            class="h-8 max-w-40"
                            data-test="art-sample"
                        />
                    </label>
                    <p
                        v-if="read.warning"
                        class="text-xs text-amber-700 dark:text-amber-400"
                        data-test="art-warning"
                    >
                        {{ read.warning }}
                    </p>
                    <p
                        v-if="problem"
                        class="text-destructive text-xs"
                        data-test="art-problem"
                    >
                        {{ problem }}
                    </p>
                </div>
            </div>

            <DialogFooter class="flex-wrap gap-2 sm:justify-between">
                <div class="flex flex-wrap gap-2">
                    <Button as="label" variant="outline" class="cursor-pointer">
                        Open an .svg file
                        <input
                            type="file"
                            accept=".svg,image/svg+xml"
                            class="sr-only"
                            data-test="art-file"
                            @change="fromFile"
                        />
                    </Button>
                    <Button
                        v-if="changed"
                        variant="outline"
                        :disabled="busy"
                        data-test="art-reset"
                        @click="send('DELETE')"
                    >
                        Back to built-in
                    </Button>
                </div>
                <div class="flex gap-2">
                    <Button variant="secondary" @click="open = false">
                        Cancel
                    </Button>
                    <Button
                        :disabled="busy || !read.url"
                        data-test="art-save"
                        @click="send('PUT')"
                    >
                        Save for everyone
                    </Button>
                </div>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
