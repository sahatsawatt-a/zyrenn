import type { Row, TripContent, TripStop } from './trip';
import { addDays } from './trip';

// A trip as a calendar file (iCalendar, RFC 5545) that any calendar app
// opens: each stop at the times its day works out, the flight in and out,
// and each hotel from check-in to check-out. Times are "floating" -- local
// wherever you are, as the plan itself is written in the place's own time.

export interface CalendarDay {
    /** YYYY-MM-DD */
    date: string;
    rows: Row[];
}

/** "2026-11-16" and "09:30" (or "00:40 +1") as 20261116T093000. */
export const stamp = (date: string, time: string) => {
    const [clock, later] = time.split(' +');
    const day = later ? addDays(date, Number(later)) : date;

    return `${day.replaceAll('-', '')}T${clock.replace(':', '')}00`;
};

/** "2026-11-16T12:00" as 20261116T120000. */
const fromIso = (when: string) => stamp(when.slice(0, 10), when.slice(11, 16));

/** Text as a property value: backslashes, commas, semicolons and line breaks escaped. */
export const escaped = (text: string) =>
    text
        .replaceAll('\\', '\\\\')
        .replaceAll(';', '\\;')
        .replaceAll(',', '\\,')
        .replace(/\r?\n/g, '\\n');

/** A content line folded at 75 bytes, each further piece starting with a space. */
export const folded = (line: string) => {
    const bytes = new TextEncoder();
    const pieces: string[] = [];
    let piece = '';

    for (const character of line) {
        const limit = pieces.length ? 74 : 75;

        if (bytes.encode(piece + character).length > limit) {
            pieces.push(piece);
            piece = '';
        }

        piece += character;
    }

    pieces.push(piece);

    return pieces.join('\r\n ');
};

interface Event {
    uid: string;
    starts: string;
    ends: string;
    summary: string;
    place?: TripStop;
    description?: string;
}

const eventLines = (event: Event, now: string, key: string) => {
    const lines = [
        'BEGIN:VEVENT',
        // The trip's own id in it: two trips landing at one airport, or a
        // copied trip's stops, would otherwise be one event in a calendar
        `UID:${event.uid}${key ? `-${key}` : ''}@zyrenn`,
        `DTSTAMP:${now}`,
        `DTSTART:${event.starts}`,
        `DTEND:${event.ends}`,
        `SUMMARY:${escaped(event.summary)}`,
    ];

    if (event.place) {
        const where = [event.place.name, event.place.address]
            .filter(Boolean)
            .join(', ');

        lines.push(`LOCATION:${escaped(where)}`);

        if (Number.isFinite(event.place.lat)) {
            lines.push(
                `GEO:${event.place.lat.toFixed(6)};${event.place.lng.toFixed(6)}`,
            );
        }
    }

    if (event.description) {
        lines.push(`DESCRIPTION:${escaped(event.description)}`);
    }

    lines.push('END:VEVENT');

    return lines;
};

/** Minutes after a YYYY-MM-DDTHH:MM time, as a stamp. */
const after = (when: string, minutes: number) => {
    const [hours, mins] = when.slice(11, 16).split(':').map(Number);
    const total = hours * 60 + mins + minutes;
    const days = Math.floor(total / 1440);
    const clock = `${String(Math.floor((total % 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

    return stamp(when.slice(0, 10), days ? `${clock} +${days}` : clock);
};

/** Minutes before a YYYY-MM-DDTHH:MM time, as a stamp. */
const before = (when: string, minutes: number) => {
    const moment = new Date(`${when}:00Z`);

    moment.setUTCMinutes(moment.getUTCMinutes() - minutes);

    return fromIso(moment.toISOString());
};

/**
 * The whole trip as one .ics file. `days` are its days in order with their
 * laid-out rows; `now` is when the file was made, as a UTC stamp.
 */
export const tripCalendar = (
    title: string,
    trip: TripContent,
    days: CalendarDay[],
    now = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    key = '',
) => {
    const events: Event[] = [];
    const { arrival, departure } = trip;

    if (arrival.airport && arrival.at) {
        events.push({
            uid: `land-${arrival.airport.id}`,
            starts: fromIso(arrival.at),
            ends: after(arrival.at, arrival.clearMinutes || 30),
            summary: `Land at ${arrival.airport.name}`,
            place: arrival.airport,
            description: `${arrival.clearMinutes} min for immigration and bags`,
        });
    }

    for (const stay of trip.stays) {
        if (stay.checkIn && stay.checkOut) {
            events.push({
                uid: `stay-${stay.id}`,
                starts: fromIso(stay.checkIn),
                ends: fromIso(stay.checkOut),
                summary: `Stay at ${stay.place.name}`,
                place: stay.place,
                description: stay.cost
                    ? `${trip.currency}${stay.cost} for the stay`
                    : undefined,
            });
        }
    }

    for (const day of days) {
        for (const row of day.rows) {
            // Sights and their time there; a rest is nothing to go to
            if (row.kind !== 'stop' || row.stop.rest) {
                continue;
            }

            events.push({
                uid: `stop-${row.stop.id}`,
                starts: stamp(day.date, row.arrive),
                ends: stamp(day.date, row.leave),
                summary: row.stop.name,
                place: row.stop,
                description:
                    [
                        row.stop.note,
                        row.stop.cost ? `${trip.currency}${row.stop.cost}` : '',
                        row.open ? `Open ${row.open}` : '',
                    ]
                        .filter(Boolean)
                        .join('\n') || undefined,
            });
        }
    }

    if (departure.airport && departure.at) {
        events.push({
            uid: `fly-${departure.airport.id}`,
            starts: before(departure.at, departure.earlyMinutes || 0),
            ends: fromIso(departure.at),
            summary: `Flight from ${departure.airport.name}`,
            place: departure.airport,
            description: `The flight leaves at ${departure.at.slice(11, 16)}; be there ${departure.earlyMinutes} min before`,
        });
    }

    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Zyrenn//Trips//EN',
        'CALSCALE:GREGORIAN',
        `X-WR-CALNAME:${escaped(title)}`,
        ...events.flatMap((event) => eventLines(event, now, key)),
        'END:VCALENDAR',
    ];

    return lines.map(folded).join('\r\n') + '\r\n';
};
