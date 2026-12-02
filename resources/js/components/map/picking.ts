import type {
    MapGeoJSONFeature,
    Map as MapLibreMap,
    SymbolLayerSpecification,
} from 'maplibre-gl';
import type { Candidate, Hit } from '@/lib/maps';
import { nameIn, namesOfFeature } from '@/lib/placeNames';

// What a click on a map lands on, and the names drawn beside a map's own
// points: the Maps page, a trip and a table's map share them.

/** The background map's layers of places a click can pick. */
export const PLACE_LAYERS = [
    'poi_r1',
    'poi_r7',
    'poi_r20',
    'poi_transit',
    'airport',
];

// A shop or landmark the map labels has its name in the tile itself
const POI_LAYERS = new Set(['poi', 'aerodrome_label']);

const fromFeature = (
    feature: MapGeoJSONFeature,
    lat: number,
    lng: number,
): Candidate => ({
    // In the language chosen, from the names the label carries in its tile
    name: nameIn(
        namesOfFeature(feature.properties),
        feature.properties.name ??
            feature.properties['name:latin'] ??
            'Unnamed place',
    ),
    names: namesOfFeature(feature.properties),
    address: '',
    kind: `${feature.properties.class ?? 'place'}/${feature.properties.subclass ?? feature.properties.class ?? ''}`,
    lat,
    lng,
});

/** The named place under a click, or else a pin dropped where it was. */
export function placeClicked(
    made: MapLibreMap,
    at: [number, number],
    lngLat: { lat: number; lng: number },
): Candidate {
    const poi = made
        .queryRenderedFeatures(at)
        .find(
            (feature) =>
                POI_LAYERS.has(feature.sourceLayer ?? '') &&
                feature.properties.name,
        );
    const [lng, lat] =
        poi?.geometry.type === 'Point'
            ? poi.geometry.coordinates
            : [lngLat.lng, lngLat.lat];

    return poi
        ? fromFeature(poi, lat, lng)
        : { name: 'Dropped pin', address: '', kind: '', lat, lng };
}

/**
 * A clicked place with what is there filled in: a dropped pin takes the
 * place's name and street address, a named place its whole address.
 */
export function withAddress(target: Candidate, hit: Hit): Candidate {
    const dropped = target.name === 'Dropped pin';

    return {
        ...target,
        name: dropped ? hit.name : target.name,
        address: dropped ? hit.address : hit.label,
        // A pin is what is there: its names in other languages with it
        ...(dropped && hit.osm ? { osm: hit.osm } : {}),
    };
}

/** The names beside a source's points, from `minzoom` in. */
export const pointLabels = (
    id: string,
    source: string,
    minzoom: number,
    dark: boolean,
): SymbolLayerSpecification => ({
    id,
    type: 'symbol',
    source,
    minzoom,
    layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-offset': [0, 1.1],
        'text-anchor': 'top',
        'text-optional': true,
    },
    paint: {
        'text-color': dark ? '#f8fafc' : '#0f172a',
        'text-halo-color': dark ? '#0f172a' : '#ffffff',
        'text-halo-width': 1.5,
    },
});
