import { formatRelativeTime, xsrfToken } from '@/lib/utils';
import type { RouteDefinition } from '@/wayfinder';

// A thing as its page is given it (ThingController::shown): never its secret
export type Thing = {
    ref_id: string;
    name: string;
    online: boolean;
    last_seen_at: string | null;
    last_message: Record<string, unknown> | null;
    // What is wired to it (#168), its own settings, and what is wired wrong
    settings: ThingSettings;
    parts: ThingPart[];
    checks: ThingChecks;
};

export type ThingSettings = { board: 'esp32' | 'uno'; most_on_cap: number };

export type CalibrationPoint = { raw: number; value: number };

/** A part wired to a thing (App\Support\Things\ThingParts). */
export type ThingPart = {
    name: string;
    kind: string;
    pins: Record<string, string>;
    settings: Record<string, unknown>;
    // Read off a circuit: the part of the drawing it came from
    from?: string;
};

export type ThingChecks = { problems: string[]; cautions: string[] };

/**
 * A setting as its kind takes it: [kind, default, low, high] for a number,
 * a choice's words (the first its default), or "bool", "text", "calibration".
 */
export type SettingRule = string | (string | number)[];

/** Every kind a part can be, and each board's pins (ThingSetup::catalogue). */
export type ThingCatalogue = {
    kinds: Record<
        string,
        {
            label: string;
            pins: string[];
            out: boolean;
            settings: Record<string, SettingRule>;
        }
    >;
    boards: Record<
        string,
        Record<string, { in_only?: true; adc?: 1 | 2; strapping?: true }>
    >;
    on_for: number;
    on_cap: number;
    most_cap: number;
};

/** Parts read off a circuit, to look at before keeping. */
export type CircuitParts = {
    settings: ThingSettings;
    parts: ThingPart[];
    left: string[];
};

/** A thing's JSON call: its answer, or what went wrong in words. */
export async function thingCall<T>(
    route: RouteDefinition<'get' | 'put' | 'post' | 'delete'>,
    body?: unknown,
): Promise<T | string> {
    try {
        const answer = await fetch(route.url, {
            method: route.method.toUpperCase(),
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const json = await answer.json().catch(() => null);

        if (!answer.ok) {
            return (
                json?.message ??
                (answer.status === 403
                    ? 'Only its project’s owners and editors change it.'
                    : answer.status === 404
                      ? 'That isn’t there, or isn’t yours to see.'
                      : `That didn’t go through (${answer.status}).`)
            );
        }

        return json as T;
    } catch {
        return 'The app can’t be reached.';
    }
}

// Where boards reach the broker, and whether there is one
export type BrokerInfo = { on: boolean; host: string; port: number };

// What "Show" fetches: the secret and its program with it filled in
export type ThingSecret = { secret: string; sketch: string };

// Its program (#169): made from its parts ("made"), the expert's own code in
// its places, or a sketch of their own; shown without its secret
export type ThingSketch = {
    board: 'esp32' | 'uno';
    made: boolean;
    sketch: string;
    own: Record<string, string>;
    libraries: string[];
    places: string[];
    network: string;
    compiler: boolean;
};

export type CompileProblem = { line: number; message: string };

export type ThingCompiled = {
    board: 'esp32' | 'uno';
    ok: boolean;
    flash?: number | null;
    ram?: number | null;
    errors?: CompileProblem[];
    warnings?: CompileProblem[];
};

// A library in the Arduino library list
export type ArduinoLibrary = {
    name: string;
    version: string;
    sentence: string;
};

/** A thing's secret and sketch, or why not, in words. */
export async function fetchSecret(
    route: RouteDefinition<'get' | 'post'>,
): Promise<ThingSecret | string> {
    try {
        const answer = await fetch(route.url, {
            method: route.method.toUpperCase(),
            headers: {
                Accept: 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
        });

        if (!answer.ok) {
            return answer.status === 403
                ? 'Only its project’s owners and editors see its secret.'
                : `It couldn’t be shown (${answer.status}).`;
        }

        return (await answer.json()) as ThingSecret;
    } catch {
        return 'The app can’t be reached.';
    }
}

/** A message on one line, short enough for a list. */
export const oneLine = (message: unknown, most = 140) => {
    const text = JSON.stringify(message) ?? '';

    return text.length > most ? `${text.slice(0, most - 1)}…` : text;
};

/** Whether a thing is on, or when it was last seen. */
export const seenLabel = (thing: {
    online: boolean;
    last_seen_at: string | null;
}) =>
    thing.online
        ? 'On now'
        : thing.last_seen_at
          ? `Seen ${formatRelativeTime(thing.last_seen_at)}`
          : 'Not seen yet';
