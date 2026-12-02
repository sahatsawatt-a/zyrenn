import { useLocalStorage } from '@vueuse/core';
import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl';

// Which language place names are shown in, chosen once and kept on the device
// ("maps.names"): on every map's labels, in place search and on a place card.
// Each source has its own: the map's tiles carry a place's names in many
// languages, place search answers in English or in each place's own, and a
// place found by search has the rest asked of OpenStreetMap (map-services/names).

export type NameLanguage = 'both' | 'local' | 'en' | 'th';

export const NAME_LANGUAGES: {
    id: NameLanguage;
    label: string;
    hint: string;
}[] = [
    { id: 'both', label: 'Both', hint: 'English letters and the local name' },
    { id: 'local', label: 'Local', hint: 'As on the signs: 中文 in China' },
    { id: 'en', label: 'English', hint: 'English where there is one' },
    { id: 'th', label: 'ไทย', hint: 'Thai where there is one, else English' },
];

/** A place's names by language, as OpenStreetMap keeps them. */
export interface PlaceNames {
    local?: string;
    en?: string;
    zh?: string;
    th?: string;
}

/** The language chosen, the same everywhere on the page (and kept on the device). */
export const nameLanguage = useLocalStorage<NameLanguage>('maps.names', 'both');

/**
 * The name to show for a place in a language, from the names known for it --
 * falling back to English, then to the name it came with.
 */
export const nameIn = (
    names: PlaceNames | undefined,
    fallback: string,
    language: NameLanguage = nameLanguage.value,
) => {
    switch (language) {
        case 'local':
            return names?.local ?? fallback;
        case 'en':
            return names?.en ?? fallback;
        case 'th':
            return names?.th ?? names?.en ?? fallback;
        default:
            return fallback;
    }
};

/** Every name a place has, each once, but the one shown: "Shanghai Museum · 上海博物馆". */
export const otherNames = (names: PlaceNames | undefined, shown: string) =>
    [names?.th, names?.en, names?.local, names?.zh].filter(
        (name, at, all): name is string =>
            !!name && name !== shown && all.indexOf(name) === at,
    );

/** The names a map label's feature carries in its tile (OpenMapTiles' properties). */
export const namesOfFeature = (
    properties: Record<string, unknown>,
): PlaceNames => {
    const text = (key: string) =>
        typeof properties[key] === 'string' && properties[key]
            ? (properties[key] as string)
            : undefined;

    return Object.fromEntries(
        Object.entries({
            local: text('name'),
            en: text('name:en') ?? text('name_en'),
            zh: text('name:zh-Hans') ?? text('name:zh'),
            th: text('name:th'),
        }).filter(([, name]) => name),
    ) as PlaceNames;
};

// What a label reads, in each language: the map's own first, falling back
const LABELS: Record<Exclude<NameLanguage, 'both'>, ExpressionSpecification> = {
    local: ['coalesce', ['get', 'name'], ['get', 'name:latin']],
    en: [
        'coalesce',
        ['get', 'name:en'],
        ['get', 'name_en'],
        ['get', 'name:latin'],
        ['get', 'name'],
    ],
    th: [
        'coalesce',
        ['get', 'name:th'],
        ['get', 'name:en'],
        ['get', 'name_en'],
        ['get', 'name:latin'],
        ['get', 'name'],
    ],
};

// Each map's labels as its style drew them, to go back to for "Both"
type TextField = ExpressionSpecification | string;
const drawn = new WeakMap<MapLibreMap, Map<string, TextField>>();

/**
 * A map's place labels in a language: each label of the background map's
 * own (OpenMapTiles) that shows a name -- not road numbers, nor a page's own
 * layers. `loaded` after a style has just loaded, whose labels are its own
 * again (and may differ from the last style's).
 */
export function labelMap(
    map: MapLibreMap,
    language: NameLanguage,
    loaded = false,
) {
    let kept = drawn.get(map);

    if (!kept || loaded) {
        kept = new Map();
        drawn.set(map, kept);
    }

    // Layer by layer: getStyle() says nothing while any part of a style is
    // still coming, which a map with layers of its own often is
    for (const id of map.getLayersOrder()) {
        const layer = map.getLayer(id);

        if (layer?.type !== 'symbol' || layer.source !== 'openmaptiles') {
            continue;
        }

        if (!kept.has(id)) {
            const field = map.getLayoutProperty(id, 'text-field') as
                | TextField
                | undefined;

            if (!field || !JSON.stringify(field).includes('"name')) {
                continue;
            }

            kept.set(id, field);
        }

        map.setLayoutProperty(
            id,
            'text-field',
            language === 'both' ? kept.get(id) : LABELS[language],
        );
    }
}
