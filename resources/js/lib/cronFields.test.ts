import { describe, expect, it } from 'vitest';
import {
    fieldsFromCron,
    fieldsToCron,
    readField,
    writeField,
} from './cronFields';

describe('a schedule picked part by part', () => {
    it('reads each kind of part', () => {
        expect(readField('*', 0, 59)).toEqual({ kind: 'any' });
        expect(readField('*/10', 0, 59)).toEqual({ kind: 'every', n: 10 });
        expect(readField('9-17', 0, 23)).toEqual({
            kind: 'range',
            from: 9,
            to: 17,
        });
        expect(readField('8,17', 0, 23)).toEqual({
            kind: 'list',
            values: [8, 17],
        });
        expect(readField('1-3,10', 1, 31)).toEqual({
            kind: 'list',
            values: [1, 2, 3, 10],
        });
        // Sunday written as 7
        expect(readField('7', 0, 6, true)).toEqual({
            kind: 'list',
            values: [0],
        });
        // Out of its bounds, or not a part
        expect(readField('60', 0, 59)).toBeNull();
        expect(readField('0-30/5', 0, 59)).toBeNull();
        expect(readField('MON', 0, 6, true)).toBeNull();
    });

    it('writes a list’s runs as ranges', () => {
        expect(writeField({ kind: 'list', values: [5, 1, 2, 3, 4] })).toBe(
            '1-5',
        );
        expect(writeField({ kind: 'list', values: [1, 5] })).toBe('1,5');
        expect(writeField({ kind: 'list', values: [0, 1, 2, 10, 11] })).toBe(
            '0-2,10,11',
        );
    });

    it('says what the simple choices can’t, the same way back', () => {
        for (const line of [
            '15 8,17 * * 1,5',
            '0 9-17 * * 1-5',
            '0 */2 * * *',
            '0 0 25 12 *',
            '30 6 1,15 * *',
            '0 12 * 6-8 *',
            '*/7 * * * *',
            '0 9 31 * *',
        ]) {
            const fields = fieldsFromCron(line);

            expect(fields, line).not.toBeNull();
            expect(fieldsToCron(fields!), line).toBe(line);
        }
    });

    it('leaves a line it can’t read part by part', () => {
        for (const line of [
            '0-30/5 * * * *',
            '@daily',
            '0 9 * * MON',
            'every day',
            '',
        ]) {
            expect(fieldsFromCron(line), line).toBeNull();
        }
    });
});
