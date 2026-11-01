import { ref } from 'vue';
import { models } from '@/routes/connections';

// The models a connection offers, asked for when it is chosen, for a
// ModelPicker: an agent's (AgentSheet) or one's own room's (AgentSettingsDialog).
// Which of them are free, when the service says, and why it could not answer.

export function useOfferedModels() {
    const offered = ref<string[]>([]);
    const offeredFree = ref<string[] | null>(null);
    const offeredFailure = ref<string | null>(null);
    const loadingModels = ref(false);

    /** Asks the connection for its models; none ('') clears them. */
    async function loadModels(connection: string) {
        offered.value = [];
        offeredFree.value = null;
        offeredFailure.value = null;

        if (!connection) {
            return;
        }

        loadingModels.value = true;

        try {
            const response = await fetch(models(connection).url, {
                headers: { Accept: 'application/json' },
            });
            const body = await response.json();

            if (response.ok) {
                offered.value = body.models;
                offeredFree.value = body.free;
            } else {
                offeredFailure.value = body.message;
            }
        } catch {
            offeredFailure.value = 'Could not ask for its models.';
        } finally {
            loadingModels.value = false;
        }
    }

    return { offered, offeredFree, offeredFailure, loadingModels, loadModels };
}
