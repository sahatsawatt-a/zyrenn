// A schedule picked rather than written: how often, on which days, at what
// time -- made into the cron line the schedule runs by, and read back from
// one. A line the choices can't say (two times a day, a range of hours...)
// reads as null, and is left as a line.

export type Often =
    | 'minutes'
    | 'hourly'
    | 'daily'
    | 'weekly'
    | 'monthly'
    // Once, on a date (a year and all): "@once 2027-03-03T09:00", not cron
    | 'once';

export type CronPlan = {
    often: Often;
    // Every so many minutes (minutes)
    every: number;
    // Past the hour (hourly), or the time's minute (daily, weekly, monthly)
    minute: number;
    hour: number;
    // Days of the week, 0 Sunday to 6 Saturday; empty is every day
    days: number[];
    // Day of the month (monthly), 1 to 28
    date: number;
    // The date it runs once on (once): "2027-03-03"
    on: string;
};

export const EVERY = [1, 2, 5, 10, 15, 20, 30];
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const two = (n: number) => String(n).padStart(2, '0');

/** Tomorrow's date, as a date field writes it: "2027-03-03". */
const tomorrow = () => {
    const day = new Date(Date.now() + 86400000);

    return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
};

export const plainPlan = (): CronPlan => ({
    often: 'daily',
    every: 15,
    minute: 0,
    hour: 9,
    days: [],
    date: 1,
    on: tomorrow(),
});

/** Days as cron writes them: "1-5" for weekdays, else a list. */
const daysField = (days: number[]): string => {
    const sorted = [...new Set(days)].sort((a, b) => a - b);

    if (!sorted.length || sorted.length === 7) {
        return '*';
    }

    if (sorted.join(',') === '1,2,3,4,5') {
        return '1-5';
    }

    return sorted.join(',');
};

/** The cron line a plan runs by. */
export function toCron(plan: CronPlan): string {
    const days = daysField(plan.days);

    switch (plan.often) {
        case 'minutes':
            return plan.every === 1
                ? `* * * * ${days}`
                : `*/${plan.every} * * * ${days}`;
        case 'hourly':
            return `${plan.minute} * * * ${days}`;
        case 'daily':
            return `${plan.minute} ${plan.hour} * * *`;
        case 'weekly':
            return `${plan.minute} ${plan.hour} * * ${days === '*' ? '1' : days}`;
        case 'monthly':
            return `${plan.minute} ${plan.hour} ${plan.date} * *`;
        case 'once':
            return `@once ${plan.on}T${two(plan.hour)}:${two(plan.minute)}`;
    }
}

const number = (field: string, low: number, high: number): number | null =>
    /^\d+$/.test(field) && +field >= low && +field <= high ? +field : null;

/** Days from a cron field: "*", "1-5", "1,5", "0,6" (7 is Sunday too). */
const daysFrom = (field: string): number[] | null => {
    if (field === '*') {
        return [];
    }

    const days = new Set<number>();

    for (const part of field.split(',')) {
        const range = /^(\d)-(\d)$/.exec(part);

        if (range) {
            for (let day = +range[1]; day <= +range[2]; day++) {
                days.add(day % 7);
            }
        } else if (/^\d$/.test(part) && +part <= 7) {
            days.add(+part % 7);
        } else {
            return null;
        }
    }

    return [...days].sort((a, b) => a - b);
};

/** The plan a cron line is, when the choices can say it; else null. */
export function fromCron(line: string): CronPlan | null {
    const once = /^@once (\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(
        line.trim(),
    );

    if (once) {
        return {
            ...plainPlan(),
            often: 'once',
            on: once[1],
            hour: Number(once[2]),
            minute: Number(once[3]),
        };
    }

    const fields = line.trim().split(/\s+/);

    if (fields.length !== 5) {
        return null;
    }

    const [minute, hour, date, month, weekday] = fields;
    const days = daysFrom(weekday);

    if (month !== '*' || days === null) {
        return null;
    }

    const plan = plainPlan();
    const every = /^\*(?:\/(\d+))?$/.exec(minute);

    // Every so many minutes
    if (every && hour === '*' && date === '*') {
        const n = every[1] ? +every[1] : 1;

        return EVERY.includes(n)
            ? { ...plan, often: 'minutes', every: n, days }
            : null;
    }

    const m = number(minute, 0, 59);

    if (m === null) {
        return null;
    }

    if (hour === '*' && date === '*') {
        return { ...plan, often: 'hourly', minute: m, days };
    }

    const h = number(hour, 0, 23);

    if (h === null) {
        return null;
    }

    if (date === '*') {
        return days.length
            ? { ...plan, often: 'weekly', minute: m, hour: h, days }
            : { ...plan, often: 'daily', minute: m, hour: h };
    }

    const d = number(date, 1, 28);

    return d !== null && !days.length
        ? { ...plan, often: 'monthly', minute: m, hour: h, date: d }
        : null;
}
