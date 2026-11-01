import { ref, watch } from 'vue';
import type { Balance, Taught } from '@/features/lab/live/resistor';

// What this browser keeps for the Live tab: how the light is evened out and
// the colours taught here, for this viewer on this device only.

const KEPT = 'lab.live.resistor';

// So many are kept that an old light's colours give way to the new
const TAUGHT_MAX = 60;

export function useTaught() {
    const kept = (() => {
        try {
            return JSON.parse(localStorage.getItem(KEPT) ?? '{}') as {
                balance?: Balance;
                taught?: Taught[];
            };
        } catch {
            return {};
        }
    })();

    const balance = ref<Balance>(kept.balance ?? 'body');
    const taught = ref<Taught[]>(kept.taught ?? []);

    watch([balance, taught], () => {
        try {
            localStorage.setItem(
                KEPT,
                JSON.stringify({
                    balance: balance.value,
                    taught: taught.value,
                }),
            );
        } catch {
            // Kept for this visit only
        }
    });

    const teach = (more: Taught[]) => {
        taught.value = [...taught.value, ...more].slice(-TAUGHT_MAX);
    };

    const forget = () => {
        taught.value = [];
    };

    return { balance, taught, teach, forget };
}
