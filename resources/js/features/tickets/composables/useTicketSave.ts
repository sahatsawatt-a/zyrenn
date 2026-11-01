import { router, usePage } from '@inertiajs/vue3';
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import type { Ticket, TicketDraft } from '@/features/tickets/tickets';
import { update } from '@/routes/projects/tickets';

// A ticket's changes, saved: each is sent as it is made, alone, and says so.
export type SaveTicket = (
    changes: Partial<TicketDraft>,
    said: string,
    after?: () => void,
) => void;

export function useTicketSave(ticket: () => Ticket) {
    const page = usePage();
    const errors = ref<Record<string, string>>({});
    const saving = ref(false);

    const save: SaveTicket = (changes, said, after) => {
        errors.value = {};
        router.patch(
            update([page.props.project!.ref_id, ticket().ref_id]).url,
            changes,
            {
                preserveScroll: true,
                preserveState: true,
                onStart: () => (saving.value = true),
                onFinish: () => (saving.value = false),
                onSuccess: () => {
                    toast.success(said);
                    after?.();
                },
                onError: (problems) => {
                    errors.value = problems;
                    toast.error(
                        Object.values(problems)[0] ?? 'It was not saved.',
                    );
                },
            },
        );
    };

    return { errors, saving, save };
}
