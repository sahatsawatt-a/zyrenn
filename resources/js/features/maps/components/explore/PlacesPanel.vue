<script setup lang="ts">
import { gpxToPlaces, placesToGpx } from '@/features/maps/lib/gpx';
import {
    ChevronRight,
    Download,
    Eye,
    EyeOff,
    Folder,
    Images,
    MapPin,
    MoreHorizontal,
    Pencil,
    Plus,
    Trash2,
    Upload,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import { groupLists } from '@/features/maps/lib/listGroups';
import RightClickMenu from '@/components/common/RightClickMenu.vue';
import IconPicker from '@/components/icons/IconPicker.vue';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { smallCopy } from '@/lib/drive';
import type { SavedPlace } from '@/lib/maps';
import type { PlaceStore } from '@/features/maps/composables/usePlaceStore';

// The saved places, by list: show or hide a list on the map, open a place,
// make, rename, restyle (icon and colour) or delete a list, and take the lot in or out
// as GeoJSON.

const props = defineProps<{ store: PlaceStore; editable: boolean }>();
const emit = defineEmits<{ open: [place: SavedPlace] }>();
// Places' own photos drawn on the map, as well as listed here
const photos = defineModel<boolean>('photos', { default: true });

const expanded = props.store.opened;

// Lists named "Ideas: Cafés", "Ideas: Food" sit under one "Ideas" row that
// folds them away and shows or hides them all; inside, each goes by the rest
// of its name. Groups start folded.
const rows = computed(() => groupLists(props.store.lists.value));
// group: keys can't meet a list's ref_id
const groupOpen = computed(() =>
    Object.fromEntries(
        Object.entries(expanded.value)
            .filter(([key]) => key.startsWith('group:'))
            .map(([key, open]) => [key.slice(6), open]),
    ),
);
const flipGroup = (prefix: string) => {
    expanded.value[`group:${prefix}`] = !expanded.value[`group:${prefix}`];
};
const groupShown = (lists: { ref_id: string }[]) =>
    lists.some((list) => props.store.visible(list.ref_id));
const groupCount = (lists: { ref_id: string }[]) =>
    lists.reduce(
        (sum, list) => sum + props.store.placesIn(list.ref_id).length,
        0,
    );
const toggleGroup = (lists: { ref_id: string }[]) =>
    props.store.showAll(
        lists.map((list) => list.ref_id),
        !groupShown(lists),
    );

// A right-click on a list or a place: its menu where it was clicked, in
// place of the browser's -- a list's show or hide, rename and delete; a
// place's open, move to another list and delete
type List = PlaceStore['lists']['value'][number];
const menu = ref<InstanceType<typeof RightClickMenu> | null>(null);
const menuFor = ref<
    { list: List; place?: never } | { place: SavedPlace; list?: never } | null
>(null);

function rightClicked(
    event: MouseEvent,
    on: NonNullable<typeof menuFor.value>,
) {
    menuFor.value = on;
    menu.value?.openAt(event);
}
const naming = ref<string | null>(null);
const nameDraft = ref('');
const newList = ref('');
const message = ref('');
const picker = ref<HTMLInputElement>();

const add = async () => {
    const name = newList.value.trim();

    if (name) {
        const list = await props.store.addList(name);

        if (list) {
            expanded.value[list.ref_id] = true;
            newList.value = '';
        }
    }
};

const rename = (ref: string, name: string) => {
    naming.value = ref;
    nameDraft.value = name;
};

const saveName = async () => {
    if (naming.value && nameDraft.value.trim()) {
        await props.store.renameList(naming.value, nameDraft.value.trim());
    }

    naming.value = null;
};

const download = () => {
    const blob = new Blob(
        [JSON.stringify(props.store.exportGeoJson(), null, 2)],
        {
            type: 'application/geo+json',
        },
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'places.geojson';
    link.click();
    URL.revokeObjectURL(link.href);
};

const downloadGpx = () => {
    const blob = new Blob([placesToGpx(props.store.exportGeoJson())], {
        type: 'application/gpx+xml',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'places.gpx';
    link.click();
    URL.revokeObjectURL(link.href);
};

// A GPS file or a GeoJSON one, by what is in it
const readFile = async (file: File) => {
    const text = await file.text();

    if (!text.trimStart().startsWith('<')) {
        return { data: JSON.parse(text) as unknown, lines: 0 };
    }

    const { collection, lines } = gpxToPlaces(text);

    return { data: collection as unknown, lines };
};

const upload = async (event: Event) => {
    const file = (event.target as HTMLInputElement).files?.[0];

    if (!file) {
        return;
    }

    try {
        const { data, lines } = await readFile(file);
        const { added, skipped: others } = await props.store.importGeoJson(
            data,
            (done, of) => (message.value = `Adding ${done} of ${of}…`),
        );
        const skipped = others + lines;

        message.value = `Added ${added} place${added === 1 ? '' : 's'}${skipped ? `; left out ${skipped} line${skipped === 1 ? '' : 's'} or area${skipped === 1 ? '' : 's'}` : ''}.`;
    } catch (thrown) {
        message.value =
            thrown instanceof SyntaxError
                ? 'That file is not JSON.'
                : (thrown as Error).message;
    }

    (event.target as HTMLInputElement).value = '';
};
</script>

<template>
    <div class="flex flex-col" data-test="places">
        <div class="flex items-center justify-between gap-3 px-4 pt-3 pb-1">
            <h2 class="text-sm font-semibold">Your places</h2>
            <div class="flex items-center gap-3">
                <label
                    v-if="store.places.value.some((place) => place.photo)"
                    class="text-muted-foreground flex cursor-pointer items-center gap-1.5 text-xs"
                    title="Show places' photos on the map when zoomed in"
                    data-test="photos-on-map"
                >
                    <Images class="size-3.5" /> Photos
                    <Switch v-model="photos" aria-label="Photos on map" />
                </label>
                <span class="text-muted-foreground text-xs"
                    >{{ store.places.value.length }} saved</span
                >
            </div>
        </div>
        <p
            v-if="store.error.value"
            class="bg-destructive/10 text-destructive mx-4 mt-1 rounded-md px-2 py-1 text-xs"
        >
            {{ store.error.value }}
        </p>

        <template
            v-for="row in rows"
            :key="
                row.kind === 'group' ? `group:${row.prefix}` : row.list.ref_id
            "
        >
            <div
                v-if="row.kind === 'group'"
                class="flex items-center gap-2 border-b px-4 py-2"
                data-test="place-list-group"
            >
                <button
                    type="button"
                    class="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
                    :aria-label="
                        groupOpen[row.prefix]
                            ? `Fold ${row.prefix}`
                            : `Open ${row.prefix}`
                    "
                    :data-test="`group-${row.prefix}`"
                    @click="flipGroup(row.prefix)"
                >
                    <ChevronRight
                        class="text-muted-foreground size-3.5 shrink-0 transition-transform"
                        :class="groupOpen[row.prefix] && 'rotate-90'"
                    />
                    <Folder class="text-muted-foreground size-4 shrink-0" />
                    <span class="truncate font-semibold">{{ row.prefix }}</span>
                    <span class="text-muted-foreground text-xs"
                        >{{ row.lists.length }} lists ·
                        {{ groupCount(row.lists) }}</span
                    >
                </button>
                <button
                    type="button"
                    class="text-muted-foreground hover:bg-accent rounded p-1"
                    :aria-label="
                        groupShown(row.lists)
                            ? `Hide all of ${row.prefix} on the map`
                            : `Show all of ${row.prefix} on the map`
                    "
                    :data-test="`toggle-group-${row.prefix}`"
                    @click="toggleGroup(row.lists)"
                >
                    <Eye v-if="groupShown(row.lists)" class="size-4" />
                    <EyeOff v-else class="size-4 opacity-60" />
                </button>
            </div>
            <section
                v-else-if="!row.group || groupOpen[row.group]"
                class="border-b last:border-b-0"
                :class="row.group && 'bg-muted/30'"
            >
                <div
                    class="group flex items-center gap-2 py-2 pr-4"
                    :class="row.group ? 'pl-8' : 'pl-4'"
                    data-test="place-list-row"
                    @contextmenu="rightClicked($event, { list: row.list })"
                >
                    <button
                        type="button"
                        class="shrink-0"
                        :aria-label="
                            expanded[row.list.ref_id]
                                ? `Fold ${row.list.name}`
                                : `Open ${row.list.name}`
                        "
                        @click="
                            expanded[row.list.ref_id] =
                                !expanded[row.list.ref_id]
                        "
                    >
                        <ChevronRight
                            class="text-muted-foreground size-3.5 transition-transform"
                            :class="expanded[row.list.ref_id] && 'rotate-90'"
                        />
                    </button>
                    <IconPicker
                        :model-value="row.list.icon"
                        :color="row.list.color"
                        :label="`${row.list.name}'s icon`"
                        colorable
                        :disabled="!editable"
                        @update:model-value="
                            (icon) =>
                                icon &&
                                store.restyleList(row.list.ref_id, { icon })
                        "
                        @update:color="
                            (color) =>
                                color &&
                                store.restyleList(row.list.ref_id, { color })
                        "
                    />
                    <button
                        type="button"
                        class="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
                        :data-test="`list-${row.list.name}`"
                        @click="
                            expanded[row.list.ref_id] =
                                !expanded[row.list.ref_id]
                        "
                    >
                        <input
                            v-if="naming === row.list.ref_id"
                            v-model="nameDraft"
                            class="bg-background min-w-0 flex-1 rounded border px-1 text-sm"
                            aria-label="List name"
                            @click.stop
                            @keydown.enter="saveName"
                            @keydown.escape="naming = null"
                            @blur="saveName"
                        />
                        <span v-else class="truncate font-medium">{{
                            row.short
                        }}</span>
                        <span class="text-muted-foreground text-xs">{{
                            store.placesIn(row.list.ref_id).length
                        }}</span>
                    </button>
                    <button
                        type="button"
                        class="text-muted-foreground hover:bg-accent rounded p-1"
                        :aria-label="
                            store.visible(row.list.ref_id)
                                ? `Hide ${row.list.name} on the map`
                                : `Show ${row.list.name} on the map`
                        "
                        :data-test="`toggle-${row.list.name}`"
                        @click="store.toggle(row.list.ref_id)"
                    >
                        <Eye
                            v-if="store.visible(row.list.ref_id)"
                            class="size-4"
                        />
                        <EyeOff v-else class="size-4 opacity-60" />
                    </button>
                    <DropdownMenu v-if="editable">
                        <DropdownMenuTrigger as-child>
                            <button
                                type="button"
                                class="text-muted-foreground hover:bg-accent rounded p-1"
                                :aria-label="`${row.list.name} options`"
                            >
                                <MoreHorizontal class="size-4" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                @select="rename(row.list.ref_id, row.list.name)"
                            >
                                <Pencil class="size-4" /> Rename
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                class="text-destructive"
                                @select="store.removeList(row.list.ref_id)"
                            >
                                <Trash2 class="size-4" />
                                {{
                                    store.placesIn(row.list.ref_id).length &&
                                    store.lists.value.length > 1
                                        ? 'Delete, moving its places'
                                        : 'Delete'
                                }}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>

                <ul v-if="expanded[row.list.ref_id]" class="pb-2">
                    <li
                        v-for="place in store.placesIn(row.list.ref_id)"
                        :key="place.ref_id"
                        class="hover:bg-accent flex cursor-pointer items-center gap-3 py-1.5 pr-4 pl-12"
                        data-test="place-row"
                        @click="emit('open', place)"
                        @contextmenu="rightClicked($event, { place })"
                    >
                        <div class="min-w-0 flex-1">
                            <div class="truncate text-sm">{{ place.name }}</div>
                            <div
                                v-if="place.note || place.address"
                                class="text-muted-foreground truncate text-xs"
                            >
                                {{ place.note || place.address }}
                            </div>
                        </div>
                        <img
                            v-if="place.photo"
                            :src="smallCopy(place.photo, 'pin')"
                            alt=""
                            loading="lazy"
                            referrerpolicy="no-referrer"
                            class="size-10 shrink-0 rounded-md object-cover"
                            data-test="place-row-photo"
                        />
                    </li>
                    <li
                        v-if="!store.placesIn(row.list.ref_id).length"
                        class="text-muted-foreground py-1.5 pr-4 pl-12 text-xs"
                    >
                        Nothing here yet -- search or click the map, then Save.
                    </li>
                </ul>
            </section>
        </template>

        <p
            v-if="!store.lists.value.length"
            class="text-muted-foreground px-4 py-3 text-sm"
        >
            Search for a place or click the map, then save it to a list.
        </p>

        <template v-if="editable">
            <form class="flex gap-2 px-4 py-3" @submit.prevent="add">
                <input
                    v-model="newList"
                    placeholder="New list"
                    class="bg-background dark:bg-input/30 h-8 flex-1 rounded-md border px-2 text-sm"
                    data-test="new-list"
                />
                <Button size="sm" variant="outline" type="submit"
                    ><Plus class="size-4" /> Add</Button
                >
            </form>

            <div class="space-y-2 border-t px-4 py-3">
                <div class="flex gap-2">
                    <Button
                        size="sm"
                        variant="ghost"
                        class="flex-1"
                        @click="download"
                    >
                        <Download class="size-4" /> GeoJSON
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        class="flex-1"
                        data-test="places-export-gpx"
                        @click="downloadGpx"
                    >
                        <Download class="size-4" /> GPX
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        class="flex-1"
                        @click="picker?.click()"
                    >
                        <Upload class="size-4" /> Import
                    </Button>
                    <input
                        ref="picker"
                        type="file"
                        accept=".geojson,.json,.gpx,application/geo+json,application/json,application/gpx+xml"
                        data-test="places-import"
                        class="hidden"
                        @change="upload"
                    />
                </div>
                <p v-if="message" class="text-muted-foreground text-xs">
                    {{ message }}
                </p>
            </div>
        </template>

        <RightClickMenu ref="menu">
            <template v-if="menuFor?.list">
                <DropdownMenuItem @select="store.toggle(menuFor.list.ref_id)">
                    <template v-if="store.visible(menuFor.list.ref_id)">
                        <EyeOff /> Hide on the map
                    </template>
                    <template v-else><Eye /> Show on the map</template>
                </DropdownMenuItem>
                <template v-if="editable">
                    <DropdownMenuItem
                        @select="rename(menuFor.list.ref_id, menuFor.list.name)"
                    >
                        <Pencil /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        variant="destructive"
                        @select="store.removeList(menuFor.list.ref_id)"
                    >
                        <Trash2 /> Delete
                    </DropdownMenuItem>
                </template>
            </template>
            <template v-else-if="menuFor?.place">
                <DropdownMenuItem @select="emit('open', menuFor.place)">
                    <MapPin /> Open
                </DropdownMenuItem>
                <template v-if="editable">
                    <template
                        v-if="
                            store.lists.value.some(
                                (one) => one.ref_id !== menuFor?.place?.list,
                            )
                        "
                    >
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel class="text-xs font-normal"
                            >Move to</DropdownMenuLabel
                        >
                        <DropdownMenuItem
                            v-for="other in store.lists.value.filter(
                                (one) => one.ref_id !== menuFor?.place?.list,
                            )"
                            :key="other.ref_id"
                            @select="
                                store.update(menuFor.place.ref_id, {
                                    list: other.ref_id,
                                })
                            "
                        >
                            <span
                                class="size-2.5 shrink-0 rounded-full"
                                :style="{ backgroundColor: other.color }"
                            />
                            {{ other.name }}
                        </DropdownMenuItem>
                    </template>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                        variant="destructive"
                        @select="store.remove(menuFor.place.ref_id)"
                    >
                        <Trash2 /> Delete
                    </DropdownMenuItem>
                </template>
            </template>
        </RightClickMenu>
    </div>
</template>
