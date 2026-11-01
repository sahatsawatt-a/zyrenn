<script setup lang="ts">
import { computed } from 'vue';
import { Badge } from '@/components/ui/badge';
import type { SymbolDef } from '@/features/boards/circuit/symbols';
import { PARTS, ratingsOf } from '@/features/circuits/catalogue';
import { symbolPicture } from '@/features/circuits/symbolPicture';
import { partName, symbolGroups } from './list';

// A symbol on the Parts page: drawn as on a schematic, its pins, and the
// parts that can be used as it.

const props = defineProps<{ symbol: SymbolDef }>();
const emit = defineEmits<{ pick: [key: string] }>();

const symbolParts = computed(
    () =>
        symbolGroups.value
            .flatMap((group) => group.symbols)
            .find((each) => each.id === props.symbol.id)?.parts ?? [],
);
</script>

<template>
    <article class="min-w-0 space-y-4" data-test="symbol">
        <header class="space-y-1">
            <h2 class="text-lg font-semibold" data-test="symbol-title">
                {{ symbol.label }}
            </h2>
            <p class="text-muted-foreground text-sm">
                A symbol on a schematic: any part of its kind.
                <template v-if="symbol.unit">
                    Its value is in {{ symbol.unit }}, such as
                    {{ symbol.hint }}.
                </template>
            </p>
        </header>
        <div class="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <!-- Drawn from the app's own symbols, not anything typed -->
            <div
                class="text-foreground flex aspect-square items-center justify-center rounded-lg border p-3 [&>svg]:max-h-full [&>svg]:max-w-full"
                data-test="symbol-drawing"
                v-html="symbolPicture(symbol)"
            />
            <dl class="space-y-2 self-start text-sm">
                <div class="flex flex-wrap items-baseline gap-2">
                    <dt class="text-muted-foreground w-16 text-xs">Pins</dt>
                    <dd class="flex flex-wrap gap-1">
                        <Badge
                            v-for="pin in symbol.pins"
                            :key="pin.name"
                            variant="outline"
                            >{{ pin.name }}</Badge
                        >
                    </dd>
                </div>
                <div
                    v-if="symbol.aliases.length"
                    class="flex flex-wrap items-baseline gap-2"
                >
                    <dt class="text-muted-foreground w-16 text-xs">Also</dt>
                    <dd class="text-xs">
                        {{ symbol.aliases.join(', ') }}
                    </dd>
                </div>
            </dl>
        </div>

        <section class="space-y-2" data-test="symbol-parts">
            <h3 class="text-sm font-medium">Parts you can use for it</h3>
            <p v-if="!symbolParts.length" class="text-muted-foreground text-sm">
                None in the app yet: on a schematic it is a mark, not a part.
            </p>
            <ul class="grid gap-2 sm:grid-cols-2">
                <li v-for="key in symbolParts" :key="key">
                    <button
                        type="button"
                        class="hover:bg-muted w-full space-y-1 rounded-lg border p-3 text-left"
                        :data-test="`symbol-part-${key}`"
                        @click="emit('pick', key)"
                    >
                        <span class="flex items-baseline gap-2">
                            <span class="flex-1 text-sm font-medium">{{
                                partName(key)
                            }}</span>
                            <Badge
                                v-if="PARTS[key]"
                                variant="secondary"
                                class="text-[10px]"
                                >Breadboard</Badge
                            >
                        </span>
                        <span
                            v-for="row in ratingsOf(key).slice(0, 2)"
                            :key="row.label"
                            class="text-muted-foreground block text-xs"
                            >{{ row.label }}: {{ row.value }}</span
                        >
                    </button>
                </li>
            </ul>
        </section>
    </article>
</template>
