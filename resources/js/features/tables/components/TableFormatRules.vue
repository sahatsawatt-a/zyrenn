<script setup lang="ts">
import { ArrowDown, ArrowUp, Check, Palette, Plus, Trash2 } from '@lucide/vue';
import { computed } from 'vue';
import DateTimeField from '@/components/common/DateTimeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { swatchClass, TONES } from '@/features/tables/composables/tones';
import { useTableStore } from '@/features/tables/composables/useTableStore';
import { CONDITIONS, takesValue } from '@/features/tables/lib/formats';
import type {
    FormatCondition,
    FormatRule,
} from '@/features/tables/lib/formats';
import TicketPick from '@/features/tickets/components/TicketPick.vue';

// A table's colour rules, out of the way behind one button. Each change is one
// step to undo and one save, so a value counts once it is left, not as it is typed.
const store = useTableStore();

const rules = computed(() => store.formatRules.value);
const columns = computed(() =>
    store.columns.value
        .filter((column) => !column.isPrimary)
        .map((column) => ({ value: column.name, label: column.label })),
);

const isDate = (name: string) =>
    store.columns.value.find((column) => column.name === name)?.type === 'date';

const add = () => {
    const used = rules.value.map((rule) => rule.tone);

    store.setFormatRules([
        ...rules.value,
        {
            id: String(Date.now() + Math.random()),
            column: columns.value[0]?.value ?? '',
            condition: 'equals',
            value: '',
            upTo: '',
            tone: TONES.find((tone) => !used.includes(tone)) ?? TONES[0],
            scope: 'cell',
        },
    ]);
};

const change = (id: string, changes: Partial<FormatRule>) => {
    store.setFormatRules(
        rules.value.map((rule) =>
            rule.id === id ? { ...rule, ...changes } : rule,
        ),
    );
};

const remove = (id: string) => {
    store.setFormatRules(rules.value.filter((rule) => rule.id !== id));
};

const move = (at: number, by: number) => {
    const next = [...rules.value];
    const [rule] = next.splice(at, 1);

    next.splice(at + by, 0, rule);
    store.setFormatRules(next);
};

const field =
    'h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-input/30';
</script>

<template>
    <!-- The tip goes round the whole popover, in a span: on the trigger it steals its anchor -->
    <Tip text="Colour rules">
        <span>
            <Popover>
                <PopoverTrigger as-child>
                    <Button
                        :variant="rules.length ? 'secondary' : 'ghost'"
                        size="sm"
                        aria-label="Colour rules"
                        data-test="table-colours"
                    >
                        <Palette />
                        <span
                            v-if="rules.length"
                            class="bg-primary text-primary-foreground rounded-full px-1.5 text-[10px] leading-4 font-semibold"
                        >
                            {{ rules.length }}
                        </span>
                    </Button>
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    class="flex max-h-(--reka-popover-content-available-height) w-[32rem] max-w-[calc(100vw-1rem)] flex-col overflow-y-auto p-3"
                    data-test="colour-rules"
                >
                    <p class="text-muted-foreground mb-2 text-xs font-medium">
                        Colour a cell or a row when… The first rule that fits
                        wins.
                    </p>

                    <p
                        v-if="!rules.length"
                        class="text-muted-foreground py-3 text-center text-xs"
                    >
                        No colour rules yet.
                    </p>

                    <div class="flex flex-col gap-2">
                        <div
                            v-for="(rule, at) in rules"
                            :key="rule.id"
                            class="flex flex-col gap-1.5 rounded-md border p-2"
                            data-test="colour-rule"
                        >
                            <div class="flex items-center gap-1.5">
                                <TicketPick
                                    compact
                                    label="Column"
                                    class="min-w-0 flex-1"
                                    :model-value="rule.column"
                                    :options="columns"
                                    @update:model-value="
                                        change(rule.id, { column: $event })
                                    "
                                />
                                <TicketPick
                                    compact
                                    label="When"
                                    class="w-32"
                                    :model-value="rule.condition"
                                    :options="CONDITIONS"
                                    @update:model-value="
                                        change(rule.id, {
                                            condition:
                                                $event as FormatCondition,
                                        })
                                    "
                                />
                            </div>

                            <div
                                v-if="takesValue(rule.condition)"
                                class="flex flex-wrap items-center gap-1.5"
                            >
                                <template v-if="isDate(rule.column)">
                                    <DateTimeField
                                        :model-value="rule.value"
                                        kind="date"
                                        label="Date"
                                        class="min-w-40 flex-1"
                                        data-test="colour-date"
                                        @update:model-value="
                                            change(rule.id, {
                                                value: $event ?? '',
                                            })
                                        "
                                    />
                                    <template
                                        v-if="rule.condition === 'between'"
                                    >
                                        <span
                                            class="text-muted-foreground text-xs"
                                            >and</span
                                        >
                                        <DateTimeField
                                            :model-value="rule.upTo"
                                            kind="date"
                                            label="Up to"
                                            class="min-w-40 flex-1"
                                            data-test="colour-date-to"
                                            @update:model-value="
                                                change(rule.id, {
                                                    upTo: $event ?? '',
                                                })
                                            "
                                        />
                                    </template>
                                </template>
                                <template v-else>
                                    <input
                                        :value="rule.value"
                                        type="text"
                                        placeholder="Value"
                                        aria-label="Value"
                                        :class="field"
                                        data-test="colour-value"
                                        @change="
                                            change(rule.id, {
                                                value: (
                                                    $event.target as HTMLInputElement
                                                ).value,
                                            })
                                        "
                                    />
                                    <template
                                        v-if="rule.condition === 'between'"
                                    >
                                        <span
                                            class="text-muted-foreground text-xs"
                                            >and</span
                                        >
                                        <input
                                            :value="rule.upTo"
                                            type="text"
                                            placeholder="Value"
                                            aria-label="Up to"
                                            :class="field"
                                            data-test="colour-up-to"
                                            @change="
                                                change(rule.id, {
                                                    upTo: (
                                                        $event.target as HTMLInputElement
                                                    ).value,
                                                })
                                            "
                                        />
                                    </template>
                                </template>
                            </div>

                            <div
                                class="flex flex-wrap items-center gap-x-2 gap-y-1"
                            >
                                <div class="flex items-center gap-1">
                                    <button
                                        v-for="tone in TONES"
                                        :key="tone"
                                        type="button"
                                        class="flex size-5 items-center justify-center rounded-full text-black/70"
                                        :class="swatchClass(tone)"
                                        :aria-label="tone"
                                        :aria-pressed="rule.tone === tone"
                                        :data-test="`colour-tone-${tone}`"
                                        @click="change(rule.id, { tone })"
                                    >
                                        <Check
                                            v-if="rule.tone === tone"
                                            class="size-3"
                                        />
                                    </button>
                                </div>

                                <div
                                    class="bg-muted grid grid-cols-2 gap-0.5 rounded-md p-0.5"
                                >
                                    <button
                                        v-for="scope in [
                                            'cell',
                                            'row',
                                        ] as const"
                                        :key="scope"
                                        type="button"
                                        class="rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-colors"
                                        :class="
                                            rule.scope === scope
                                                ? 'bg-background text-foreground shadow-xs'
                                                : 'text-muted-foreground hover:text-foreground'
                                        "
                                        :aria-pressed="rule.scope === scope"
                                        :data-test="`colour-scope-${scope}`"
                                        @click="change(rule.id, { scope })"
                                    >
                                        {{
                                            scope === 'cell'
                                                ? 'Cell'
                                                : 'Whole row'
                                        }}
                                    </button>
                                </div>

                                <div class="ml-auto flex items-center">
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="Try this rule sooner"
                                        data-test="colour-rule-up"
                                        :disabled="at === 0"
                                        @click="move(at, -1)"
                                    >
                                        <ArrowUp class="size-3.5" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="Try this rule later"
                                        data-test="colour-rule-down"
                                        :disabled="at === rules.length - 1"
                                        @click="move(at, 1)"
                                    >
                                        <ArrowDown class="size-3.5" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="Remove this rule"
                                        data-test="colour-rule-delete"
                                        @click="remove(rule.id)"
                                    >
                                        <Trash2 class="size-3.5" />
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <Button
                        variant="ghost"
                        size="sm"
                        class="text-muted-foreground mt-2 self-start"
                        data-test="colour-rule-add"
                        :disabled="rules.length >= 30"
                        @click="add"
                    >
                        <Plus /> Add a rule
                    </Button>
                </PopoverContent>
            </Popover>
        </span>
    </Tip>
</template>
