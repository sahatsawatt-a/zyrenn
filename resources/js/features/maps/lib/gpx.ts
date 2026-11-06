// Places as GPX, the file GPS units, walking and cycling apps read and write.
// A place is a waypoint; a route's or a track's points are lines, not places, so
// they are counted and left out, as lines in a GeoJSON file are.

const escaped = (text: string) =>
    text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

export function placesToGpx(collection: GeoJSON.FeatureCollection): string {
    const points = collection.features.flatMap((feature) => {
        if (feature.geometry?.type !== 'Point') {
            return [];
        }

        const [lng, lat] = feature.geometry.coordinates;
        const props = (feature.properties ?? {}) as Record<string, unknown>;
        const text = (key: string) =>
            typeof props[key] === 'string' ? (props[key] as string) : '';
        const line = (tag: string, value: string) =>
            value ? `    <${tag}>${escaped(value)}</${tag}>` : '';

        return [
            [
                `  <wpt lat="${lat}" lon="${lng}">`,
                line('name', text('name')),
                line('desc', text('note')),
                line('cmt', text('address')),
                line('type', text('list')),
                '  </wpt>',
            ]
                .filter(Boolean)
                .join('\n'),
        ];
    });

    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="Zyrenn" xmlns="http://www.topografix.com/GPX/1/1">',
        ...points,
        '</gpx>',
        '',
    ].join('\n');
}

/**
 * A GPX file's waypoints as GeoJSON points, each to go in the list its type
 * names; a route's or a track's points counted as `lines`.
 */
export function gpxToPlaces(text: string): {
    collection: GeoJSON.FeatureCollection;
    lines: number;
} {
    const doc = new DOMParser().parseFromString(text, 'application/xml');

    if (doc.querySelector('parsererror') || !doc.querySelector('gpx')) {
        throw new Error('That file is not GPX.');
    }

    const inside = (point: Element, tag: string) =>
        point.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
    const features: GeoJSON.Feature[] = [];

    for (const point of Array.from(doc.getElementsByTagName('wpt'))) {
        const lat = Number(point.getAttribute('lat'));
        const lng = Number(point.getAttribute('lon'));

        if (
            !point.hasAttribute('lat') ||
            !point.hasAttribute('lon') ||
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            Math.abs(lat) > 90 ||
            Math.abs(lng) > 180
        ) {
            continue;
        }

        features.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lng, lat] },
            properties: {
                name: inside(point, 'name'),
                note: inside(point, 'desc'),
                address: inside(point, 'cmt'),
                list: inside(point, 'type'),
            },
        });
    }

    return {
        collection: { type: 'FeatureCollection', features },
        lines:
            doc.getElementsByTagName('trk').length +
            doc.getElementsByTagName('rte').length,
    };
}

/** A day of a trip, for its GPS file: when, its stops, and the way it goes. */
export interface GpxDay {
    /** "Day 1", or what the day is called. */
    name: string;
    /** YYYY-MM-DD */
    date: string;
    stops: {
        name: string;
        lat: number;
        lng: number;
        note?: string;
        address?: string;
    }[];
    /** The routed way, as [lng, lat] pairs, each piece its own segment. */
    lines: [number, number][][];
}

/**
 * A trip as one GPS file: every stop as a waypoint (its day as its type, so a
 * GPS app can show one day at a time), the hotels and airports too, and each
 * day's routed way as a track a navigation app can follow.
 */
export function tripToGpx(
    title: string,
    days: GpxDay[],
    extra: { name: string; lat: number; lng: number; type: string }[] = [],
): string {
    const line = (tag: string, value?: string) =>
        value ? `    <${tag}>${escaped(value)}</${tag}>` : '';
    const point = (lat: number, lng: number, rows: string[]) =>
        [`  <wpt lat="${lat}" lon="${lng}">`, ...rows, '  </wpt>']
            .filter(Boolean)
            .join('\n');
    const seen = new Set<string>();
    const once = (lat: number, lng: number, name: string) => {
        const key = `${lat.toFixed(6)},${lng.toFixed(6)},${name}`;

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);

        return true;
    };

    const waypoints = [
        ...extra
            .filter((one) => once(one.lat, one.lng, one.name))
            .map((one) =>
                point(one.lat, one.lng, [
                    line('name', one.name),
                    line('type', one.type),
                ]),
            ),
        ...days.flatMap((day) =>
            day.stops.map((stop) =>
                point(stop.lat, stop.lng, [
                    line('name', stop.name),
                    line('desc', stop.note),
                    line('cmt', stop.address),
                    line('type', `${day.name} · ${day.date}`),
                ]),
            ),
        ),
    ];
    const tracks = days
        .filter((day) => day.lines.some((piece) => piece.length > 1))
        .map((day) =>
            [
                '  <trk>',
                line('name', `${day.name} · ${day.date}`),
                ...day.lines
                    .filter((piece) => piece.length > 1)
                    .map((piece) =>
                        [
                            '    <trkseg>',
                            ...piece.map(
                                ([lng, lat]) =>
                                    `      <trkpt lat="${lat}" lon="${lng}"/>`,
                            ),
                            '    </trkseg>',
                        ].join('\n'),
                    ),
                '  </trk>',
            ]
                .filter(Boolean)
                .join('\n'),
        );

    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="Zyrenn" xmlns="http://www.topografix.com/GPX/1/1">',
        `  <metadata><name>${escaped(title)}</name></metadata>`,
        ...waypoints,
        ...tracks,
        '</gpx>',
        '',
    ].join('\n');
}
