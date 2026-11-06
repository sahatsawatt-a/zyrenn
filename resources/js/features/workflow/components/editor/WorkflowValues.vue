<script setup lang="ts">
import { Braces, Plus, Trash2 } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { EnvValue } from '@/features/workflow/types';

// The workflow's own values (Definition::envIn): one name, read by formulas
// as env.name, with what a run of the draft reads and what a published run
// does -- so the same workflow tries a test address and works the real one.
// Folded behind one button, which counts them.

const props = defineProps<{ editable: boolean; compact?: boolean }>();
const values = defineModel<EnvValue[]>({ required: true });

const NAME = /^[a-z][a-z0-9_]{0,39}$/;
// How words read one, kept out of the template, whose own braces it would close
const IN_WORDS = '{{ env.name }}';

const open = ref(false);
// Rows as typed: only whole ones, with a proper name of their own, are kept
const rows = ref<EnvValue[]>([]);

watch(open, (isOpen) => {
    if (isOpen) {
        rows.value = values.value.map((value) => ({ ...value }));
    }
});

const problemOf = (row: EnvValue, at: number): string | null => {
    if (!NAME.test(row.name)) {
        return 'Lowercase letters, digits and _, starting with a letter.';
    }

    return rows.value.some((other, i) => i < at && other.name === row.name)
        ? 'Another value has this name.'
        : null;
};

const keep = () => {
    values.value = rows.value
        .filter((row, at) => problemOf(row, at) === null)
        .map((row) => ({ ...row }));
};

const add = () => {
    rows.value.push({ name: '', test: '', live: '' });
};

const remove = (at: number) => {
    rows.value.splice(at, 1);
    keep();
};

const change = (at: number, field: keyof EnvValue, text: string) => {
    rows.value[at] = { ...rows.value[at], [field]: text };
    keep();
};

const count = computed(() => values.value.length);
</script>

<template>
    <Button
        :size="compact ? 'icon-sm' : 'sm'"
        variant="ghost"
        aria-label="Values"
        data-test="workflow-values"
        @click="open = true"
    >
        <Braces />
        <template v-if="!compact">Values</template>
        <span
            v-if="count"
            class="bg-muted text-muted-foreground rounded px-1 text-[10px] tabular-nums"
            >{{ count }}</span
        >
    </Button>

    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-2xl">
            <DialogHeader>
                <DialogTitle>Values</DialogTitle>
                <DialogDescription>
                    Read in any step as
                    <code class="text-foreground">env.name</code>, or
                    <code class="text-foreground">{{ IN_WORDS }}</code>
                    in words. A run of the draft reads the test value (the live
                    one when it's empty); a published run reads the live one.
                    Not for passwords or keys: those go in connections.
                </DialogDescription>
            </DialogHeader>

            <div class="max-h-[60vh] space-y-2 overflow-y-auto">
                <div
                    v-if="rows.length"
                    class="text-muted-foreground grid grid-cols-[1fr_1fr_1fr_2rem] gap-2 text-xs font-medium"
                >
                    <span>Name</span>
                    <span>Test</span>
                    <span>Live</span>
                </div>
                <div
                    v-for="(row, at) in rows"
                    :key="at"
                    class="grid grid-cols-[1fr_1fr_1fr_2rem] items-start gap-2"
                    data-test="workflow-value"
                >
                    <div class="grid gap-1">
                        <Input
                            :model-value="row.name"
                            placeholder="api_url"
                            class="font-mono text-xs"
                            maxlength="40"
                            :disabled="!props.editable"
                            data-test="workflow-value-name"
                            @update:model-value="
                                change(at, 'name', String($event))
                            "
                        />
                        <p
                            v-if="row.name !== '' && problemOf(row, at)"
                            class="text-destructive text-xs"
                        >
                            {{ problemOf(row, at) }}
                        </p>
                    </div>
                    <Input
                        :model-value="row.test"
                        placeholder="As live"
                        :disabled="!props.editable"
                        data-test="workflow-value-test"
                        @update:model-value="change(at, 'test', String($event))"
                    />
                    <Input
                        :model-value="row.live"
                        :disabled="!props.editable"
                        data-test="workflow-value-live"
                        @update:model-value="change(at, 'live', String($event))"
                    />
                    <Button
                        v-if="props.editable"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Remove"
                        @click="remove(at)"
                    >
                        <Trash2 />
                    </Button>
                </div>
                <p
                    v-if="!rows.length"
                    class="text-muted-foreground py-4 text-center text-sm"
                >
                    No values yet.
                </p>
            </div>

            <Button
                v-if="props.editable"
                variant="outline"
                size="sm"
                class="w-fit"
                data-test="workflow-value-add"
                @click="add"
            >
                <Plus />
                Add a value
            </Button>
        </DialogContent>
    </Dialog>
</template>
