<script setup lang="ts">
import { Cable, LoaderCircle, Send, Unplug, Upload, Wifi } from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { flashOverUsb } from '@/features/circuits/arduino/flash';
import { thingCall } from '@/features/things/things';
import type { Thing } from '@/features/things/things';
import { askForPort, canUseSerial } from '@/lib/webSerial';
import type { SerialPortLike } from '@/lib/webSerial';
import { firmware as firmwareRoute } from '@/routes/things';
import { joinLine, openBoard, shownSent, wifiProblem } from './boardSerial';
import type { BoardSerial } from './boardSerial';
import { flashEsp32 } from './flashEsp32';
import type { FirmwareFile } from './flashEsp32';

// A thing's board on USB, from the browser (#170): plugged in and chosen,
// its program put on it (compiled on the server with its secret in, written
// by esptool-js to an ESP32 or STK500 to an Uno), its Wi-Fi given to it over
// serial -- the password to the board only, never kept or shown -- and a
// serial monitor beside it, to send and read.

const props = defineProps<{ thing: Thing; canManage: boolean }>();

const usable = canUseSerial();
const esp32 = computed(() => props.thing.settings.board !== 'uno');

// ---- the port, and its monitor
const port = ref<SerialPortLike | null>(null);
const board = ref<BoardSerial | null>(null);
const lines = ref<{ id: number; from: 'board' | 'me' | 'app'; text: string }[]>(
    [],
);
const problem = ref('');
const box = useTemplateRef<HTMLElement>('box');
let count = 0;

function note(from: 'board' | 'me' | 'app', text: string) {
    lines.value.push({ id: count++, from, text });

    if (lines.value.length > 400) {
        lines.value.splice(0, lines.value.length - 400);
    }

    void nextTick(() => {
        if (box.value) {
            box.value.scrollTop = box.value.scrollHeight;
        }
    });
}

async function listen() {
    if (!port.value) {
        return false;
    }

    const opened = await openBoard(port.value, (line) => note('board', line));

    if (typeof opened === 'string') {
        problem.value = opened;

        return false;
    }

    board.value = opened;
    void opened.ended.then((why) => {
        if (board.value === opened) {
            board.value = null;

            if (why) {
                problem.value = why;
            }
        }
    });

    return true;
}

async function quiet() {
    const open = board.value;
    board.value = null;
    await open?.close();
}

/** The board asked for: the browser lists the ports to choose from. */
async function choose(): Promise<boolean> {
    problem.value = '';

    if (port.value) {
        return true;
    }

    try {
        port.value = await askForPort();
    } catch (error) {
        problem.value = (error as Error).message;
    }

    return !!port.value;
}

async function openMonitor() {
    if ((await choose()) && !board.value) {
        await listen();
    }
}

async function letGo() {
    await quiet();
    port.value = null;
    note('app', 'Let go of the board.');
}

// ---- its program put on it
const flashing = ref(false);
const share = ref(0);
const stage = ref('');

async function setUp() {
    if (!(await choose())) {
        return;
    }

    flashing.value = true;
    share.value = 0;
    stage.value = 'Compiling its program on the server…';
    note('app', stage.value);

    const made = await thingCall<{
        ok: boolean;
        files?: FirmwareFile[];
        hex?: string;
        errors?: { line: number; message: string }[];
    }>(firmwareRoute(props.thing.ref_id));

    if (typeof made === 'string' || !made.ok) {
        flashing.value = false;
        problem.value =
            typeof made === 'string'
                ? made
                : `It doesn't compile: ${made.errors?.map((each) => (each.line ? `line ${each.line}: ` : '') + each.message).join('; ')}. Mend it on this tab first.`;
        stage.value = '';

        return;
    }

    // The port is the flasher's while it writes: the monitor lets go of it
    await quiet();
    stage.value = 'Writing it to the board…';
    note('app', stage.value);

    try {
        if (esp32.value) {
            await flashEsp32(port.value!, made.files ?? [], {
                onProgress: (done, total) => (share.value = done / total),
                onSay: (line) => line && note('app', line),
            });
        } else {
            await flashOverUsb(port.value!, made.hex ?? '', {
                onProgress: (_stage, done, total) =>
                    (share.value = total ? done / total : 0),
            });
        }

        share.value = 1;
        note('app', 'Written. It starts again with its new program.');
        stage.value = '';
    } catch (error) {
        problem.value = `It couldn't be written: ${(error as Error).message}. Hold its BOOT button while it starts, or unplug it and plug it in again, then try once more.`;
        stage.value = '';
    } finally {
        flashing.value = false;
    }

    await listen();
}

// ---- its Wi-Fi, to the board only
const wifiName = ref('');
const wifiPassword = ref('');
const wifiSaid = computed(() =>
    wifiName.value || wifiPassword.value
        ? wifiProblem(wifiName.value, wifiPassword.value)
        : '',
);

async function giveWifi() {
    if (!board.value || wifiProblem(wifiName.value, wifiPassword.value)) {
        return;
    }

    const line = joinLine(wifiName.value, wifiPassword.value);
    note('me', shownSent(line));
    await board.value.send(line);
    // Gone from the page once given: it is kept on the board
    wifiPassword.value = '';
}

// ---- a line sent by hand
const typed = ref('');

async function sendTyped() {
    if (!board.value || !typed.value.trim()) {
        return;
    }

    note('me', shownSent(typed.value));
    await board.value.send(typed.value);
    typed.value = '';
}

onBeforeUnmount(() => void quiet());
</script>

<template>
    <section class="grid gap-3" data-test="thing-usb">
        <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-sm font-semibold">On USB</h2>
            <span
                v-if="port"
                class="text-muted-foreground text-xs"
                data-test="thing-usb-state"
                >{{ board ? 'Connected' : 'Chosen' }}</span
            >
        </div>

        <p v-if="!usable" class="text-muted-foreground text-sm">
            This browser can’t reach a board on USB: use Chrome or Edge on a
            computer.
        </p>

        <template v-else>
            <p class="text-muted-foreground text-xs">
                Plug the board into this computer. <b>Set up</b> puts its
                program on it{{ esp32 ? ', then give it your Wi-Fi' : '' }}.
            </p>

            <div class="flex flex-wrap gap-2">
                <Button
                    v-if="canManage"
                    size="sm"
                    data-test="thing-usb-setup"
                    :disabled="flashing"
                    @click="setUp"
                >
                    <LoaderCircle v-if="flashing" class="animate-spin" />
                    <Upload v-else />
                    Set up
                </Button>
                <Button
                    v-if="!board"
                    variant="outline"
                    size="sm"
                    data-test="thing-usb-monitor"
                    :disabled="flashing"
                    @click="openMonitor"
                >
                    <Cable /> Serial monitor
                </Button>
                <Button
                    v-if="port"
                    variant="ghost"
                    size="sm"
                    data-test="thing-usb-let-go"
                    :disabled="flashing"
                    @click="letGo"
                >
                    <Unplug /> Let go
                </Button>
            </div>

            <div v-if="flashing || share > 0" class="grid gap-1">
                <div class="bg-muted h-2 overflow-hidden rounded-full">
                    <div
                        class="bg-primary h-full transition-[width]"
                        :style="{ width: `${Math.round(share * 100)}%` }"
                        data-test="thing-usb-progress"
                        :data-share="share.toFixed(2)"
                    />
                </div>
                <p class="text-muted-foreground text-xs">
                    {{ stage || `${Math.round(share * 100)}% written` }}
                </p>
            </div>

            <p
                v-if="problem"
                class="text-destructive text-sm"
                data-test="thing-usb-said"
            >
                {{ problem }}
            </p>

            <!-- Its Wi-Fi: sent to the board, kept there only -->
            <form
                v-if="esp32 && board && canManage"
                class="grid gap-2 rounded-lg border p-3"
                data-test="thing-usb-wifi"
                @submit.prevent="giveWifi"
            >
                <p class="flex items-center gap-1.5 text-sm font-medium">
                    <Wifi class="size-4" /> Its Wi-Fi
                </p>
                <div class="grid gap-2 sm:grid-cols-2">
                    <div class="grid gap-1">
                        <Label for="thing-wifi-name">Name</Label>
                        <Input
                            id="thing-wifi-name"
                            v-model="wifiName"
                            autocomplete="off"
                            data-test="thing-usb-wifi-name"
                        />
                    </div>
                    <div class="grid gap-1">
                        <Label for="thing-wifi-password">Password</Label>
                        <Input
                            id="thing-wifi-password"
                            v-model="wifiPassword"
                            type="password"
                            autocomplete="new-password"
                            data-test="thing-usb-wifi-password"
                        />
                    </div>
                </div>
                <p v-if="wifiSaid" class="text-destructive text-xs">
                    {{ wifiSaid }}
                </p>
                <div class="flex flex-wrap items-center gap-2">
                    <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        data-test="thing-usb-wifi-give"
                        :disabled="!wifiName.trim() || !!wifiSaid"
                    >
                        Give it to the board
                    </Button>
                    <span class="text-muted-foreground text-xs"
                        >Kept on the board only, never in Zyrenn.</span
                    >
                </div>
            </form>

            <!-- Its serial monitor -->
            <div v-if="port" class="grid gap-2">
                <div
                    ref="box"
                    class="bg-muted h-56 overflow-auto rounded-lg p-2 font-mono text-[11px] leading-snug"
                    data-test="thing-usb-lines"
                >
                    <div
                        v-for="line in lines"
                        :key="line.id"
                        class="break-words whitespace-pre-wrap"
                        :class="{
                            'text-primary': line.from === 'me',
                            'text-muted-foreground italic': line.from === 'app',
                        }"
                        :data-from="line.from"
                    >
                        {{ line.from === 'me' ? '› ' : '' }}{{ line.text }}
                    </div>
                </div>
                <form class="flex gap-2" @submit.prevent="sendTyped">
                    <Input
                        v-model="typed"
                        placeholder="status, read, stop, test <part>…"
                        aria-label="A line to send"
                        autocomplete="off"
                        :disabled="!board"
                        data-test="thing-usb-line"
                    />
                    <Button
                        type="submit"
                        variant="outline"
                        size="sm"
                        :disabled="!board || !typed.trim()"
                        data-test="thing-usb-send"
                    >
                        <Send /> Send
                    </Button>
                </form>
            </div>
        </template>
    </section>
</template>
