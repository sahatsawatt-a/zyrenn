// A city's metro, as the server keeps it from OpenStreetMap (App\Support\Maps
// \Metro): which networks run where the map looks, each network whole to
// draw, and the way between places by metro. A network not kept yet is being
// fetched on the server, so the answer is "fetching" and is asked again.
import { send } from '@/lib/maps';
import * as metro from '@/routes/map-services/metro';
import type { MetroSaid } from './ways';

// ---- shapes ----

export interface MetroStation {
    id: string;
    /** In English where the map has it: "Fengzhuang". */
    name: string;
    /** Its own name when that is different: "丰庄". */
    local: string | null;
    lat: number;
    lng: number;
    /** The ids of the lines calling there. */
    lines: string[];
    /** Where each line stops there, on its own track: [line id, lng, lat]. */
    platforms?: [string, number, number][];
}

export interface MetroLine {
    id: string;
    label: string;
    colour: string;
    /** Each way its trains run: where they say they go, and their stops. */
    routes: { towards: string; stops: string[]; minutes?: number }[];
    /** Its track as [lng, lat] lines; none when the map has no track for it. */
    shape: [number, number][][];
}

export interface MetroExit {
    station: string;
    /** Its number or letter, when the map has it: "2", "A". */
    ref: string | null;
    lat: number;
    lng: number;
}

export interface MetroNetwork {
    key: string;
    name: string;
    fetched_at: string;
    /** [west, south, east, north] */
    bbox: [number, number, number, number];
    lines: MetroLine[];
    stations: MetroStation[];
    exits: MetroExit[];
}

export type MetroState = 'ready' | 'fetching' | 'failed' | 'none';

export interface MetroNear {
    state: MetroState;
    /** `version` changes each time the network is kept again. */
    networks: { id: string; name: string; version?: string }[];
    message?: string;
}

export interface StationRef {
    id: string;
    name: string;
    local: string | null;
}

export type MetroStep =
    | {
          kind: 'walk';
          minutes: number;
          metres: number;
          station: StationRef;
          exit: string | null;
          /** To the station from the start, or from it to the end. */
          to_station: boolean;
          line: [number, number][];
          /** From where to where in the line it is on the streets; the rest is inside the station. */
          street?: [number, number];
      }
    | {
          kind: 'ride';
          line: { id: string; label: string; colour: string };
          towards: string;
          from: StationRef;
          to: StationRef;
          stops: number;
          minutes: number;
          path: [number, number][];
      }
    | {
          kind: 'change';
          minutes: number;
          station: StationRef;
          /** From one line's platform to the other's. */
          line?: [number, number][];
      }
    | {
          kind: 'transfer';
          minutes: number;
          metres: number;
          from: StationRef;
          station: StationRef;
          line: [number, number][];
          street?: [number, number];
      };

export interface MetroLeg {
    minutes: number;
    /** The same way on foot, to compare. */
    walk_minutes: number;
    changes: number;
    steps: MetroStep[];
    /** The route in a line, as a trip's leg keeps it. */
    note: string;
    /** The same, no longer than a trip's ride keeps. */
    ride_note: string;
}

export interface MetroRoute {
    state: 'ready';
    minutes: number;
    walk_minutes: number;
    legs: MetroLeg[];
    /** Between two places, when asked for: each way worth taking, the quickest first. */
    choices?: MetroLeg[];
}

export type MetroAnswer =
    | MetroRoute
    | { state: 'fetching' | 'failed' | 'none'; message?: string | null };

// ---- asking the server ----

/** How often a page asks again while a network is fetched, and for how long. */
const AGAIN_MS = 4000;
const MOST_TRIES = 45;

const pause = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
        });
    });

/**
 * Asks until the answer is no longer "fetching" -- or gives up after a few
 * minutes, answering "failed" -- telling `waiting` each time it waits.
 */
async function untilFetched<
    T extends { state: string; message?: string | null },
>(
    ask: () => Promise<T>,
    signal?: AbortSignal,
    waiting?: () => void,
): Promise<T> {
    for (let tries = 0; ; tries++) {
        const answer = await ask();

        if (answer.state !== 'fetching') {
            return answer;
        }

        if (tries >= MOST_TRIES) {
            return {
                ...answer,
                state: 'failed',
                message:
                    'Getting the metro map is taking too long. Try again later.',
            };
        }

        waiting?.();
        await pause(AGAIN_MS, signal);
    }
}

/** The networks around a point, once fetched. */
export const metroNear = (
    lat: number,
    lng: number,
    signal?: AbortSignal,
    waiting?: () => void,
) =>
    untilFetched(
        () =>
            send<MetroNear>(
                metro.near.url({ query: { lat, lng } }),
                'GET',
                undefined,
                signal,
            ),
        signal,
        waiting,
    );

// A network is asked for once a visit, however many maps want it -- by its
// version, so the browser's own copy is never one from before it changed
const networks = new Map<string, Promise<MetroNetwork>>();

export const metroNetwork = (id: string, version = '') => {
    const key = `${id}@${version}`;

    if (!networks.has(key)) {
        const asked = send<MetroNetwork>(
            metro.network.url(id, version ? { query: { v: version } } : {}),
            'GET',
        );
        // One that failed is asked again next time
        asked.catch(() => networks.delete(key));
        networks.set(key, asked);
    }

    return networks.get(key)!;
};

/** The way through some places by metro, waiting while its network is fetched. */
export const metroRoute = (
    stops: { lat: number; lng: number }[],
    signal?: AbortSignal,
    waiting?: () => void,
    // The lines to keep to, by number, where they go that way
    lines: string[] = [],
    choices = false,
) =>
    untilFetched(
        () =>
            send<MetroAnswer>(
                metro.route.url(),
                'POST',
                {
                    stops: stops.map(({ lat, lng }) => ({ lat, lng })),
                    ...(lines.length ? { lines } : {}),
                    ...(choices ? { choices } : {}),
                },
                signal,
            ),
        signal,
        waiting,
    );

/** The same between two places, with the others worth taking. */
export const metroChoices = (
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
    signal?: AbortSignal,
    waiting?: () => void,
) => metroRoute([from, to], signal, waiting, [], true);

/** A route in brief, to tell it from another: its lines, where one gets out, and the walking. */
export function metroSaid(leg: MetroLeg): MetroSaid {
    const rides = leg.steps.filter((step) => step.kind === 'ride');
    const last = leg.steps.at(-1);

    return {
        rides: rides.map(({ line }) => ({
            badge: lineBadge(line),
            colour: line.colour,
        })),
        out: rides.at(-1)?.to.name ?? '',
        exit: last?.kind === 'walk' ? last.exit : null,
        walk: leg.steps.reduce(
            (sum, step) =>
                step.kind === 'walk' || step.kind === 'transfer'
                    ? sum + step.minutes
                    : sum,
            0,
        ),
    };
}

/**
 * The lines a trip's note says it takes: "Line 13 from Fengzhuang, change to
 * Line 12" is 13 and 12. Only of the way it begins with, not of another it
 * goes on to offer ("…; or Line 2"). Our own notes (ride_note) have a
 * semicolon between the parts of one way.
 */
export const linesIn = (note: string): string[] => [
    ...new Set(
        [
            ...note
                .split(
                    /;(?!\s*(?:change|then|walk to|get off at|exit|[^;]* towards ))|\bor\b|\binstead\b/i,
                )[0]
                .matchAll(/\blines?\s+([a-z]?\d+[a-z]?)\b/gi),
        ].map(([, line]) => line.toUpperCase()),
    ),
];

/** Which quarter-degree patch of the map a point is in, as the server cuts it. */
export const metroCell = (lat: number, lng: number) =>
    `${Math.floor(lat / 0.25)}:${Math.floor(lng / 0.25)}`;

// ---- what is drawn ----

type Features = GeoJSON.FeatureCollection;

/** A line's short name for its badge on the map: "13", or its label. */
export const lineBadge = (line: { id: string; label: string }) =>
    /^\d+[A-Za-z]?$/.test(line.id) ? line.id : line.label;

/** Every line's track, in its colour; stop to stop where there is no track. */
export function linesData(list: MetroNetwork[]): Features {
    const features: GeoJSON.Feature[] = [];

    for (const network of list) {
        const at = new Map(network.stations.map((one) => [one.id, one]));

        for (const line of network.lines) {
            const longest = [...line.routes].sort(
                (a, b) => b.stops.length - a.stops.length,
            )[0];
            const coordinates = line.shape.length
                ? line.shape
                : [
                      (longest?.stops ?? [])
                          .map((id) => at.get(id))
                          .filter((one) => one !== undefined)
                          .map((one) => [one.lng, one.lat]),
                  ];

            features.push({
                type: 'Feature',
                geometry: { type: 'MultiLineString', coordinates },
                properties: {
                    network: network.key,
                    line: line.id,
                    label: line.label,
                    badge: lineBadge(line),
                    colour: line.colour,
                },
            });
        }
    }

    return { type: 'FeatureCollection', features };
}

/**
 * Where each line stops at each station -- its platform, on its own track --
 * as a dot in the line's colour. A network kept before platforms were has
 * the station's point for every line.
 */
export function platformsData(list: MetroNetwork[]): Features {
    return {
        type: 'FeatureCollection',
        features: list.flatMap((network) => {
            const lines = new Map(network.lines.map((line) => [line.id, line]));

            return network.stations.flatMap((station) => {
                const platforms = station.platforms?.length
                    ? station.platforms
                    : station.lines.map(
                          (line) =>
                              [line, station.lng, station.lat] as [
                                  string,
                                  number,
                                  number,
                              ],
                      );

                return platforms.map(([line, lng, lat]) => ({
                    type: 'Feature' as const,
                    geometry: {
                        type: 'Point' as const,
                        coordinates: [lng, lat],
                    },
                    properties: {
                        id: station.id,
                        name: station.name,
                        local: station.local ?? '',
                        // Where the station itself is, to go to
                        lat: station.lat,
                        lng: station.lng,
                        colour: lines.get(line)?.colour ?? '#64748b',
                        interchange: station.lines.length > 1,
                        lines: station.lines
                            .map((id) => lines.get(id)?.label ?? id)
                            .join(', '),
                    },
                }));
            });
        }),
    };
}

/** Each station's names, once, at the station's own point. */
export function namesData(list: MetroNetwork[]): Features {
    return {
        type: 'FeatureCollection',
        features: list.flatMap((network) =>
            network.stations.map((station) => ({
                type: 'Feature' as const,
                geometry: {
                    type: 'Point' as const,
                    coordinates: [station.lng, station.lat],
                },
                properties: {
                    name: station.name,
                    local: station.local ?? '',
                    interchange: station.lines.length > 1,
                },
            })),
        ),
    };
}

/** At an interchange, its lines' platforms joined through the station: the walk between. */
export function linksData(list: MetroNetwork[]): Features {
    return {
        type: 'FeatureCollection',
        features: list.flatMap((network) =>
            network.stations
                .filter((station) => (station.platforms?.length ?? 0) > 1)
                .map((station) => ({
                    type: 'Feature' as const,
                    geometry: {
                        type: 'MultiLineString' as const,
                        coordinates: station.platforms!.map(([, lng, lat]) => [
                            [station.lng, station.lat],
                            [lng, lat],
                        ]),
                    },
                    properties: {},
                })),
        ),
    };
}

/** The exits, with their numbers. */
export function exitsData(list: MetroNetwork[]): Features {
    return {
        type: 'FeatureCollection',
        features: list.flatMap((network) =>
            network.exits.map((exit) => ({
                type: 'Feature' as const,
                geometry: {
                    type: 'Point' as const,
                    coordinates: [exit.lng, exit.lat],
                },
                properties: { ref: exit.ref ?? '' },
            })),
        ),
    };
}

/** A route's steps in one list, the way its legs run: what a step's number counts. */
export const stepsOf = (route: MetroRoute) =>
    route.legs.flatMap((leg) => leg.steps);

/**
 * A route as the map draws it: each ride in its line's colour along the
 * track, with its badge; walks, changes and walks between stations dashed.
 * With a step in focus the rest are drawn faint.
 */
export function routeFeatures(
    route: MetroRoute,
    focus: number | null = null,
): GeoJSON.Feature[] {
    return stepsOf(route).flatMap((step, index): GeoJSON.Feature[] => {
        // A walk is on the streets but for its part in the station, from the
        // platform to the exit: no street goes there, and it is drawn apart
        const parts: { line: [number, number][]; inside: boolean }[] =
            step.kind === 'ride'
                ? [{ line: step.path, inside: false }]
                : step.kind === 'change'
                  ? [{ line: step.line ?? [], inside: true }]
                  : step.street
                    ? [
                          {
                              line: step.line.slice(0, step.street[0] + 1),
                              inside: true,
                          },
                          {
                              line: step.line.slice(
                                  step.street[0],
                                  step.street[1] + 1,
                              ),
                              inside: false,
                          },
                          {
                              line: step.line.slice(step.street[1]),
                              inside: true,
                          },
                      ]
                    : [{ line: step.line, inside: false }];

        return parts
            .filter(({ line }) => line.length > 1)
            .map(({ line, inside }) => ({
                type: 'Feature',
                geometry: { type: 'LineString', coordinates: line },
                properties: {
                    step: index,
                    dim: focus !== null && focus !== index,
                    ...(step.kind === 'ride'
                        ? {
                              color: step.line.colour,
                              badge: lineBadge(step.line),
                              walk: false,
                          }
                        : { color: '#475569', walk: true, inside }),
                },
            }));
    });
}

/**
 * The places along a route to know: where to get on (and on what line),
 * where to change, where to get off and by which exit, and the entrances
 * walked to and from.
 */
export function routeMarkers(
    route: MetroRoute,
    focus: number | null = null,
): GeoJSON.Feature[] {
    const steps = stepsOf(route);
    const marks: GeoJSON.Feature[] = [];
    const mark = (
        at: [number, number] | undefined,
        text: string,
        kind: 'stop' | 'gate',
        color: string,
        step: number,
    ) => {
        if (at) {
            marks.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: at },
                properties: {
                    text,
                    kind,
                    color,
                    step,
                    dim: focus !== null && focus !== step,
                },
            });
        }
    };

    steps.forEach((step, index) => {
        const before = steps[index - 1];
        const after = steps[index + 1];

        if (step.kind === 'ride') {
            const changing =
                before?.kind === 'change' || before?.kind === 'transfer';
            mark(
                step.path[0],
                changing
                    ? `Change to ${step.line.label}\n${step.from.name}`
                    : `${step.line.label}\n${step.from.name}`,
                'stop',
                step.line.colour,
                index,
            );

            if (after?.kind === 'walk') {
                mark(
                    step.path[step.path.length - 1],
                    `Get off\n${step.to.name}`,
                    'stop',
                    step.line.colour,
                    index,
                );
            }
        }

        // An entrance or exit, its number on it
        if (step.kind === 'walk' && step.exit) {
            mark(
                step.to_station
                    ? step.line[step.line.length - 2]
                    : step.line[1],
                step.exit,
                'gate',
                '#15803d',
                index,
            );
        }
    });

    return marks;
}

/** The points of a route, or of one of its steps, to bring into view. */
export const routePoints = (route: MetroRoute, step: number | null = null) =>
    routeFeatures(route)
        .filter((feature) => step === null || feature.properties?.step === step)
        .flatMap((feature) =>
            (feature.geometry as GeoJSON.LineString).coordinates.map(
                ([lng, lat]) => ({ lat, lng }),
            ),
        );

/** A station's two names together: "Fengzhuang 丰庄". */
export const bothNames = (station: StationRef) =>
    station.local ? `${station.name} ${station.local}` : station.name;
