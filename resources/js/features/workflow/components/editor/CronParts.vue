<script setup lang="ts">
import { PARTS, fieldsToCron } from '@/lib/cronFields';
import type { Field, FieldKey, Fields } from '@/lib/cronFields';

// A schedule picked part by part (lib/cronFields): each of its minutes,
// hours, days of the month, months and days of the week every one, every so
// many, only those ticked, or from one to another -- written as its line.
const props = defineProps<{ fields: Fields; disabled?: boolean }>();
const emit = defineEmits<{ set: [line: string] }>();

type Part = (typeof PARTS)[number];
type Kind = Field['kind'];

const KINDS: { value: Kind; label: string }[] = [
    { value: 'any', label: 'Every one' },
    { value: 'every', label: 'Every so many' },
    { value: 'list', label: 'Only these' },
    { value: 'range', label: 'From … to …' },
];

const put = (key: FieldKey, field: Field) =>
    emit('set', fieldsToCron({ ...props.fields, [key]: field }));

/** A part's new kind, started somewhere sensible. */
function kindOf(part: Part, kind: Kind) {
    put(
        part.key,
        kind === 'any'
            ? { kind }
            : kind === 'every'
              ? { kind, n: part.key === 'minute' ? 15 : 2 }
              : kind === 'list'
                ? { kind, values: [part.low] }
                : { kind, from: part.low, to: part.high },
    );
}

const values = (part: Part) =>
    Array.from({ length: part.high - part.low + 1 }, (_, i) => part.low + i);
const said = (part: Part, n: number) =>
    part.names?.[n] ||
    (part.key === 'minute' ? `:${String(n).padStart(2, '0')}` : String(n));

function tick(part: Part, n: number) {
    const field = props.fields[part.key];
    const now = field.kind === 'list' ? field.values : [];
    const next = now.includes(n) ? now.filter((one) => one !== n) : [...now, n];

    // Nothing ticked is every one
    put(
        part.key,
        next.length ? { kind: 'list', values: next } : { kind: 'any' },
    );
}

const everyOf = (part: Part) => {
    const field = props.fields[part.key];

    return field.kind === 'every' ? field.n : 1;
};
const ticked = (part: Part, n: number) => {
    const field = props.fields[part.key];

    return field.kind === 'list' && field.values.includes(n);
};
const rangeOf = (part: Part) =>
    props.fields[part.key] as { kind: 'range'; from: number; to: number };

// The ends kept in order: one moved past the other takes it along
function setRange(part: Part, end: 'from' | 'to', n: number) {
    const now = { ...rangeOf(part), [end]: n };
    const [from, to] = [Math.min(now.from, now.to), Math.max(now.from, now.to)];

    put(
        part.key,
        from === to
            ? { kind: 'list', values: [from] }
            : { kind: 'range', from, to },
    );
}

const number = (event: Event) =>
    Number((event.target as HTMLInputElement).value);
</script>

<template>
    <div class="grid gap-2.5" data-test="cron-parts">
        <div
            v-for="part in PARTS"
            :key="part.key"
            class="grid gap-1"
            :data-part="part.key"
            data-test="cron-part"
        >
            <div class="flex items-center gap-2">
                <span class="text-muted-foreground w-28 shrink-0">{{
                    part.label
                }}</span>
                <select
                    :value="fields[part.key].kind"
                    class="border-input bg-background h-7 min-w-0 flex-1 rounded-md border px-1.5"
                    :aria-label="`${part.label}: how`"
                    :disabled="disabled"
                    data-test="cron-part-kind"
                    @change="
                        kindOf(
                            part,
                            ($event.target as HTMLSelectElement).value as Kind,
                        )
                    "
                >
                    <option
                        v-for="one in KINDS"
                        :key="one.value"
                        :value="one.value"
                    >
                        {{ one.label }}
                    </option>
                </select>
            </div>

            <label
                v-if="fields[part.key].kind === 'every'"
                class="flex items-center gap-1.5 pl-28"
            >
                every
                <input
                    type="number"
                    :min="1"
                    :max="part.high"
                    :value="everyOf(part)"
                    class="border-input bg-background h-7 w-16 rounded-md border px-1.5"
                    :aria-label="`${part.label}: every how many`"
                    :disabled="disabled"
                    data-test="cron-part-every"
                    @change="
                        number($event) >= 1 &&
                        number($event) <= part.high &&
                        put(part.key, { kind: 'every', n: number($event) })
                    "
                />
            </label>

            <div
                v-if="fields[part.key].kind === 'list'"
                class="flex flex-wrap gap-0.5"
                :class="part.key === 'minute' ? 'max-h-24 overflow-y-auto' : ''"
                role="group"
                :aria-label="part.label"
            >
                <button
                    v-for="n in values(part)"
                    :key="n"
                    type="button"
                    class="min-w-7 rounded border px-1 py-0.5 text-[11px]"
                    :class="
                        ticked(part, n)
                            ? 'bg-primary text-primary-foreground border-transparent'
                            : 'hover:bg-muted'
                    "
                    :aria-pressed="ticked(part, n)"
                    :disabled="disabled"
                    :data-value="n"
                    data-test="cron-part-value"
                    @click="tick(part, n)"
                >
                    {{ said(part, n) }}
                </button>
            </div>

            <div
                v-if="fields[part.key].kind === 'range'"
                class="flex items-center gap-1.5 pl-28"
            >
                <template v-for="end in ['from', 'to'] as const" :key="end">
                    {{ end }}
                    <select
                        :value="rangeOf(part)[end]"
                        class="border-input bg-background h-7 rounded-md border px-1.5"
                        :aria-label="`${part.label}: ${end}`"
                        :disabled="disabled"
                        :data-end="end"
                        data-test="cron-part-range"
                        @change="
                            setRange(
                                part,
                                end,
                                Number(
                                    ($event.target as HTMLSelectElement).value,
                                ),
                            )
                        "
                    >
                        <option v-for="n in values(part)" :key="n" :value="n">
                            {{ said(part, n) }}
                        </option>
                    </select>
                </template>
            </div>
        </div>
    </div>
</template>
