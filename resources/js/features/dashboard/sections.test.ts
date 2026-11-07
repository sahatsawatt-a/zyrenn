import { describe, expect, it } from 'vitest';
import { hiddenOn, sectionsOn, withShown } from './sections';

describe('dashboard sections', () => {
    it('lists what each dashboard has, in page order', () => {
        expect(sectionsOn('mine').map((s) => s.key)).toEqual([
            'waiting',
            'news',
            'projects',
            'recent',
            'counts',
        ]);
        expect(sectionsOn('project').map((s) => s.key)).toEqual([
            'waiting',
            'news',
            'glance',
            'activity',
            'chats',
            'members',
            'recent',
            'counts',
        ]);
    });

    it('hides and shows on one dashboard, leaving the other as it was', () => {
        let kept = withShown({}, 'mine', 'recent', false);
        kept = withShown(kept, 'mine', 'counts', false);
        kept = withShown(kept, 'project', 'members', false);

        expect(hiddenOn(kept, 'mine')).toEqual(['recent', 'counts']);
        expect(hiddenOn(kept, 'project')).toEqual(['members']);

        kept = withShown(kept, 'mine', 'recent', true);
        expect(hiddenOn(kept, 'mine')).toEqual(['counts']);
        expect(hiddenOn(kept, 'project')).toEqual(['members']);
        // Hidden twice is hidden once
        expect(
            hiddenOn(withShown(kept, 'mine', 'counts', false), 'mine'),
        ).toEqual(['counts']);
    });

    it('lets go of anything kept that is not a part of that dashboard', () => {
        expect(
            hiddenOn({ mine: ['recent', 'members', 'nonsense', 3] }, 'mine'),
        ).toEqual(['recent']);
        expect(hiddenOn('broken', 'mine')).toEqual([]);
        expect(hiddenOn(null, 'project')).toEqual([]);
        expect(hiddenOn({ project: 'members' }, 'project')).toEqual([]);
    });
});
