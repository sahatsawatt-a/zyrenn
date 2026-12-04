import { onBeforeUnmount, reactive } from 'vue';
import type { Avoid, Candidate } from '@/lib/maps';
import { findRoutes } from '@/lib/maps';
import { metroChoices, metroSaid } from '@/features/maps/lib/metro';
import type { Answers } from '@/features/maps/lib/ways';

// What our routers make of the ways between two of a trip's places: on foot,
// by car and by each metro route worth taking, asked for when someone wants to compare them and kept
// for as long as the page is open.

const kept = new Map<string, Answers>();

export function useLegWays(
    from: Candidate,
    to: Candidate,
    avoid: Avoid[] = [],
) {
    const key = JSON.stringify([from.lat, from.lng, to.lat, to.lng, avoid]);
    const found = reactive<Answers>({ ...kept.get(key) });
    const waiting = reactive({ road: false, metro: false, city: false });
    // Why one isn't there to choose, when it isn't
    const missing = reactive<{ road: string; metro: string }>({
        road: '',
        metro: '',
    });
    const asking = new AbortController();

    const keep = (answers: Answers) => {
        Object.assign(found, answers);
        kept.set(key, { ...kept.get(key), ...answers });
    };
    const failed = (thrown: unknown) =>
        (thrown as Error).name === 'AbortError'
            ? ''
            : (thrown as Error).message;

    if (!found.walk && !found.taxi) {
        waiting.road = true;
        findRoutes(
            [
                {
                    key: 'walk',
                    stops: [from, to],
                    costing: 'pedestrian',
                    avoid: avoid.filter((one) => one === 'ferries'),
                },
                { key: 'taxi', stops: [from, to], costing: 'auto', avoid },
            ],
            asking.signal,
        )
            .then((answers) => {
                for (const mode of ['walk', 'taxi'] as const) {
                    const answer = answers[mode];

                    if (answer && !('error' in answer)) {
                        keep({
                            [mode]: [
                                {
                                    minutes: Math.max(
                                        1,
                                        Math.round(answer.seconds / 60),
                                    ),
                                    km: answer.km,
                                    ferry: answer.legs[0]?.ferry,
                                },
                            ],
                        });
                    } else if (mode === 'taxi') {
                        missing.road = answer?.error ?? 'No way by road.';
                    }
                }
            })
            .catch((thrown) => (missing.road = failed(thrown)))
            .finally(() => (waiting.road = false));
    }

    if (!found.metro) {
        waiting.metro = true;
        metroChoices(from, to, asking.signal, () => (waiting.city = true))
            .then((answer) => {
                if (answer.state === 'ready' && answer.legs[0]) {
                    keep({
                        metro: (answer.choices ?? answer.legs).map((leg) => ({
                            minutes: leg.minutes,
                            note: leg.ride_note,
                            metro: metroSaid(leg),
                        })),
                    });
                } else {
                    missing.metro =
                        ('message' in answer && answer.message) ||
                        'No metro between these places.';
                }
            })
            .catch((thrown) => (missing.metro = failed(thrown)))
            .finally(() => (waiting.metro = waiting.city = false));
    }

    onBeforeUnmount(() => asking.abort());

    return { found, waiting, missing };
}
