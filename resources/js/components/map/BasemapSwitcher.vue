<script setup lang="ts">
import { Check, Languages, Layers } from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { computed } from 'vue';
import type { BasemapId } from './maplibre';
import { basemaps } from './maplibre';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { NAME_LANGUAGES, nameLanguage } from '@/lib/placeNames';
import type { NameLanguage } from '@/lib/placeNames';

// The background maps to choose between, in a corner of the map, the language
// place names are shown in (every map's, kept on the device), and any layer a
// page lays over them (the metro) after a divider. On a phone there is no
// room for them all: the maps and the names are behind one button.

const basemap = defineModel<BasemapId>({ required: true });

const phone = useMediaQuery('(max-width: 767px)');

const choose = (id: NameLanguage) => (nameLanguage.value = id);
const language = computed(() =>
    NAME_LANGUAGES.find((one) => one.id === nameLanguage.value)!,
);
</script>

<template>
    <div
        v-if="phone"
        class="absolute top-3 left-3 z-10 flex items-center gap-2 text-sm"
        data-test="basemaps"
    >
        <Popover>
            <PopoverTrigger as-child>
                <button
                    type="button"
                    class="bg-background/95 flex size-10 items-center justify-center rounded-full border shadow-md"
                    aria-label="The map and its names"
                    data-test="map-options"
                >
                    <Layers class="size-4.5" />
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" class="w-64 space-y-3 p-3">
                <div
                    class="grid grid-cols-2 gap-1.5"
                    role="radiogroup"
                    aria-label="Background map"
                >
                    <button
                        v-for="option in basemaps"
                        :key="option.id"
                        type="button"
                        role="radio"
                        :aria-checked="basemap === option.id"
                        class="h-10 rounded-md border text-sm"
                        :class="
                            basemap === option.id &&
                            'bg-primary text-primary-foreground border-transparent'
                        "
                        @click="basemap = option.id"
                    >
                        {{ option.label }}
                    </button>
                </div>
                <div role="radiogroup" aria-label="Place names in">
                    <p class="text-muted-foreground mb-1 text-xs">
                        Place names in
                    </p>
                    <button
                        v-for="option in NAME_LANGUAGES"
                        :key="option.id"
                        type="button"
                        role="radio"
                        :aria-checked="nameLanguage === option.id"
                        class="flex h-10 w-full items-center gap-2 rounded-md px-1 text-sm"
                        :data-test="`name-language-${option.id}`"
                        @click="choose(option.id)"
                    >
                        <Check
                            class="text-primary size-4"
                            :class="
                                nameLanguage === option.id ? '' : 'invisible'
                            "
                        />
                        {{ option.label }}
                    </button>
                </div>
            </PopoverContent>
        </Popover>
        <div
            v-if="$slots.default"
            class="bg-background/95 flex h-10 items-center rounded-full border p-1 shadow-md *:h-full *:rounded-full *:px-3"
        >
            <slot />
        </div>
    </div>
    <div
        v-else
        class="bg-background/95 absolute top-3 right-14 z-10 flex items-center gap-0.5 rounded-lg border p-0.5 text-xs shadow-md backdrop-blur"
        data-test="basemaps"
    >
        <Layers class="text-muted-foreground mx-1.5 size-3.5" />
        <button
            v-for="option in basemaps"
            :key="option.id"
            type="button"
            class="rounded-md px-2.5 py-1 transition-colors"
            :class="
                basemap === option.id
                    ? 'bg-primary text-primary-foreground'
                    : 'hover:bg-accent'
            "
            @click="basemap = option.id"
        >
            {{ option.label }}
        </button>
        <span class="bg-border mx-0.5 h-4 w-px" aria-hidden="true" />
        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <button
                    type="button"
                    class="hover:bg-accent flex items-center gap-1 rounded-md px-2 py-1 transition-colors"
                    title="The language place names are shown in"
                    data-test="name-language"
                >
                    <Languages class="text-muted-foreground size-3.5" />
                    {{ language?.label ?? 'Both' }}
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-60">
                <DropdownMenuLabel class="text-xs">
                    Place names in
                </DropdownMenuLabel>
                <DropdownMenuItem
                    v-for="option in NAME_LANGUAGES"
                    :key="option.id"
                    :data-test="`name-language-${option.id}`"
                    @select="choose(option.id)"
                >
                    <Check
                        class="size-3.5"
                        :class="nameLanguage === option.id ? '' : 'invisible'"
                    />
                    <span class="flex flex-col">
                        <span>{{ option.label }}</span>
                        <span class="text-muted-foreground text-xs">{{
                            option.hint
                        }}</span>
                    </span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
        <template v-if="$slots.default">
            <span class="bg-border mx-0.5 h-4 w-px" aria-hidden="true" />
            <slot />
        </template>
    </div>
</template>
