import { router } from '@inertiajs/vue3';
import { toast } from 'vue-sonner';
import { usePresence } from '@/composables/usePresence';
import type { DesignPlan, OpenDesign } from './useDesign';

// Someone else saved the design open here: theirs is taken in when nothing
// waits to be saved here; deleted, the page goes back to the list (`gone`).
export function useDesignLive(
    design: () => OpenDesign,
    plan: DesignPlan,
    gone: () => Parameters<typeof router.visit>[0],
) {
    const theirs = () =>
        router.reload({
            only: ['design'],
            onSuccess: () => plan.catchUp(design()),
        });

    usePresence(
        () => `designs.${design().ref_id}`,
        {
            changed: (change: {
                change: 'saved' | 'deleted';
                revision: number;
            }) => {
                if (change.change === 'deleted') {
                    toast.info('Someone deleted this design.');
                    router.visit(gone());
                } else if (plan.canCatchUp(change.revision)) {
                    theirs();
                }
            },
        },
        // Back after a break: theirs, if it is newer and nothing waits here
        theirs,
    );
}
