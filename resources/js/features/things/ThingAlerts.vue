<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import {
    BellRing,
    LoaderCircle,
    Pencil,
    Plus,
    Trash2,
    Workflow as WorkflowIcon,
} from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import Tip from '@/components/common/Tip.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { formatRelativeTime } from '@/lib/utils';
import { alerts as alertsRoute } from '@/routes/things';
import {
    update as updateAlerts,
    workflow as workflowRoute,
} from '@/routes/things/alerts';
import { thingCall } from './things';
import type { Thing } from './things';

// A thing's simple alerts (#173), on a tab of its own: "soil below 30 % for
// 10 min", "offline for 5 min" -- told once each time it starts, then quiet
// for a while, and back to normal when asked; in Zyrenn Chat or through a
// Telegram or LINE connection. As calibrated. Each can be made into a
// workflow, for anything more.

type Alert = {
    id: string;
    name: string;
    reading: string;
    below: number | null;
    above: number | null;
    for_minutes: number;
    to: string;
    chat: string | null;
    quiet_minutes: number;
    back_to_normal: boolean;
    on: boolean;
    state?: {
        since: string | null;
        firing: boolean;
        told_at: string | null;
    };
};
type Shown = {
    alerts: Alert[];
    readable: { path: string; label: string; unit: string }[];
    connections: { ref_id: string; name: string; service: string }[];
};

const props = defineProps<{ thing: Thing; canManage: boolean }>();

const shown = ref<Shown | null>(null);
const said = ref('');
const saving = ref(false);

async function load() {
    const got = await thingCall<Shown>(alertsRoute(props.thing.ref_id));

    if (typeof got === 'string') {
        said.value = got;
    } else {
        shown.value = got;
    }
}

onMounted(load);
// How each stands, kept current while it is looked at (nothing is open to lose)
const fresh = setInterval(() => {
    if (
        document.visibilityState === 'visible' &&
        !editing.value &&
        !saving.value
    ) {
        void load();
    }
}, 10_000);
onBeforeUnmount(() => clearInterval(fresh));

const labelOf = (path: string) =>
    path === 'offline'
        ? 'Offline'
        : (shown.value?.readable.find((each) => each.path === path)?.label ??
          path);
const unitOf = (path: string) =>
    shown.value?.readable.find((each) => each.path === path)?.unit ?? '';
const whereOf = (alert: Alert) =>
    alert.to === 'chat'
        ? 'Zyrenn Chat'
        : (shown.value?.connections.find((each) => each.ref_id === alert.to)
              ?.name ?? 'a connection');

function words(alert: Alert) {
    const unit = unitOf(alert.reading);
    const rule =
        alert.reading === 'offline'
            ? 'is offline'
            : [
                  alert.below !== null ? `below ${alert.below}${unit}` : '',
                  alert.above !== null ? `above ${alert.above}${unit}` : '',
              ]
                  .filter(Boolean)
                  .join(' or ');

    return `${labelOf(alert.reading)} ${rule}${alert.for_minutes ? ` for ${alert.for_minutes} min` : ''} → ${whereOf(alert)}`;
}

async function save(alerts: Alert[]) {
    saving.value = true;
    said.value = '';

    const got = await thingCall<Shown>(updateAlerts(props.thing.ref_id), {
        alerts: alerts.map((alert) => {
            const kept = { ...alert };
            delete kept.state;

            return kept;
        }),
    });

    saving.value = false;

    if (typeof got === 'string') {
        said.value = got;

        return false;
    }

    shown.value = got;

    return true;
}

// ---- one being written
const editing = ref<Alert | null>(null);
const blank = (): Alert => ({
    id: '',
    name: '',
    reading: shown.value?.readable[0]?.path ?? 'offline',
    below: null,
    above: null,
    for_minutes: 5,
    to: 'chat',
    chat: null,
    quiet_minutes: 60,
    back_to_normal: true,
    on: true,
});

async function keep() {
    if (!editing.value || !shown.value) {
        return;
    }

    const alert = editing.value;
    const others = shown.value.alerts.filter((each) => each.id !== alert.id);
    const at = shown.value.alerts.findIndex((each) => each.id === alert.id);
    const next = [...others];
    next.splice(at === -1 ? next.length : at, 0, alert);

    if (await save(next)) {
        editing.value = null;
    }
}

const remove = (alert: Alert) =>
    save((shown.value?.alerts ?? []).filter((each) => each.id !== alert.id));
const toggle = (alert: Alert, on: boolean) =>
    save(
        (shown.value?.alerts ?? []).map((each) =>
            each.id === alert.id ? { ...each, on } : each,
        ),
    );

// ---- the next step up: a workflow
async function makeWorkflow(alert: Alert) {
    said.value = '';

    const got = await thingCall<{ url: string }>(
        workflowRoute([props.thing.ref_id, alert.id]),
    );

    if (typeof got === 'string') {
        said.value = got;
    } else {
        router.visit(got.url);
    }
}

const connection = computed(() =>
    shown.value?.connections.find((each) => each.ref_id === editing.value?.to),
);
</script>

<template>
    <section class="grid gap-3" data-test="thing-alerts">
        <div class="flex items-center gap-2">
            <h2 class="text-sm font-semibold">Alerts</h2>
            <Button
                v-if="canManage && shown"
                variant="outline"
                size="sm"
                class="ml-auto"
                data-test="thing-alert-add"
                @click="editing = blank()"
            >
                <Plus /> Add an alert
            </Button>
        </div>
        <p class="text-muted-foreground text-xs">
            Told once each time it starts, then quiet for a while. Readings as
            calibrated.
        </p>

        <p
            v-if="said"
            class="text-destructive text-sm"
            data-test="thing-alert-said"
        >
            {{ said }}
        </p>

        <ul v-if="shown?.alerts.length" class="grid gap-2">
            <li
                v-for="alert in shown.alerts"
                :key="alert.id"
                class="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2"
                data-test="thing-alert"
                :data-id="alert.id"
                :data-firing="!!alert.state?.firing"
            >
                <BellRing
                    class="size-4 shrink-0"
                    :class="
                        alert.state?.firing
                            ? 'text-destructive'
                            : 'text-muted-foreground'
                    "
                />
                <div class="min-w-0 flex-1">
                    <p class="text-sm">
                        <span v-if="alert.name" class="font-medium"
                            >{{ alert.name }} ·
                        </span>
                        {{ words(alert) }}
                    </p>
                    <p
                        class="text-muted-foreground text-xs"
                        data-test="thing-alert-state"
                    >
                        <template v-if="!alert.on">Off</template>
                        <template v-else-if="alert.state?.firing"
                            >Going on since
                            {{
                                formatRelativeTime(alert.state.since!)
                            }}</template
                        >
                        <template v-else-if="alert.state?.since"
                            >Holding since
                            {{
                                formatRelativeTime(alert.state.since)
                            }}</template
                        >
                        <template v-else>Watching</template>
                        <template v-if="alert.state?.told_at">
                            · last told
                            {{
                                formatRelativeTime(alert.state.told_at)
                            }}</template
                        >
                    </p>
                </div>
                <Badge v-if="alert.state?.firing" variant="destructive"
                    >Now</Badge
                >
                <template v-if="canManage">
                    <Switch
                        :model-value="alert.on"
                        :aria-label="`${alert.on ? 'Stop' : 'Start'} this alert`"
                        @update:model-value="toggle(alert, !!$event)"
                    />
                    <Tip text="Change it">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Change it"
                            data-test="thing-alert-edit"
                            @click="editing = { ...alert }"
                        >
                            <Pencil />
                        </Button>
                    </Tip>
                    <Tip
                        v-if="alert.reading !== 'offline'"
                        text="Make a workflow from this"
                    >
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Make a workflow from this"
                            data-test="thing-alert-workflow"
                            @click="makeWorkflow(alert)"
                        >
                            <WorkflowIcon />
                        </Button>
                    </Tip>
                    <Tip text="Take it away">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Take it away"
                            @click="remove(alert)"
                        >
                            <Trash2 />
                        </Button>
                    </Tip>
                </template>
            </li>
        </ul>
        <p
            v-else-if="shown"
            class="text-muted-foreground text-sm"
            data-test="thing-alerts-none"
        >
            No alerts yet: say “soil below 30% for 10 min”, or “offline for 5
            min”, and where to tell you.
        </p>
    </section>

    <Dialog
        :open="!!editing"
        @update:open="(open) => !open && (editing = null)"
    >
        <DialogContent v-if="editing && shown" class="sm:max-w-lg">
            <DialogHeader>
                <DialogTitle>{{
                    editing.id ? 'Change the alert' : 'Add an alert'
                }}</DialogTitle>
            </DialogHeader>
            <form class="grid gap-3" @submit.prevent="keep">
                <div class="grid gap-1">
                    <Label>When</Label>
                    <Select v-model="editing.reading">
                        <SelectTrigger data-test="thing-alert-reading">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="each in shown.readable"
                                :key="each.path"
                                :value="each.path"
                                >{{ each.label
                                }}{{
                                    each.unit ? ` (${each.unit})` : ''
                                }}</SelectItem
                            >
                            <SelectItem value="offline"
                                >It goes offline</SelectItem
                            >
                        </SelectContent>
                    </Select>
                </div>
                <div v-if="editing.reading !== 'offline'" class="flex gap-2">
                    <label class="grid flex-1 gap-1 text-sm font-medium">
                        is below
                        <NumberField
                            v-model="editing.below"
                            label="Below"
                            nullable
                            data-test="thing-alert-below"
                        />
                    </label>
                    <label class="grid flex-1 gap-1 text-sm font-medium">
                        or above
                        <NumberField
                            v-model="editing.above"
                            label="Above"
                            nullable
                            data-test="thing-alert-above"
                        />
                    </label>
                </div>
                <label class="grid gap-1 text-sm font-medium">
                    for (minutes)
                    <NumberField
                        v-model="editing.for_minutes"
                        label="For minutes"
                        data-test="thing-alert-for"
                    />
                </label>
                <div class="grid gap-1">
                    <Label>Tell</Label>
                    <Select v-model="editing.to">
                        <SelectTrigger data-test="thing-alert-to">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="chat"
                                >Zyrenn Chat (Thing alerts)</SelectItem
                            >
                            <SelectItem
                                v-for="each in shown.connections"
                                :key="each.ref_id"
                                :value="each.ref_id"
                                >{{ each.name }} ({{
                                    each.service === 'telegram'
                                        ? 'Telegram'
                                        : 'LINE'
                                }})</SelectItem
                            >
                        </SelectContent>
                    </Select>
                </div>
                <label
                    v-if="editing.to !== 'chat'"
                    class="grid gap-1 text-sm font-medium"
                >
                    {{
                        connection?.service === 'line'
                            ? 'To (a LINE user or group id)'
                            : 'To (a Telegram chat id)'
                    }}
                    <Input
                        :model-value="editing.chat ?? ''"
                        data-test="thing-alert-chat"
                        @update:model-value="editing.chat = String($event)"
                    />
                </label>
                <div class="flex flex-wrap items-center gap-4">
                    <label class="flex items-center gap-2 text-sm">
                        <Switch v-model="editing.back_to_normal" />
                        Say when it’s back to normal
                    </label>
                    <label class="flex items-center gap-2 text-sm">
                        quiet for
                        <NumberField
                            v-model="editing.quiet_minutes"
                            label="Quiet minutes"
                            compact
                        />
                        min
                    </label>
                </div>
                <label class="grid gap-1 text-sm font-medium">
                    Name (if you like)
                    <Input
                        v-model="editing.name"
                        data-test="thing-alert-name"
                    />
                </label>
                <p v-if="said" class="text-destructive text-sm">{{ said }}</p>
                <DialogFooter>
                    <Button
                        type="button"
                        variant="secondary"
                        @click="editing = null"
                        >Cancel</Button
                    >
                    <Button
                        type="submit"
                        :disabled="saving"
                        data-test="thing-alert-keep"
                    >
                        <LoaderCircle v-if="saving" class="animate-spin" />
                        Keep
                    </Button>
                </DialogFooter>
            </form>
        </DialogContent>
    </Dialog>
</template>
