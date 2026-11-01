import { computed, ref, watch } from 'vue';
import type { NodeType, Options, StepNode } from '@/features/workflow/types';
import { models as modelsRoute } from '@/routes/connections';

// The models a step's AI connection offers, asked for once it is chosen,
// and the connection's name for the one it uses when none is.
export function useConnectionModels(props: {
    step: StepNode;
    type?: NodeType;
    options: Options;
}) {
    const models = ref<string[]>([]);
    const loadingModels = ref(false);

    watch(
        () => props.step.config.connection,
        async (connection) => {
            models.value = [];

            if (
                typeof connection !== 'string' ||
                !props.type?.config.some((s) => s.type === 'model')
            ) {
                return;
            }

            loadingModels.value = true;

            try {
                const response = await fetch(modelsRoute(connection).url, {
                    headers: { Accept: 'application/json' },
                });

                if (response.ok) {
                    models.value = (await response.json()).models;
                }
            } finally {
                loadingModels.value = false;
            }
        },
        { immediate: true },
    );

    const usualModel = computed(
        () =>
            props.options.connections.find(
                (c) => c.ref_id === props.step.config.connection,
            )?.name,
    );

    return { models, loadingModels, usualModel };
}
