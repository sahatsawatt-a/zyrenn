import { shallowReactive, watch } from 'vue';
import type { TripPlan } from '@/features/maps/composables/useTripPlan';
import type { MetroRoute } from '@/features/maps/lib/metro';
import { linesIn, metroRoute } from '@/features/maps/lib/metro';
import type { LegRow } from '@/features/maps/lib/trip';

// The metro route of each of a trip's legs said to be by Metro, for its map
// to draw along the metro rather than the day's walk or drive. Asked once a
// pair of places; one with no metro route is drawn as before.

// ...by the lines its note says, when it names some
const linesOf = (row: Pick<LegRow, 'manual'>) =>
    linesIn(row.manual?.note ?? '');

const keyOf = (row: Pick<LegRow, 'from' | 'to' | 'manual'>) =>
    `${row.from.lat},${row.from.lng}>${row.to.lat},${row.to.lng}:${linesOf(row).join()}`;

export function useMetroLegs(plan: TripPlan) {
    const found = shallowReactive(new Map<string, MetroRoute | null>());

    /** Every leg of the trip typed in as Metro. */
    const metroLegs = () =>
        plan.trip.days.flatMap((day) =>
            plan
                .timelineOf(day.id)
                .rows.filter(
                    (row): row is LegRow =>
                        row.kind === 'leg' && row.manual?.mode === 'metro',
                ),
        );

    watch(
        () => metroLegs().map(keyOf).join('|'),
        () => {
            for (const row of metroLegs()) {
                const key = keyOf(row);

                if (!found.has(key)) {
                    found.set(key, null);
                    metroRoute(
                        [row.from, row.to],
                        undefined,
                        undefined,
                        linesOf(row),
                    )
                        .then((answer) =>
                            found.set(
                                key,
                                answer.state === 'ready' ? answer : null,
                            ),
                        )
                        .catch(() => found.delete(key));
                }
            }
        },
        { immediate: true },
    );

    /** A leg's metro route, once found. */
    const routeOf = (row: Pick<LegRow, 'from' | 'to' | 'manual'>) =>
        found.get(keyOf(row)) ?? null;

    return { routeOf };
}
