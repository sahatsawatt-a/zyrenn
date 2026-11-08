import { describe, expect, it } from 'vitest';
import { fromCron, plainPlan, toCron } from './cronPlan';

describe('a schedule picked', () => {
    it('is written as the cron line it runs by', () => {
        const plan = plainPlan();

        expect(toCron({ ...plan, often: 'minutes', every: 15 })).toBe(
            '*/15 * * * *',
        );
        expect(
            toCron({
                ...plan,
                often: 'minutes',
                every: 15,
                days: [1, 2, 3, 4, 5],
            }),
        ).toBe('*/15 * * * 1-5');
        expect(toCron({ ...plan, often: 'hourly', minute: 30 })).toBe(
            '30 * * * *',
        );
        expect(toCron({ ...plan, often: 'daily', hour: 9, minute: 0 })).toBe(
            '0 9 * * *',
        );
        expect(
            toCron({
                ...plan,
                often: 'weekly',
                hour: 8,
                minute: 15,
                days: [5, 1],
            }),
        ).toBe('15 8 * * 1,5');
        expect(
            toCron({ ...plan, often: 'monthly', hour: 7, minute: 5, date: 15 }),
        ).toBe('5 7 15 * *');
        // Weekly with no day picked yet: Mondays
        expect(toCron({ ...plan, often: 'weekly', days: [] })).toBe(
            '0 9 * * 1',
        );
    });

    it('is read back from the lines it writes, the same', () => {
        for (const line of [
            '*/15 * * * *',
            '*/5 * * * 1-5',
            '* * * * *',
            '30 * * * *',
            '0 9 * * *',
            '0 9 * * 1-5',
            '15 8 * * 1,5',
            '0 10 * * 0,6',
            '5 7 15 * *',
        ]) {
            const plan = fromCron(line);

            expect(plan, line).not.toBeNull();
            expect(toCron(plan!), line).toBe(line);
        }
    });

    it('leaves a line the choices can’t say as a line', () => {
        for (const line of [
            '15 8,17 * * 1,5',
            '0 9-17 * * 1-5',
            '0 */2 * * *',
            '*/7 * * * *',
            '0 0 25 12 *',
            '0 9 31 * *',
            'every day',
            '',
        ]) {
            expect(fromCron(line), line).toBeNull();
        }
    });

    it('runs once on a date, a year and all, written apart from cron', () => {
        const plan = {
            ...plainPlan(),
            often: 'once' as const,
            on: '2027-03-03',
            hour: 9,
            minute: 5,
        };

        expect(toCron(plan)).toBe('@once 2027-03-03T09:05');
        expect(fromCron('@once 2027-03-03T09:05')).toMatchObject({
            often: 'once',
            on: '2027-03-03',
            hour: 9,
            minute: 5,
        });
        // Tomorrow, until a date is picked
        expect(plainPlan().on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('reads Sunday written as 7 as Sunday', () => {
        expect(fromCron('0 9 * * 7')?.days).toEqual([0]);
    });
});
