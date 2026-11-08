<script setup lang="ts">
import { ExternalLink, LoaderCircle, Table2 } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { xsrfToken } from '@/lib/utils';
import { bill as billRoute } from '@/routes/designs';
import type { DesignPlan } from '../composables/useDesign';
import { billOf, billRows } from '../system/bill';

// What a design takes to make (#151): the parts to buy, each by its size and
// how many, and the parts to make, each with its size; out to a table of
// its own where prices and links are filled in, kept when it is made again.
const props = defineProps<{
    plan: DesignPlan;
    refId: string;
    editable: boolean;
}>();

const bill = computed(() =>
    billOf(
        props.plan.worked.value.parts,
        props.plan.components.value,
        props.plan.built.value,
        props.plan.mmPerUnit.value,
    ),
);
const empty = computed(
    () =>
        !bill.value.buy.length &&
        !bill.value.make.length &&
        !props.plan.warnings.value.length,
);
const round = (n: number) => Math.round(n * 10) / 10;

const keeping = ref(false);
const kept = ref<{ url: string; title: string } | null>(null);

const toTable = async () => {
    keeping.value = true;

    try {
        const answer = await fetch(billRoute.url(props.refId), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            credentials: 'same-origin',
            body: JSON.stringify({ rows: billRows(bill.value) }),
        });

        if (!answer.ok) {
            throw new Error();
        }

        kept.value = await answer.json();
        toast.success(
            'The bill is in its table: fill in prices and links there.',
        );
    } catch {
        toast.error('Couldn’t keep the bill as a table.');
    } finally {
        keeping.value = false;
    }
};
</script>

<template>
    <div class="space-y-3 text-sm" data-test="design-bill">
        <p v-if="empty" class="text-muted-foreground text-xs">
            Nothing to buy or make yet.
        </p>
        <section
            v-if="bill.buy.length || plan.warnings.value.length"
            class="space-y-1"
        >
            <h4 class="text-muted-foreground text-xs font-medium">To buy</h4>
            <!-- What it can't list: joints that move with nothing real to move them (#166) -->
            <ul
                v-if="plan.warnings.value.length"
                class="space-y-0.5 text-xs text-amber-700 dark:text-amber-400"
                data-test="design-bill-missing"
            >
                <li v-for="(warning, at) in plan.warnings.value" :key="at">
                    Missing: {{ warning.message }}
                </li>
            </ul>
            <ul v-if="bill.buy.length" class="divide-y rounded-md border">
                <li
                    v-for="each in bill.buy"
                    :key="`${each.ref}|${each.size}`"
                    class="flex items-baseline gap-2 px-2 py-1.5"
                >
                    <span
                        class="w-9 shrink-0 text-right font-medium tabular-nums"
                        >{{ each.count }} ×</span
                    >
                    <span class="min-w-0 flex-1">
                        {{ each.title
                        }}<span v-if="each.size" class="text-muted-foreground"
                            >, {{ each.size }}</span
                        >
                    </span>
                </li>
            </ul>
        </section>
        <section v-if="bill.make.length" class="space-y-1">
            <h4 class="text-muted-foreground text-xs font-medium">To make</h4>
            <ul class="divide-y rounded-md border">
                <li
                    v-for="each in bill.make"
                    :key="each.name"
                    class="flex items-baseline gap-2 px-2 py-1.5"
                >
                    <span
                        class="w-9 shrink-0 text-right font-medium tabular-nums"
                        >{{ each.count }} ×</span
                    >
                    <span class="min-w-0 flex-1 truncate">{{ each.name }}</span>
                    <span
                        v-if="each.size[0]"
                        class="text-muted-foreground text-xs tabular-nums"
                    >
                        {{ each.size.map(round).join(' × ') }} mm
                    </span>
                </li>
            </ul>
        </section>
        <div
            v-if="!empty && editable"
            class="flex flex-wrap items-center gap-2"
        >
            <Button
                size="sm"
                variant="outline"
                class="gap-1.5"
                :disabled="keeping"
                data-test="design-bill-table"
                @click="toTable"
            >
                <LoaderCircle v-if="keeping" class="size-4 animate-spin" />
                <Table2 v-else class="size-4" />
                {{ kept ? 'Update its table' : 'To a table' }}
            </Button>
            <a
                v-if="kept"
                :href="kept.url"
                class="text-primary inline-flex items-center gap-1 text-xs underline"
                data-test="design-bill-open"
            >
                {{ kept.title }} <ExternalLink class="size-3" />
            </a>
        </div>
    </div>
</template>
