<script setup lang="ts">
import {
    ArrowDown,
    ArrowUp,
    ChevronRight,
    Copy,
    Eye,
    EyeOff,
    MoreHorizontal,
    Search,
    Trash2,
} from '@lucide/vue';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import ItemMenu from '@/components/common/ItemMenu.vue';
import Tip from '@/components/common/Tip.vue';
import {
    DropdownMenuItem,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import type { DesignPlan } from '../composables/useDesign';
import type { PartLine } from '../lang/parse';
import { SHAPE_ICONS } from '../lib/shapes';

// The design's parts, in order: each is added to (or, a hole, cut from) the
// parts above it, so the order is part of the design. Picked here as on the
// preview; moved up and down, put out of sight, copied or taken away.
//
// A long list (a board of a hundred parts) is folded: parts side by side
// whose names start alike -- icsp_base, icsp_pin, icsp_pin_2 -- are one row
// until opened, and a part can be found by its name. The part picked on the
// preview is opened to and scrolled into sight. Such a list scrolls in a box
// of its own, so the sizes under it are never far.
const props = defineProps<{ plan: DesignPlan; editable: boolean }>();
const emit = defineEmits<{ pick: [name: string] }>();

/** More parts than this, and alike ones are folded together. */
const LONG = 12;

const parts = computed(() => props.plan.read.value.parts);
const problemLines = computed(
    () => new Set(props.plan.problems.value.map((problem) => problem.line)),
);

/** What a name starts with: "icsp" of "icsp_pin_2". */
const stemOf = (name: string) => /^[^_-]+/.exec(name)?.[0] ?? name;

type Group = { key: string; stem: string; parts: PartLine[] };
type Row =
    | { kind: 'part'; part: PartLine; at: number; inside: boolean }
    | { kind: 'group'; group: Group };

const find = ref('');
const opened = ref<string[]>([]);

/** Runs of alike parts, in their order; a part alone is no group. */
const groups = computed<Group[]>(() => {
    const runs: Group[] = [];

    for (const part of parts.value) {
        const stem = stemOf(part.name);
        const last = runs.at(-1);

        if (last?.stem === stem) {
            last.parts.push(part);
        } else {
            runs.push({ key: `${stem}@${part.name}`, stem, parts: [part] });
        }
    }

    return runs;
});

const rows = computed<Row[]>(() => {
    const at = new Map(parts.value.map((part, i) => [part.name, i]));
    const row = (part: PartLine, inside = false): Row => ({
        kind: 'part',
        part,
        at: at.get(part.name) ?? 0,
        inside,
    });
    const looking = find.value.trim().toLowerCase();

    if (looking) {
        return parts.value
            .filter((part) => part.name.toLowerCase().includes(looking))
            .map((part) => row(part));
    }

    if (parts.value.length <= LONG) {
        return parts.value.map((part) => row(part));
    }

    return groups.value.flatMap((group): Row[] =>
        group.parts.length < 2
            ? [row(group.parts[0])]
            : [
                  { kind: 'group', group },
                  ...(opened.value.includes(group.key)
                      ? group.parts.map((part) => row(part, true))
                      : []),
              ],
    );
});

const toggle = (key: string) => {
    opened.value = opened.value.includes(key)
        ? opened.value.filter((each) => each !== key)
        : [...opened.value, key];
};

const allHidden = (group: Group) =>
    group.parts.every((part) => props.plan.hidden.value.includes(part.name));

// The part picked on the preview: its group opened, and the row in sight
const list = useTemplateRef<HTMLElement>('list');
watch(
    () => props.plan.selected.value,
    async (name) => {
        if (!name) {
            return;
        }

        const group = groups.value.find(
            (each) =>
                each.parts.length > 1 &&
                each.parts.some((part) => part.name === name),
        );

        if (group && !opened.value.includes(group.key)) {
            opened.value = [...opened.value, group.key];
        }

        await nextTick();
        list.value
            ?.querySelector(`[data-test="part-row-${CSS.escape(name)}"]`)
            ?.scrollIntoView({ block: 'nearest' });
    },
);

// Right-clicked, a part's "…" menu opens there (ItemMenu)
type Menu = InstanceType<typeof ItemMenu>;
const partMenus: Record<string, Menu | null> = {};
</script>

<template>
    <label
        v-if="parts.length > LONG"
        class="bg-background mb-1 flex h-10 items-center gap-2 rounded-md border px-2 md:h-8"
    >
        <Search class="text-muted-foreground size-4 shrink-0" />
        <input
            v-model="find"
            type="search"
            class="min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm"
            placeholder="Find a part"
            aria-label="Find a part"
            spellcheck="false"
            data-test="parts-find"
        />
    </label>
    <!-- A long list scrolls in its own box, so the sizes below stay near -->
    <ol
        ref="list"
        class="space-y-0.5"
        :class="{
            'max-h-[60vh] overflow-y-auto overscroll-contain pr-1':
                parts.length > LONG,
        }"
        data-test="parts-list"
    >
        <template
            v-for="row in rows"
            :key="row.kind === 'group' ? row.group.key : row.part.name"
        >
            <li
                v-if="row.kind === 'group'"
                class="group hover:bg-muted/60 flex h-12 items-center gap-1 rounded-md pr-1 pl-2 text-base md:h-9 md:text-sm"
                :data-test="`part-group-${row.group.stem}`"
            >
                <button
                    type="button"
                    class="flex min-w-0 flex-1 items-center gap-2 text-left"
                    :class="{ 'opacity-45': allHidden(row.group) }"
                    :aria-expanded="opened.includes(row.group.key)"
                    :aria-label="`${row.group.stem}: ${row.group.parts.length} parts`"
                    @click="toggle(row.group.key)"
                >
                    <ChevronRight
                        class="text-muted-foreground size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none"
                        :class="{ 'rotate-90': opened.includes(row.group.key) }"
                    />
                    <span class="min-w-0 truncate">{{ row.group.stem }}</span>
                    <span class="text-muted-foreground shrink-0 text-xs">{{
                        row.group.parts.length
                    }}</span>
                    <span
                        v-if="
                            row.group.parts.some((part) =>
                                problemLines.has(part.line),
                            )
                        "
                        class="bg-destructive size-1.5 shrink-0 rounded-full"
                        aria-label="Something is wrong in it"
                    />
                </button>
                <Tip
                    :text="
                        allHidden(row.group)
                            ? 'Show them all'
                            : 'Hide them all: left out of the preview and the export'
                    "
                >
                    <button
                        type="button"
                        class="list-icon"
                        :class="{ 'opacity-100': allHidden(row.group) }"
                        :aria-label="
                            allHidden(row.group)
                                ? `Show every ${row.group.stem}`
                                : `Hide every ${row.group.stem}`
                        "
                        :aria-pressed="allHidden(row.group)"
                        @click="
                            plan.setHidden(
                                row.group.parts.map((part) => part.name),
                                !allHidden(row.group),
                            )
                        "
                    >
                        <EyeOff v-if="allHidden(row.group)" class="size-3.5" />
                        <Eye v-else class="size-3.5" />
                    </button>
                </Tip>
                <span v-if="editable" class="w-10 shrink-0 md:w-7" />
            </li>
            <li
                v-else
                class="group flex h-12 items-center gap-1 rounded-md pr-1 pl-2 text-base md:h-9 md:text-sm"
                @contextmenu="partMenus[row.part.name]?.openAt($event)"
                :class="[
                    plan.selected.value === row.part.name
                        ? 'bg-accent text-accent-foreground'
                        : 'hover:bg-muted/60',
                    { 'ml-4': row.inside },
                ]"
                :data-test="`part-row-${row.part.name}`"
                :data-chosen="
                    plan.selected.value === row.part.name || undefined
                "
            >
                <button
                    type="button"
                    class="flex min-w-0 flex-1 items-center gap-2 text-left"
                    :class="{
                        'opacity-45': plan.hidden.value.includes(row.part.name),
                    }"
                    :aria-label="`Pick ${row.part.name}`"
                    @click="emit('pick', row.part.name)"
                >
                    <component
                        :is="SHAPE_ICONS[row.part.shape]"
                        class="size-4 shrink-0"
                        :class="row.part.hole ? 'text-muted-foreground' : ''"
                    />
                    <span
                        class="min-w-0 truncate"
                        :class="{ italic: row.part.hole }"
                        >{{ row.part.name }}</span
                    >
                    <span
                        v-if="row.part.hole"
                        class="text-muted-foreground shrink-0 rounded border border-dashed px-1 text-[10px]"
                        >hole</span
                    >
                    <span
                        v-if="problemLines.has(row.part.line)"
                        class="bg-destructive size-1.5 shrink-0 rounded-full"
                        aria-label="Something is wrong with it"
                    />
                </button>

                <Tip
                    :text="
                        plan.hidden.value.includes(row.part.name)
                            ? 'Show it'
                            : 'Hide it: left out of the preview and the export'
                    "
                >
                    <button
                        type="button"
                        class="list-icon"
                        :class="{
                            'opacity-100': plan.hidden.value.includes(
                                row.part.name,
                            ),
                        }"
                        :aria-label="
                            plan.hidden.value.includes(row.part.name)
                                ? `Show ${row.part.name}`
                                : `Hide ${row.part.name}`
                        "
                        :aria-pressed="
                            plan.hidden.value.includes(row.part.name)
                        "
                        :data-test="`part-hide-${row.part.name}`"
                        @click="plan.toggleHidden(row.part.name)"
                    >
                        <EyeOff
                            v-if="plan.hidden.value.includes(row.part.name)"
                            class="size-3.5"
                        />
                        <Eye v-else class="size-3.5" />
                    </button>
                </Tip>

                <span v-if="editable" class="inline-flex">
                    <ItemMenu
                        :ref="
                            (el) =>
                                (partMenus[row.part.name] = el as Menu | null)
                        "
                        align="end"
                        content-class="w-48"
                    >
                        <template #trigger>
                            <button
                                type="button"
                                class="list-icon"
                                :aria-label="`${row.part.name}: more`"
                                :data-test="`part-menu-${row.part.name}`"
                            >
                                <MoreHorizontal class="size-4" />
                            </button>
                        </template>
                        <DropdownMenuItem
                            :disabled="row.at === 0"
                            data-test="part-up"
                            @select="plan.move(row.part.name, -1)"
                        >
                            <ArrowUp class="size-4" /> Move up
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            :disabled="row.at === parts.length - 1"
                            data-test="part-down"
                            @select="plan.move(row.part.name, 1)"
                        >
                            <ArrowDown class="size-4" /> Move down
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            data-test="part-copy"
                            @select="plan.duplicate(row.part.name)"
                        >
                            <Copy class="size-4" /> A copy beside it
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            class="text-destructive"
                            data-test="part-delete"
                            @select="plan.remove(row.part.name)"
                        >
                            <Trash2 class="size-4" /> Take it away
                        </DropdownMenuItem>
                    </ItemMenu>
                </span>
            </li>
        </template>
    </ol>
</template>

<style scoped>
.list-icon {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: var(--radius-sm);
    color: var(--muted-foreground);
    opacity: 0.6;
}
.group:hover .list-icon,
.list-icon:focus-visible,
.list-icon[data-state='open'] {
    opacity: 1;
}
.list-icon:hover {
    color: var(--foreground);
}

@media (min-width: 768px) {
    .list-icon {
        width: 1.75rem;
        height: 1.75rem;
    }
}

/* On a touch screen nothing is hovered: always there */
@media (hover: none) {
    .list-icon {
        opacity: 1;
    }
}
</style>
