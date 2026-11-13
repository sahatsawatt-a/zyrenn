<script setup lang="ts">
import { RefreshCw, X } from '@lucide/vue';
import { onMounted, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { ago } from '@/features/browser/time';
import { webhook } from '@/routes/connections';

// How a Telegram bot's webhook stands (#160), asked of Telegram when opened:
// where it sends (any secret in the address hidden), whether that is this
// app, how many messages wait, and Telegram's last error and when.
type State = {
    receive: 'webhook' | 'poll';
    url: string | null;
    ours: boolean;
    expected: string | null;
    pending: number;
    last_error: { message: string; at: string | null } | null;
    max_connections: number | null;
};

const props = defineProps<{ refId: string; name: string }>();
const emit = defineEmits<{ close: [] }>();

const state = ref<State | null>(null);
const problem = ref<string | null>(null);
const asking = ref(false);

async function ask() {
    asking.value = true;
    problem.value = null;

    try {
        const response = await fetch(webhook(props.refId).url, {
            headers: { Accept: 'application/json' },
        });
        const answer = await response.json().catch(() => ({}));

        if (response.ok) {
            state.value = answer as State;
        } else {
            problem.value =
                answer.message ?? "Telegram couldn't be asked just now.";
        }
    } catch {
        problem.value = "Telegram couldn't be asked just now.";
    } finally {
        asking.value = false;
    }
}

onMounted(ask);

// What the two say together, when they don't agree
const note = (s: State) => {
    if (s.receive === 'poll' && s.url) {
        return 'A webhook is set, so the bot can’t ask for its messages: Telegram hands none out while one is set.';
    }

    if (s.receive === 'webhook' && !s.url) {
        return 'Not set yet: it is set when a workflow using this bot is switched on.';
    }

    if (s.url && !s.ours) {
        return 'Its messages go somewhere else, not to this app.';
    }

    return null;
};
</script>

<template>
    <div
        class="bg-muted/30 mt-3 space-y-2 rounded-lg border p-3 text-xs sm:ml-12"
        data-telegram-webhook
    >
        <div class="flex items-center gap-1">
            <p class="flex-1 font-medium">Its webhook, as Telegram says</p>
            <Tip :text="`Ask Telegram again about ${name}`">
                <Button
                    size="icon-sm"
                    variant="ghost"
                    :aria-label="`Ask Telegram again about ${name}`"
                    :disabled="asking"
                    @click="ask"
                >
                    <RefreshCw :class="asking ? 'animate-spin' : ''" />
                </Button>
            </Tip>
            <Tip text="Close">
                <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Close"
                    @click="emit('close')"
                >
                    <X />
                </Button>
            </Tip>
        </div>

        <p v-if="problem" class="text-destructive">{{ problem }}</p>
        <p v-else-if="!state" class="text-muted-foreground">Asking Telegram…</p>
        <dl
            v-else
            class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5"
        >
            <dt class="text-muted-foreground">Sends to</dt>
            <dd class="flex min-w-0 items-center gap-1.5" data-webhook-url>
                <template v-if="state.url">
                    <code
                        class="bg-background min-w-0 truncate rounded border px-1.5 py-0.5 text-[11px]"
                        :title="state.url"
                        >{{ state.url }}</code
                    >
                    <span
                        class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium"
                        :class="
                            state.ours
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        "
                        data-webhook-ours
                        >{{ state.ours ? 'this app' : 'elsewhere' }}</span
                    >
                </template>
                <span v-else>Nowhere: no webhook is set</span>
            </dd>

            <dt class="text-muted-foreground">Waiting</dt>
            <dd class="tabular-nums" data-webhook-pending>
                {{
                    state.pending === 1
                        ? '1 message'
                        : `${state.pending} messages`
                }}
            </dd>

            <dt class="text-muted-foreground">Last error</dt>
            <dd data-webhook-error>
                <template v-if="state.last_error">
                    <span class="text-destructive">{{
                        state.last_error.message
                    }}</span>
                    <span
                        v-if="state.last_error.at"
                        class="text-muted-foreground"
                    >
                        · {{ ago(state.last_error.at) }}</span
                    >
                </template>
                <span v-else class="text-muted-foreground">None</span>
            </dd>
        </dl>

        <p
            v-if="state && note(state)"
            class="text-amber-700 dark:text-amber-400"
            data-webhook-note
        >
            {{ note(state) }}
        </p>
    </div>
</template>
