import { describe, expect, it } from 'vitest';
import { buckets, dayOf, fillIn, pictureOf, ticks } from './views';
import type { ColumnMeta } from '@/types';

const column = (name: string, type: string): ColumnMeta =>
    ({ name, label: name, type, isPrimary: false }) as ColumnMeta;

const plot = column('plot', 'varchar');
const photo = column('photo', 'url');
const status = column('status', 'select');
const planted = column('planted', 'date');
const height = column('height', 'numeric');
const water = column('water', 'numeric');

describe('fillIn', () => {
    it('draws a view by the first column that suits each part', () => {
        expect(
            fillIn([photo, plot, status, planted, height, water], {}),
        ).toEqual({
            title: 'plot',
            picture: 'photo',
            group: 'status',
            date: 'planted',
            x: 'plot',
            y: ['height'],
            sum: undefined,
        });
    });

    it('keeps what was chosen', () => {
        expect(
            fillIn([plot, status, height, water], {
                x: 'status',
                y: ['water'],
                sum: 'avg',
            }),
        ).toMatchObject({ x: 'status', y: ['water'], sum: 'avg' });
    });

    it('counts rows when there is nothing to add up', () => {
        expect(fillIn([plot, status], {})).toMatchObject({
            y: [],
            sum: 'count',
        });
    });
});

describe('buckets', () => {
    const rows = [
        {
            id: 1,
            plot: 'Mint',
            status: 'Growing',
            planted: '2026-10-24',
            height: 24,
        },
        {
            id: 2,
            plot: 'Basil',
            status: 'Harvested',
            planted: '2026-10-05',
            height: 41,
        },
        {
            id: 3,
            plot: 'Chili',
            status: 'Growing',
            planted: '2026-10-08',
            height: '55',
        },
    ];

    it('adds up, averages or counts the rows that share an x, words in their order', () => {
        expect(
            buckets(rows, status, [height]).map((each) => [
                each.label,
                each.values,
            ]),
        ).toEqual([
            ['Growing', [79]],
            ['Harvested', [41]],
        ]);
        expect(buckets(rows, status, [height], 'avg')[0].values).toEqual([
            39.5,
        ]);
        expect(buckets(rows, status, [height], 'count')[0].values).toEqual([2]);
    });

    it('puts dates in their order', () => {
        expect(
            buckets(rows, planted, [height]).map((each) => each.label),
        ).toEqual(['2026-10-05', '2026-10-08', '2026-10-24']);
    });
});

describe('reading cells', () => {
    it('knows a picture link from any other', () => {
        expect(pictureOf('/drive/files/abc123')).toBe('/drive/files/abc123');
        expect(pictureOf('https://example.com/a.webp?x=1')).toBe(
            'https://example.com/a.webp?x=1',
        );
        expect(pictureOf('https://example.com/page')).toBeNull();
    });

    it('reads a date cell as its day', () => {
        expect(dayOf('2026-10-19 08:00:00')).toBe('2026-10-19');
        expect(dayOf('')).toBeNull();
    });

    it('steps an axis cleanly from zero past the most', () => {
        expect(ticks(12, 88)).toEqual([0, 20, 40, 60, 80, 100]);
    });
});
