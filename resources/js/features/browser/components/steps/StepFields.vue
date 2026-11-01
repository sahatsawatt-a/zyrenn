<script setup lang="ts">
import { Crosshair, HardDrive } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { DEVICE_KEYS, KEYS, KINDS, SETTINGS } from '../../steps';
import type { Step } from '../../steps';

// What one step needs, by what it does: the page, the thing it is about (or
// picked from the page), what to type, what to drop it onto, a device's
// setting, the file, the key -- or, for a step that needs nothing, what it does.

const props = defineProps<{
    step: Step;
    readonly?: boolean;
    // Done on an Android device: its screen, not a page
    device?: boolean;
    // Whether what it is about can be picked from the page the steps before it lead to
    canPick?: boolean;
}>();
const emit = defineEmits<{ change: []; pick: []; file: [] }>();

const placeholderOf = (step: Step) =>
    (props.device ? KINDS[step.do].onDevice : undefined) ??
    KINDS[step.do].placeholder;

/** Its words written by hand: no longer where it was picked from. */
function wrote(step: Step) {
    delete step.selector;
    delete step.nth;
    delete step.frame;
    emit('change');
}

/** A setting chosen: set to the first it may be set to. */
function setWhat(step: Step, what: string) {
    step.target = what;
    step.text = Object.keys(SETTINGS[what].to)[0];
    emit('change');
}
</script>

<template>
    <div class="flex min-w-0 flex-col gap-2 sm:flex-row">
        <Input
            v-if="step.do === 'open'"
            v-model="step.url"
            :readonly="readonly"
            :placeholder="KINDS.open.placeholder"
            aria-label="The page's address"
            class="h-8"
            data-test="step-url"
            @update:model-value="emit('change')"
        />
        <div
            v-if="KINDS[step.do].fields.includes('target') && step.do !== 'set'"
            class="flex min-w-0 flex-1 gap-1"
        >
            <Input
                v-model="step.target"
                :readonly="readonly"
                :placeholder="placeholderOf(step)"
                aria-label="What it is about"
                class="h-8"
                data-test="step-target"
                @update:model-value="wrote(step)"
            />
            <Tip
                v-if="canPick"
                :text="
                    device ? 'Pick it from the screen' : 'Pick it from the page'
                "
            >
                <Button
                    variant="outline"
                    size="sm"
                    class="h-8 shrink-0"
                    data-test="step-pick"
                    @click="emit('pick')"
                >
                    <Crosshair />
                    <span class="hidden sm:inline">Pick</span>
                </Button>
            </Tip>
        </div>
        <Input
            v-if="
                step.do === 'type' ||
                step.do === 'paste' ||
                step.do === 'choose' ||
                step.do === 'address' ||
                step.do === 'launch' ||
                step.do === 'clear'
            "
            v-model="step.text"
            :readonly="readonly"
            :placeholder="
                step.do === 'address' ||
                step.do === 'launch' ||
                step.do === 'clear'
                    ? KINDS[step.do].placeholder
                    : KINDS[step.do].textLabel
            "
            :aria-label="KINDS[step.do].textLabel"
            class="h-8 min-w-0 sm:flex-1"
            data-test="step-text"
            @update:model-value="emit('change')"
        />
        <!-- A drag's common case: from one thing onto another -->
        <Input
            v-if="step.do === 'drag'"
            :model-value="step.onto ?? ''"
            :readonly="readonly"
            placeholder="Dropped onto…"
            aria-label="What it is dropped onto"
            class="h-8 min-w-0 sm:flex-1"
            data-test="step-onto"
            @update:model-value="
                step.onto = String($event) || undefined;
                emit('change');
            "
        />
        <!-- A device's setting, and what it is set to -->
        <template v-if="step.do === 'set'">
            <Select
                :model-value="step.target ?? 'airplane'"
                :disabled="readonly"
                @update:model-value="setWhat(step, $event as string)"
            >
                <SelectTrigger
                    class="w-full sm:w-44"
                    size="sm"
                    aria-label="What to set"
                    data-test="step-setting"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="(one, what) in SETTINGS"
                        :key="what"
                        :value="what"
                        >{{ one.label }}</SelectItem
                    >
                </SelectContent>
            </Select>
            <Select
                :model-value="step.text ?? ''"
                :disabled="readonly"
                @update:model-value="
                    step.text = $event as string;
                    emit('change');
                "
            >
                <SelectTrigger
                    class="w-full sm:w-40"
                    size="sm"
                    aria-label="What to set it to"
                    data-test="step-setting-to"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="(label, to) in SETTINGS[
                            step.target ?? 'airplane'
                        ]?.to ?? {}"
                        :key="to"
                        :value="to"
                        >{{ label }}</SelectItem
                    >
                </SelectContent>
            </Select>
        </template>
        <Button
            v-if="step.do === 'upload' || step.do === 'install'"
            variant="outline"
            size="sm"
            class="h-8 min-w-0 shrink justify-start sm:max-w-56"
            :disabled="readonly"
            data-test="step-file"
            @click="emit('file')"
        >
            <HardDrive />
            <span class="truncate">{{
                step.text ||
                (step.do === 'install'
                    ? 'Choose the .apk from the Drive'
                    : 'Choose a file from the Drive')
            }}</span>
        </Button>
        <Select
            v-if="step.do === 'press'"
            :model-value="step.key ?? 'Enter'"
            :disabled="readonly"
            @update:model-value="
                step.key = $event as string;
                emit('change');
            "
        >
            <SelectTrigger
                class="w-40"
                size="sm"
                aria-label="Which key"
                data-test="step-key"
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem
                    v-for="key in device ? DEVICE_KEYS : KEYS"
                    :key="key"
                    :value="key"
                    >{{ key }}</SelectItem
                >
            </SelectContent>
        </Select>
        <p
            v-if="!KINDS[step.do].fields.length"
            class="text-muted-foreground self-center text-xs"
        >
            {{
                step.do === 'back'
                    ? device
                        ? 'Goes back, as the device’s back button does.'
                        : 'Goes back to the page before, as the browser’s back button does.'
                    : step.do === 'up'
                      ? 'Lets go of what was pressed and held, with any keys held.'
                      : device
                        ? 'A picture of the screen as it is now, kept with the run.'
                        : 'A picture of the page as it is now, kept with the run.'
            }}
        </p>
    </div>
</template>
