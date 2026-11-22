import { describe, expect, it } from 'vitest';
import { appsInOrder, sidebarSections } from './appFamilies';
import type { AppGroup, AppKey } from '@/types/apps';

const everything = () => true;
const group = (title: string, ...apps: AppKey[]): AppGroup => ({ title, apps });
const titles = (
    groups: AppGroup[],
    isThere: (key: AppKey) => boolean = everything,
) =>
    sidebarSections(groups, isThere).map(({ group: one, entries }) => [
        one.title,
        entries.map((entry) =>
            entry.kind === 'app'
                ? entry.key
                : `${entry.family.key}: ${entry.apps.join(' ')}`,
        ),
    ]);

describe('sidebarSections', () => {
    it('puts apps on one engine under one entry, where the first of them is', () => {
        expect(
            titles([
                group('Work', 'notes', 'circuits', 'boards', 'tables', 'cad'),
            ]),
        ).toEqual([
            [
                'Work',
                [
                    'notes',
                    'boards: boards presentations floorplans circuits cad',
                    'tables',
                ],
            ],
        ]);
    });

    it('lists them in the family’s order, whatever order they came in', () => {
        expect(titles([group('Work', 'circuits', 'boards')])).toEqual([
            ['Work', ['boards: boards presentations floorplans circuits']],
        ]);
    });

    it('puts Houses beside Designs in 3D', () => {
        expect(titles([group('Work', 'designs')])).toEqual([
            ['Work', ['3d: designs houses']],
        ]);
    });

    it('leaves Parts for the Help menu, and a group with nothing else goes', () => {
        expect(titles([group('Work', 'notes', 'parts')])).toEqual([
            ['Work', ['notes']],
        ]);
        expect(titles([group('Reference', 'parts')])).toEqual([]);
    });

    it('gathers them from other groups, and a group left empty goes', () => {
        expect(
            titles([
                group('Work', 'notes', 'boards', 'circuits'),
                group('Build', 'prototypes'),
                group('Check', 'browser_checks'),
            ]),
        ).toEqual([
            [
                'Work',
                [
                    'notes',
                    'boards: boards presentations floorplans circuits prototypes',
                ],
            ],
            ['Check', ['browser_checks']],
        ]);
    });

    it('leaves one alone as a plain entry', () => {
        expect(titles([group('Work', 'notes', 'circuits')])).toEqual([
            ['Work', ['notes', 'circuits']],
        ]);
    });

    it('counts only what this space has', () => {
        const noPrototypes = (key: AppKey) =>
            !['prototypes', 'cad', 'circuits'].includes(key);

        expect(
            titles(
                [group('Work', 'boards', 'circuits', 'cad', 'prototypes')],
                noPrototypes,
            ),
        ).toEqual([['Work', ['boards: boards presentations floorplans']]]);
    });

    it('keeps every app in the sidebar reachable, once', () => {
        const groups = [
            group('A', 'boards', 'notes', 'parts'),
            group('B', 'designs', 'cad'),
            group('C', 'chat'),
        ];

        expect(appsInOrder(sidebarSections(groups, everything)).sort()).toEqual(
            [
                'boards',
                'cad',
                'chat',
                'designs',
                'floorplans',
                'houses',
                'notes',
                'presentations',
            ],
        );
    });
});
