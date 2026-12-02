<script setup lang="ts">
import {
    Bookmark,
    Check,
    ChevronLeft,
    ChevronRight,
    Copy,
    ExternalLink,
    Globe,
    ImagePlus,
    LoaderCircle,
    MapPin,
    Navigation,
    Phone,
    Sparkles,
    Star,
    Trash2,
    X,
} from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import IconByName from '@/components/icons/IconByName.vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import type { PickedMedia } from '@/components/media/MediaPickerDialog.vue';
import VideoPlayer from '@/components/media/VideoPlayer.vue';
import { useMediaViewer } from '@/composables/useMediaViewer';
import type { ViewerItem } from '@/composables/useMediaViewer';
import { amapPlaceLink, openedInApp } from '@/lib/amap';
import { nameIn, nameLanguage, otherNames } from '@/lib/placeNames';
import type { PlaceNames } from '@/lib/placeNames';
import { parseYouTube, youTubeEmbed } from '@/lib/youtube';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Candidate, PlaceInfo } from '@/lib/maps';
import { namesOf, placeInfo } from '@/lib/maps';
import { readHours, WEEKDAYS } from '@/features/maps/lib/hours';
import type { PlaceStore } from '@/features/maps/composables/usePlaceStore';

// One place, however it was found. Not saved: save it to a list. Saved:
// rename it, note it, move it to another list, or forget it. Either way,
// Google's hours and rating when asked for -- and kept, once saved.

const props = defineProps<{
    place: Candidate;
    store: PlaceStore;
    /** A project's viewers look, and change nothing. */
    editable: boolean;
}>();
const emit = defineEmits<{
    close: [];
    directionsTo: [place: Candidate];
    directionsFrom: [place: Candidate];
    saved: [place: Candidate];
}>();

const saved = computed(() =>
    props.store.places.value.find(
        (place) => place.ref_id === props.place.savedId,
    ),
);
const list = computed(() =>
    saved.value ? props.store.listOf(saved.value) : null,
);

// Its names in each language: a map label brings them, a place found by
// search has them asked of OpenStreetMap by its id
const fetchedNames = ref<PlaceNames>({});
const names = computed<PlaceNames>(() => ({
    ...fetchedNames.value,
    ...props.place.names,
}));

watch(
    () => props.place.osm,
    (osm) => {
        fetchedNames.value = {};

        if (osm && !props.place.names) {
            namesOf(osm)
                .then((found) => {
                    if (props.place.osm === osm) {
                        fetchedNames.value = found;
                    }
                })
                .catch(() => {});
        }
    },
    { immediate: true },
);

/** Its name in the language chosen -- a saved place's own, as it was named. */
const shownName = computed(() =>
    saved.value
        ? props.place.name
        : nameIn(names.value, props.place.name, nameLanguage.value),
);
/** The rest of its names: "Shanghai Museum · 上海博物馆". */
const alsoCalled = computed(() =>
    otherNames(names.value, saved.value?.name ?? shownName.value),
);

// Google's details: a saved place keeps them; anything else is asked for
const asked = ref<PlaceInfo | null>(null);
const info = computed(() => saved.value?.details ?? asked.value);
const looking = ref(false);
const infoError = ref('');
const copied = ref(false);

// A new place, not the same one with its address just arrived
watch(
    // A string: a new array each time would always count as a change
    () => `${props.place.lat},${props.place.lng},${props.place.savedId ?? ''}`,
    () => {
        asked.value = null;
        infoError.value = '';
        copied.value = false;
    },
);

const lookUp = async () => {
    looking.value = true;
    infoError.value = '';

    try {
        asked.value = await placeInfo(props.place);

        if (saved.value && props.editable) {
            await props.store.update(saved.value.ref_id, {
                details: asked.value,
            });
        }
    } catch (thrown) {
        infoError.value = (thrown as Error).message;
    } finally {
        looking.value = false;
    }
};

const keep = async (into?: string) => {
    // Kept under the name shown, in the language chosen
    const place = await props.store.save(
        { ...props.place, name: shownName.value },
        into,
        asked.value,
    );

    if (place) {
        emit('saved', { ...props.place, savedId: place.ref_id });
    }
};

const forget = async () => {
    if (saved.value) {
        const ref = saved.value.ref_id;
        emit('saved', { ...props.place, savedId: undefined });
        await props.store.remove(ref);
    }
};

// Its own photos, then its videos: across the top, one at a time with
// arrows between them; a photo larger when clicked, a video played where it
// is (a YouTube one in YouTube's player). An editor adds more with the
// picker (upload, the Drive, a link), makes the photo shown the cover --
// first, the one the map and the list draw -- or takes the one shown off
type Shown = { type: 'image' | 'video' | 'youtube'; src: string };

const viewer = useMediaViewer();
const picking = ref(false);
const photos = computed(() => {
    const own = saved.value?.photos ?? [];

    return own.length ? own : saved.value?.photo ? [saved.value.photo] : [];
});
const videos = computed(() => saved.value?.videos ?? []);
const items = computed<Shown[]>(() => [
    ...photos.value.map((src) => ({ type: 'image' as const, src })),
    ...videos.value.map((src) => ({
        type: parseYouTube(src) ? ('youtube' as const) : ('video' as const),
        src,
    })),
]);
const at = ref(0);
// The one shown, kept inside the photos and videos as they come and go
const index = computed(() =>
    Math.min(at.value, Math.max(0, items.value.length - 1)),
);
const shown = computed(() => items.value[index.value] ?? null);
const youtube = computed(() => {
    const found =
        shown.value?.type === 'youtube' && parseYouTube(shown.value.src);

    return found ? youTubeEmbed(found.video, found.start) : null;
});
watch(
    () => props.place.savedId,
    () => (at.value = 0),
);

const step = (by: number) => {
    const count = items.value.length;
    at.value = (((index.value + by) % count) + count) % count;
};

// Larger, with the others that play here: YouTube's stay on the card
const viewPhoto = () => {
    const viewed = items.value.filter((item) => item.type !== 'youtube');
    const from = viewed.indexOf(shown.value!);

    if (from >= 0) {
        viewer.open(
            viewed.map((item): ViewerItem =>
                item.type === 'image'
                    ? { type: 'image', src: item.src, alt: props.place.name }
                    : { type: 'video', src: item.src, title: props.place.name },
            ),
            from,
        );
    }
};

const setMedia = (changes: { photos?: string[]; videos?: string[] }) => {
    if (saved.value) {
        void props.store.update(saved.value.ref_id, changes);
    }
};

// Pictures after the photos, videos after the videos; the first added shown
const picked = (media: PickedMedia<'media'>[]) => {
    const fresh = (kind: 'image' | 'video', had: string[]) => [
        ...new Set(
            media
                .filter((one) => one.kind === kind)
                .map((one) => one.src)
                .filter((src) => !had.includes(src)),
        ),
    ];
    const pictures = fresh('image', photos.value);
    const clips = fresh('video', videos.value);

    if (!pictures.length && !clips.length) {
        return;
    }

    const first = pictures.length
        ? photos.value.length
        : photos.value.length + videos.value.length;
    setMedia({
        ...(pictures.length ? { photos: [...photos.value, ...pictures] } : {}),
        ...(clips.length ? { videos: [...videos.value, ...clips] } : {}),
    });
    at.value = first;
};

const removeShown = () => {
    const gone = shown.value;

    if (!gone) {
        return;
    }

    setMedia(
        gone.type === 'image'
            ? { photos: photos.value.filter((src) => src !== gone.src) }
            : { videos: videos.value.filter((src) => src !== gone.src) },
    );
    at.value = Math.max(0, index.value - 1);
};

const makeCover = () => {
    const chosen = photos.value[index.value];
    setMedia({
        photos: [chosen, ...photos.value.filter((src) => src !== chosen)],
    });
    at.value = 0;
};

const coordinates = computed(
    () => `${props.place.lat.toFixed(6)}, ${props.place.lng.toFixed(6)}`,
);

/** The place in AMap, which opens its app on a phone. */
const amapLink = computed(() =>
    // AMap reads Chinese best: the place's own name where it is known
    amapPlaceLink(
        props.place.lat,
        props.place.lng,
        names.value.local ?? props.place.name,
    ),
);

const copy = async () => {
    try {
        await navigator.clipboard.writeText(coordinates.value);
        copied.value = true;
    } catch {
        // clipboard refused; the numbers are on screen to select by hand
    }
};

// "amenity/place_of_worship" reads as "place of worship"
const kind = computed(() => {
    const [, what] = (props.place.kind || '').split('/');

    return (
        info.value?.type ||
        (what && what !== 'yes' ? what.replaceAll('_', ' ') : '')
    );
});

const today = WEEKDAYS[(new Date().getDay() + 6) % 7];
</script>

<template>
    <div class="space-y-4 p-4" data-test="place-card">
        <div v-if="shown" class="relative" data-test="place-photos">
            <button
                v-if="shown.type === 'image'"
                type="button"
                class="block w-full overflow-hidden rounded-lg"
                aria-label="Open photo"
                @click="viewPhoto"
            >
                <img
                    :src="shown.src"
                    :alt="place.name"
                    referrerpolicy="no-referrer"
                    class="h-44 w-full object-cover"
                    data-test="place-photo"
                />
            </button>
            <iframe
                v-else-if="youtube"
                :key="shown.src"
                :src="youtube"
                :title="`${place.name} on YouTube`"
                class="h-44 w-full rounded-lg bg-black"
                loading="lazy"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                allow="
                    accelerometer;
                    autoplay;
                    clipboard-write;
                    encrypted-media;
                    gyroscope;
                    picture-in-picture;
                "
                referrerpolicy="strict-origin-when-cross-origin"
                allowfullscreen
                data-test="place-youtube"
            ></iframe>
            <VideoPlayer
                v-else
                :key="shown.src"
                :src="shown.src"
                :title="place.name"
                class="h-44 w-full overflow-hidden rounded-lg bg-black"
                data-test="place-video"
            />
            <template v-if="items.length > 1">
                <button
                    type="button"
                    class="bg-background/80 hover:bg-background absolute top-1/2 left-2 -translate-y-1/2 rounded-full p-1 shadow"
                    aria-label="Previous"
                    data-test="photo-previous"
                    @click="step(-1)"
                >
                    <ChevronLeft class="size-4" />
                </button>
                <button
                    type="button"
                    class="bg-background/80 hover:bg-background absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 shadow"
                    aria-label="Next"
                    data-test="photo-next"
                    @click="step(1)"
                >
                    <ChevronRight class="size-4" />
                </button>
                <span
                    class="bg-background/80 absolute top-2 left-2 rounded-full px-2 py-0.5 text-xs shadow"
                    data-test="photo-count"
                    >{{ index + 1 }} / {{ items.length }}</span
                >
            </template>
            <!-- Over a video, at the top: its own controls are at the bottom -->
            <div
                v-if="editable"
                class="absolute right-2 flex gap-1"
                :class="shown.type === 'image' ? 'bottom-2' : 'top-2'"
            >
                <Button
                    v-if="shown.type === 'image' && index > 0"
                    size="sm"
                    variant="secondary"
                    class="h-7 px-2 shadow"
                    title="Show this one on the map and in the list"
                    data-test="cover-photo"
                    @click="makeCover"
                >
                    <Star class="size-3.5" /> Cover
                </Button>
                <Button
                    size="sm"
                    variant="secondary"
                    class="h-7 px-2 shadow"
                    title="Add photos or videos"
                    data-test="add-more-photos"
                    @click="picking = true"
                >
                    <ImagePlus class="size-3.5" /> Add
                </Button>
                <Button
                    size="sm"
                    variant="secondary"
                    class="h-7 px-2 shadow"
                    :aria-label="
                        shown.type === 'image'
                            ? 'Remove this photo'
                            : 'Remove this video'
                    "
                    data-test="remove-photo"
                    @click="removeShown"
                >
                    <Trash2 class="size-3.5" />
                </Button>
            </div>
        </div>

        <div class="flex items-start gap-2">
            <div class="min-w-0 flex-1">
                <input
                    v-if="saved && editable"
                    :value="saved.name"
                    class="hover:bg-accent/60 focus:bg-accent -mx-1 w-full rounded px-1 text-lg leading-tight font-semibold outline-none"
                    aria-label="Name"
                    @change="
                        store.update(saved.ref_id, {
                            name: ($event.target as HTMLInputElement).value,
                        })
                    "
                />
                <h2
                    v-else
                    class="text-lg leading-tight font-semibold"
                    data-test="place-name"
                >
                    {{ shownName }}
                </h2>
                <p
                    v-if="alsoCalled.length"
                    class="text-muted-foreground mt-0.5 text-sm"
                    data-test="place-other-names"
                >
                    {{ alsoCalled.join(' · ') }}
                </p>
                <p
                    v-if="kind"
                    class="text-muted-foreground mt-0.5 text-sm capitalize"
                >
                    {{ kind }}
                </p>
            </div>
            <button
                type="button"
                class="text-muted-foreground hover:bg-accent rounded-md p-1"
                aria-label="Close"
                @click="emit('close')"
            >
                <X class="size-4" />
            </button>
        </div>

        <div class="flex flex-wrap gap-2">
            <Button
                size="sm"
                data-test="directions-to"
                @click="emit('directionsTo', place)"
            >
                <Navigation class="size-4" /> Directions
            </Button>
            <Button
                size="sm"
                variant="outline"
                @click="emit('directionsFrom', place)"
                >Start here</Button
            >
            <Button
                v-if="saved && editable && !shown"
                size="sm"
                variant="outline"
                title="Add photos or videos"
                data-test="add-photo"
                @click="picking = true"
            >
                <ImagePlus class="size-4" /> Photo / video
            </Button>

            <DropdownMenu v-if="editable">
                <DropdownMenuTrigger as-child>
                    <Button
                        size="sm"
                        variant="outline"
                        :data-test="saved ? 'saved-in' : 'save-place'"
                    >
                        <IconByName
                            v-if="saved"
                            :name="list?.icon"
                            class="size-4"
                            :style="{ color: list?.color }"
                        />
                        <Bookmark v-else class="size-4" />
                        {{ saved ? list?.name : 'Save' }}
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" class="w-52">
                    <DropdownMenuLabel>{{
                        saved ? 'Move to' : 'Save to'
                    }}</DropdownMenuLabel>
                    <DropdownMenuItem
                        v-for="each in store.lists.value"
                        :key="each.ref_id"
                        :data-test="`list-option-${each.name}`"
                        @select="
                            saved
                                ? store.update(saved.ref_id, {
                                      list: each.ref_id,
                                  })
                                : keep(each.ref_id)
                        "
                    >
                        <IconByName
                            :name="each.icon"
                            class="size-4"
                            :style="{ color: each.color }"
                        />
                        {{ each.name }}
                        <Check
                            v-if="saved?.list === each.ref_id"
                            class="ml-auto size-4"
                        />
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        v-if="!store.lists.value.length"
                        @select="keep()"
                    >
                        <Bookmark class="size-4" /> Saved
                    </DropdownMenuItem>
                    <template v-if="saved">
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            class="text-destructive"
                            data-test="forget-place"
                            @select="forget"
                        >
                            <Trash2 class="size-4" /> Remove from saved
                        </DropdownMenuItem>
                    </template>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>

        <!-- Google's details: hours, rating, photo -->
        <section
            class="space-y-3 rounded-lg border p-3 text-sm"
            data-test="place-info"
        >
            <button
                v-if="!info && !looking"
                type="button"
                class="text-primary flex items-center gap-2 hover:underline"
                data-test="look-up"
                @click="lookUp"
            >
                <Sparkles class="size-4" /> Opening hours &amp; rating
                <span class="text-muted-foreground text-xs">from Google</span>
            </button>
            <p
                v-if="looking"
                class="text-muted-foreground flex items-center gap-2 text-xs"
            >
                <LoaderCircle class="size-3.5 animate-spin" /> Asking Google…
            </p>
            <p v-if="infoError" class="text-destructive text-xs">
                {{ infoError }}
            </p>

            <p v-if="info && !info.found" class="text-muted-foreground text-xs">
                Google has nothing by this name within 400 m of here.
            </p>
            <template v-else-if="info">
                <div class="flex gap-3">
                    <img
                        v-if="info.thumbnail"
                        :src="info.thumbnail"
                        alt=""
                        class="size-16 shrink-0 rounded-md object-cover"
                        referrerpolicy="no-referrer"
                    />
                    <div class="min-w-0 space-y-1">
                        <div
                            v-if="info.rating"
                            class="flex items-center gap-1"
                            data-test="rating"
                        >
                            <Star
                                class="size-4 fill-amber-400 text-amber-400"
                            />
                            <span class="font-semibold">{{ info.rating }}</span>
                            <span class="text-muted-foreground text-xs">
                                ({{
                                    (info.reviews ?? 0).toLocaleString()
                                }}
                                reviews){{
                                    info.price ? ` · ${info.price}` : ''
                                }}
                            </span>
                        </div>
                        <p
                            v-if="info.description"
                            class="text-muted-foreground text-xs"
                        >
                            {{ info.description }}
                        </p>
                    </div>
                </div>

                <table
                    v-if="info.hours"
                    class="w-full text-xs"
                    data-test="hours"
                >
                    <tr
                        v-for="weekday in WEEKDAYS"
                        :key="weekday"
                        :class="weekday === today && 'font-semibold'"
                    >
                        <td class="w-12 py-0.5 capitalize">
                            {{ weekday.slice(0, 3) }}
                        </td>
                        <td
                            :class="
                                readHours(info.hours[weekday])?.kind ===
                                    'closed' && 'text-destructive'
                            "
                        >
                            {{ info.hours[weekday] ?? '–' }}
                        </td>
                    </tr>
                </table>
                <p v-else class="text-muted-foreground text-xs">
                    No opening hours listed.
                </p>

                <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <a
                        v-if="info.phone"
                        :href="`tel:${info.phone}`"
                        class="text-primary flex items-center gap-1 hover:underline"
                    >
                        <Phone class="size-3.5" /> {{ info.phone }}
                    </a>
                    <a
                        v-if="info.website"
                        :href="info.website"
                        target="_blank"
                        rel="noopener"
                        class="text-primary flex items-center gap-1 hover:underline"
                    >
                        <Globe class="size-3.5" /> Website
                    </a>
                </div>
            </template>
        </section>

        <label v-if="saved" class="block space-y-1">
            <span class="text-muted-foreground text-xs">Note</span>
            <textarea
                :value="saved.note"
                rows="3"
                :readonly="!editable"
                class="bg-background focus-visible:ring-ring/50 dark:bg-input/30 w-full resize-none rounded-md border px-2.5 py-2 text-sm outline-none focus-visible:ring-[3px]"
                placeholder="Opening hours, who to ask for, the side entrance…"
                @change="
                    store.update(saved.ref_id, {
                        note: ($event.target as HTMLTextAreaElement).value,
                    })
                "
            />
        </label>

        <dl class="space-y-2 text-sm">
            <div v-if="place.address">
                <dt class="text-muted-foreground text-xs">Address</dt>
                <dd>{{ place.address }}</dd>
            </div>
            <div>
                <dt class="text-muted-foreground text-xs">Coordinates</dt>
                <dd class="flex items-center gap-2 font-mono text-xs">
                    {{ coordinates }}
                    <button
                        type="button"
                        class="text-primary flex items-center gap-1 hover:underline"
                        @click="copy"
                    >
                        <Check v-if="copied" class="size-3.5" />
                        <Copy v-else class="size-3.5" />
                        {{ copied ? 'Copied' : 'Copy' }}
                    </button>
                </dd>
            </div>
        </dl>

        <!-- AMap is the map that works in mainland China; on a phone it opens its app -->
        <a
            class="text-primary flex items-center gap-1 text-sm hover:underline"
            :href="amapLink"
            target="_blank"
            rel="noopener"
            data-test="place-amap"
            @click="openedInApp($event, amapLink)"
        >
            <MapPin class="size-3.5" /> Open in AMap (高德地图)
            <ExternalLink class="size-3" />
        </a>

        <a
            class="text-muted-foreground flex items-center gap-1 text-xs hover:underline"
            :href="`https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lng}#map=18/${place.lat}/${place.lng}`"
            target="_blank"
            rel="noopener"
        >
            Open in OpenStreetMap <ExternalLink class="size-3" />
        </a>

        <MediaPickerDialog
            v-if="saved && editable"
            v-model:open="picking"
            kind="media"
            destination="the place"
            youtube
            @insert="picked"
        />
    </div>
</template>
