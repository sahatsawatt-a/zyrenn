import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { xsrfToken } from '@/lib/utils';
import { services as servicesRoute } from '@/routes/workflows';

// The services this person's step palette shows, of the many a workflow can
// reach (null: every one). Kept with them, on every device: each change is
// sent as it is made, one after the other, so the last one chosen is the one
// kept even when two go out close together.

export function useChosenServices(given: string[] | null | undefined) {
    const chosen = ref<string[] | null>(given ?? null);
    let sending: Promise<unknown> = Promise.resolve();

    function choose(services: string[] | null) {
        chosen.value = services;
        sending = sending.then(async () => {
            const response = await fetch(servicesRoute().url, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': xsrfToken(),
                },
                // What is chosen when it goes, not when it was asked
                body: JSON.stringify({ services: chosen.value }),
            }).catch(() => null);

            if (!response?.ok) {
                toast.error('Your choice of services could not be kept.');
            }
        });
    }

    return { chosen, choose };
}
