// A thing's readings as its parts name them (#172): each path a part says
// -- sensors.soil, sensors.dht_temp, joints.a -- with the part's name, its
// unit and decimals, and a raw reading made real by the part's two-point
// calibration: on the straight line through its points, held at their ends.
// As ThingParts::readingsOf and ::calibrated do on the server.
import type { ThingPart } from './things';

export type CalibrationPoint = { raw: number; value: number };

export type Named = {
    part: string;
    label: string;
    unit: string;
    decimals: number;
    calibration: CalibrationPoint[];
};

// The kinds a board moves: their numbers are where they are, not readings
const MOVED = ['servo', 'motor', 'relay', 'led', 'output'];

/** A raw reading made real; as read, with no calibration of two points apart. */
export function calibrated(raw: number, points: CalibrationPoint[]): number {
    const [a, b] = points;

    if (points.length !== 2 || !a || !b || a.raw === b.raw) {
        return raw;
    }

    const at = Math.max(0, Math.min(1, (raw - a.raw) / (b.raw - a.raw)));

    return a.value + at * (b.value - a.value);
}

const pointsOf = (part: ThingPart): CalibrationPoint[] =>
    Array.isArray(part.settings.calibration)
        ? (part.settings.calibration as CalibrationPoint[])
        : [];

/** Each path its parts say, named. */
export function namesOf(parts: ThingPart[]): Map<string, Named> {
    const names = new Map<string, Named>();

    for (const part of parts) {
        const decimals = Number(part.settings.decimals ?? 0);

        if (part.kind === 'dht22') {
            for (const [field, unit] of [
                ['temp', '°C'],
                ['humidity', '%'],
            ]) {
                names.set(`sensors.${part.name}_${field}`, {
                    part: part.name,
                    label: `${part.name} ${field === 'temp' ? 'temperature' : 'humidity'}`,
                    unit,
                    decimals: Number(part.settings.decimals ?? 1),
                    calibration: [],
                });
            }
        } else if (MOVED.includes(part.kind)) {
            names.set(`joints.${part.name}`, {
                part: part.name,
                label: part.name,
                unit:
                    part.kind === 'servo' && part.settings.turn !== '360'
                        ? '°'
                        : '',
                decimals: 2,
                calibration: [],
            });
        } else {
            names.set(`sensors.${part.name}`, {
                part: part.name,
                label: part.name,
                unit:
                    typeof part.settings.unit === 'string'
                        ? part.settings.unit
                        : '',
                decimals,
                calibration: pointsOf(part),
            });
        }
    }

    // Said flat by a sketch of its own -- {"soil": 2450} -- each by its name alone too
    // A copy: names are added as it goes
    for (const [path, named] of Array.from(names)) {
        names.set(path.slice(path.indexOf('.') + 1), named);
    }

    return names;
}

/** A reading as it is shown: to its decimals, with its unit. */
export const inUnit = (value: number, named: Named | undefined): string => {
    const text = named
        ? String(Number(value.toFixed(named.decimals)))
        : Number.isInteger(value)
          ? String(value)
          : String(Number(value.toFixed(2)));

    return named?.unit
        ? `${text}${named.unit === '%' || named.unit === '°' || named.unit === '°C' ? '' : ' '}${named.unit}`
        : text;
};
