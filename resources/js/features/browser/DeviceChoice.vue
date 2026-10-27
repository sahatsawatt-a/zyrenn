<script setup lang="ts">
import {
    BatteryMedium,
    RefreshCw,
    TriangleAlert,
    Usb,
    Wifi,
} from '@lucide/vue';
import { onMounted, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { devices as devicesRoute } from '@/actions/App/Http/Controllers/Browser/BrowserCheckController';
import { ask } from './http';
import type { Check, Device } from './steps';
import Tip from '@/components/common/Tip.vue';

// Which Android device a device check is done on -- whichever is plugged in,
// or one by its model -- and the tag its app logs under, kept with each run.
// The devices are those on the server's machine, as its devices' service
// sees them: one not ready says why.

const props = defineProps<{ check: Check; readonly: boolean }>();
const emit = defineEmits<{ change: [] }>();

const ANY = 'any';
const devices = ref<Device[]>([]);
const loading = ref(false);
const problem = ref<string | null>(null);

async function load() {
    loading.value = true;
    problem.value = null;

    try {
        devices.value = (
            await ask<{ devices: Device[] }>(devicesRoute())
        ).devices;
    } catch (error) {
        problem.value = (error as Error).message;
    } finally {
        loading.value = false;
    }
}

onMounted(load);

/** A device as a check names it: by its model when it has one, else its serial. */
const named = (device: Device) => device.model ?? device.serial;

function choose(value: string) {
    props.check.device = value;
    emit('change');
}

function tag(value: string | number) {
    const text = String(value).trim();

    if (text) {
        props.check.log_tag = text;
    } else {
        delete props.check.log_tag;
    }

    emit('change');
}

const chosen = () =>
    devices.value.find(
        (one) =>
            one.serial === props.check.device ||
            one.model === props.check.device,
    );
</script>

<template>
    <div class="flex flex-wrap items-center gap-2" data-test="device-choice">
        <Select
            :model-value="check.device ?? ANY"
            :disabled="readonly"
            @update:model-value="choose(String($event))"
        >
            <SelectTrigger
                class="w-56 shrink-0"
                size="sm"
                aria-label="The device it is done on"
                data-test="check-device"
            >
                <!-- Said here: the devices come after the list is drawn -->
                <SelectValue>{{
                    !check.device || check.device === ANY
                        ? 'Whichever is plugged in'
                        : check.device
                }}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                <SelectItem :value="ANY">Whichever is plugged in</SelectItem>
                <SelectItem
                    v-for="one in devices"
                    :key="one.serial"
                    :value="named(one)"
                    :disabled="!one.ready"
                    >{{ named(one) }}
                    <span class="text-muted-foreground text-xs"
                        >{{ one.android ? `Android ${one.android}` : '' }}
                        {{ one.ready ? '' : '· not ready' }}</span
                    ></SelectItem
                >
                <!-- One named that is not here now -->
                <SelectItem
                    v-if="check.device && check.device !== ANY && !chosen()"
                    :value="check.device"
                    >{{ check.device }}
                    <span class="text-muted-foreground text-xs"
                        >· not connected</span
                    ></SelectItem
                >
            </SelectContent>
        </Select>
        <Input
            :model-value="check.log_tag ?? ''"
            :readonly="readonly"
            placeholder="Its app's log tag"
            aria-label="The tag its app logs under, kept with each run"
            class="h-8 w-40 font-mono text-xs"
            data-test="check-log-tag"
            @update:model-value="tag"
        />
        <span
            v-if="chosen()"
            class="text-muted-foreground flex items-center gap-2 text-xs"
            data-test="device-facts"
        >
            <component
                :is="chosen()!.via === 'wifi' ? Wifi : Usb"
                class="size-3.5"
            />
            <template v-if="chosen()!.battery"
                ><BatteryMedium class="size-3.5" />
                {{ chosen()!.battery }}%</template
            >
        </span>
        <span
            v-if="problem || devices.some((one) => !one.ready)"
            class="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
            data-test="device-problem"
        >
            <TriangleAlert class="size-3.5 shrink-0" />
            {{ problem ?? devices.find((one) => !one.ready)?.problem }}
        </span>
        <Tip text="Look for devices again">
            <Button
                variant="ghost"
                size="icon-sm"
                :disabled="loading"
                aria-label="Look for devices again"
                @click="load"
            >
                <RefreshCw :class="{ 'animate-spin': loading }" />
            </Button>
        </Tip>
    </div>
</template>
