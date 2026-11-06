import { Braces, LogIn, Zap } from '@lucide/vue';
import { computed } from 'vue';
import type { Ref } from 'vue';
import { before } from '../canvas';
import { ERROR_WAY, errorSample, iconOf, toneOf } from '../steps';
import type { NodeType } from '../types';
import type { Sample, useTestData } from './useTestData';
import type { useWorkflowCanvas } from './useWorkflowCanvas';

// The test data a step being set up can read, each part on a card with the
// name, icon and colour of the step it came from

export function useStepSamples({
    testData,
    graph,
    types,
    selectedId,
}: {
    testData: ReturnType<typeof useTestData>;
    graph: ReturnType<typeof useWorkflowCanvas>;
    types: Record<string, NodeType>;
    selectedId: Ref<string | null>;
}) {
    const { nodes, edges, nodeOf } = graph;

    // What is before the step, so its settings can say what it may read
    const beforeSteps = computed(() => {
        const found = before(edges.value, selectedId.value);

        return nodes.value
            .filter((node) => found.has(node.id))
            .map((node) => ({ id: node.id, key: node.data!.step.key }));
    });

    // A step's name, icon and colour, for the card of what it gave
    function lookOf(id?: string) {
        const node = nodeOf(id);
        const type = node && types[node.data!.step.type];

        return node
            ? {
                  title: node.data!.step.label,
                  icon: iconOf(type),
                  tile: toneOf(type).tile,
              }
            : null;
    }

    // A step on an error path, whose chosen run didn't go down it: what it
    // came from gave something else, so it is shown what it will read
    function onThePath(sample: Sample, id?: string) {
        const way = edges.value.find(
            (edge) => edge.target === id && edge.sourceHandle === ERROR_WAY,
        );
        const from = nodeOf(way?.source)?.data?.step;
        const gave = sample.value as { message?: unknown } | null | undefined;

        return sample.name === 'input' && from && gave?.message === undefined
            ? { ...sample, value: errorSample(from), reached: true }
            : sample;
    }

    // The workflow's own values, as a run of the draft reads them: env.name
    // to click in, and for the formula editor to offer
    const values = computed(() => {
        const env = graph.settings.value.env ?? [];

        return env.length
            ? [
                  {
                      name: 'env',
                      value: Object.fromEntries(
                          env.map((one) => [one.name, one.test || one.live]),
                      ),
                      reached: true,
                      title: 'Values',
                      icon: Braces,
                  },
              ]
            : [];
    });

    return computed(() => {
        const selected = nodeOf(selectedId.value);

        const found = (
            selected
                ? testData.samples(
                      selected.id,
                      !!types[selected.data!.step.type]?.trigger,
                      beforeSteps.value,
                      edges.value
                          .filter((edge) => edge.target === selected.id)
                          .map((edge) => edge.source),
                  )
                : []
        ).map((found) => {
            const sample = onThePath(found, selected?.id);

            return {
                ...sample,
                ...(sample.name === 'input'
                    ? { title: 'What came in', icon: LogIn }
                    : sample.name === 'trigger'
                      ? // The step that began the run; before any run, the one that would
                        (lookOf(
                            sample.id ??
                                nodes.value.find(
                                    (one) =>
                                        types[one.data!.step.type]?.trigger,
                                )?.id,
                        ) ?? { title: 'Trigger', icon: Zap })
                      : lookOf(sample.id)),
            };
        });

        return selected ? [...found, ...values.value] : found;
    });
}
