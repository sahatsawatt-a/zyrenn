<script setup lang="ts">
import {
    Check,
    Copy,
    Cpu,
    Download,
    Eye,
    KeyRound,
    LoaderCircle,
    MoreHorizontal,
    Plus,
    Save,
    Search,
    X,
} from '@lucide/vue';
import { computed, onMounted, ref, watch } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import Tip from '@/components/common/Tip.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { fetchSecret, thingCall } from '@/features/things/things';
import type {
    ArduinoLibrary,
    CompileProblem,
    Thing,
    ThingCompiled,
    ThingSecret,
    ThingSketch,
} from '@/features/things/things';
import {
    compile as compileRoute,
    renew,
    secret as secretRoute,
    sketch as sketchRoute,
} from '@/routes/things';
import { libraries as librariesRoute } from '@/routes/arduino';
import { update as updateSketch } from '@/routes/things/sketch';
import ThingUsb from './usb/ThingUsb.vue';

// A thing's Program tab (#178, #169): how its board logs in -- its ref, its
// secret on asking -- and its program: the sketch made from its parts, with
// an expert's own code between its "your own" marks (kept when the parts
// change), or a sketch of their own; kept, compiled on the server for its
// board, its problems marked by line, and taken away with its secret in;
// and its board on USB (#170), set up from here.

const props = defineProps<{
    thing: Thing;
    canManage: boolean;
}>();

// ----------------------------------------------------------- Logging in
const shown = ref<ThingSecret | null>(null);
const asking = ref(false);
const said = ref('');
const renewing = ref(false);

async function reveal() {
    asking.value = true;
    said.value = '';

    const got = await fetchSecret(secretRoute(props.thing.ref_id));

    asking.value = false;

    if (typeof got === 'string') {
        said.value = got;

        return;
    }

    shown.value = got;
}

async function newSecret() {
    asking.value = true;

    const got = await fetchSecret(renew(props.thing.ref_id));

    asking.value = false;
    renewing.value = false;

    if (typeof got === 'string') {
        said.value = got;
    } else {
        shown.value = got;
    }
}

const copied = ref<string | null>(null);

async function copy(what: string, text: string) {
    await navigator.clipboard.writeText(text);
    copied.value = what;
    setTimeout(() => copied.value === what && (copied.value = null), 1500);
}

// ----------------------------------------------------------- Its program
const program = ref<ThingSketch | null>(null);
const draft = ref('');
const keeping = ref(false);
const compiling = ref(false);
const problem = ref('');
// Kept with a change outside its own places: asked whether it is theirs now
const outside = ref(false);
const compiled = ref<ThingCompiled | null>(null);

const changed = computed(
    () =>
        !!program.value &&
        draft.value.trimEnd() !== program.value.sketch.trimEnd(),
);
const problems = computed<CompileProblem[]>(() => compiled.value?.errors ?? []);
const warnings = computed<CompileProblem[]>(
    () => compiled.value?.warnings ?? [],
);
const marks = computed(() =>
    problems.value.map((each) => each.line).filter((line) => line > 0),
);

function take(got: ThingSketch) {
    program.value = got;
    draft.value = got.sketch;
}

async function load() {
    const got = await thingCall<ThingSketch>(sketchRoute(props.thing.ref_id));

    if (typeof got === 'string') {
        problem.value = got;
    } else {
        take(got);
    }
}

onMounted(load);

// Its parts changed (Wired to it): made again, unless it is being edited
watch(
    () => JSON.stringify([props.thing.parts, props.thing.settings]),
    () => !changed.value && load(),
);

async function keep(body: Record<string, unknown>) {
    keeping.value = true;
    problem.value = '';

    const got = await thingCall<ThingSketch>(
        updateSketch(props.thing.ref_id),
        body,
    );

    keeping.value = false;

    if (typeof got === 'string') {
        problem.value = got;
        outside.value = got.includes('outside your own places');

        return;
    }

    outside.value = false;
    compiled.value = null;
    take(got);
}

async function compile() {
    compiling.value = true;
    problem.value = '';
    compiled.value = null;

    const got = await thingCall<ThingCompiled>(
        compileRoute(props.thing.ref_id),
        { sketch: draft.value },
    );

    compiling.value = false;

    if (typeof got === 'string') {
        problem.value = got;
    } else {
        compiled.value = got;
    }
}

// ---- Libraries beyond the compiler's own, from the Arduino library list
const adding = ref(false);
const words = ref('');
const looking = ref(false);
const found = ref<ArduinoLibrary[] | null>(null);
const lookSaid = ref('');

async function look() {
    if (words.value.trim().length < 2) {
        return;
    }

    looking.value = true;
    lookSaid.value = '';

    const got = await thingCall<{ libraries: ArduinoLibrary[] }>(
        librariesRoute({ query: { q: words.value.trim() } }),
    );

    looking.value = false;

    if (typeof got === 'string') {
        lookSaid.value = got;
    } else {
        found.value = got.libraries;
    }
}

async function useLibrary(name: string) {
    adding.value = false;
    await keep({ libraries: [...(program.value?.libraries ?? []), name] });
}

function dropLibrary(name: string) {
    keep({
        libraries: (program.value?.libraries ?? []).filter(
            (each) => each !== name,
        ),
    });
}

const size = (bytes: number | null | undefined) =>
    bytes == null
        ? '?'
        : bytes >= 1_000_000
          ? `${(bytes / 1_000_000).toFixed(2)} MB`
          : `${Math.round(bytes / 1000)} KB`;

// Taken away for the Arduino IDE: as kept, its secret filled in
async function download() {
    const got = await fetchSecret(secretRoute(props.thing.ref_id));

    if (typeof got === 'string') {
        problem.value = got;

        return;
    }

    shown.value = got;

    const name = props.thing.name.replace(/[^A-Za-z0-9]+/g, '_') || 'thing';
    const anchor = document.createElement('a');

    anchor.href = URL.createObjectURL(
        new Blob([got.sketch], { type: 'text/plain' }),
    );
    anchor.download = `${name}.ino`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
}

watch(
    () => props.thing.ref_id,
    () => {
        shown.value = null;
        compiled.value = null;
        load();
    },
);
</script>

<template>
    <div class="grid gap-6">
        <!-- How it logs in -->
        <section class="grid gap-3">
            <div class="flex items-center gap-2">
                <Label class="w-14 shrink-0">Ref</Label>
                <code
                    class="bg-muted min-w-0 flex-1 truncate rounded px-2 py-1 text-sm"
                    data-test="thing-ref"
                    >{{ thing.ref_id }}</code
                >
                <Tip text="Copy the ref">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Copy the ref"
                        @click="copy('ref', thing.ref_id)"
                    >
                        <Check v-if="copied === 'ref'" />
                        <Copy v-else />
                    </Button>
                </Tip>
            </div>
            <div v-if="canManage" class="flex items-center gap-2">
                <Label class="w-14 shrink-0">Secret</Label>
                <code
                    class="bg-muted min-w-0 flex-1 truncate rounded px-2 py-1 text-sm"
                    data-test="thing-secret"
                    >{{ shown ? shown.secret : '••••••••••••' }}</code
                >
                <Tip v-if="!shown" text="Show the secret">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Show the secret"
                        data-test="thing-reveal"
                        :disabled="asking"
                        @click="reveal()"
                    >
                        <LoaderCircle v-if="asking" class="animate-spin" />
                        <Eye v-else />
                    </Button>
                </Tip>
                <Tip v-else text="Copy the secret">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Copy the secret"
                        @click="copy('secret', shown.secret)"
                    >
                        <Check v-if="copied === 'secret'" />
                        <Copy v-else />
                    </Button>
                </Tip>
                <Tip text="Make a new secret">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Make a new secret"
                        @click="renewing = true"
                    >
                        <KeyRound />
                    </Button>
                </Tip>
            </div>
            <p v-if="said" class="text-destructive text-sm">
                {{ said }}
            </p>
        </section>

        <!-- Its program -->
        <section class="grid gap-3" data-test="thing-sketch">
            <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-sm font-semibold">Its program</h2>
                <Badge
                    v-if="program"
                    variant="secondary"
                    data-test="thing-sketch-kind"
                    >{{
                        program.made ? 'Made from its parts' : 'Your own'
                    }}</Badge
                >
                <div class="ml-auto flex items-center gap-1">
                    <Tip text="Copy it">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Copy it"
                            :disabled="!program"
                            @click="copy('sketch', draft)"
                        >
                            <Check v-if="copied === 'sketch'" />
                            <Copy v-else />
                        </Button>
                    </Tip>
                    <Tip
                        v-if="canManage"
                        :text="
                            changed
                                ? 'Keep it first'
                                : 'Download .ino, its secret filled in'
                        "
                    >
                        <span>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Download .ino"
                                data-test="thing-sketch-download"
                                :disabled="!program || changed"
                                @click="download"
                            >
                                <Download />
                            </Button>
                        </span>
                    </Tip>
                    <!-- The Tip goes round the whole menu, not its trigger -->
                    <Tip v-if="canManage && program" text="More">
                        <span>
                            <DropdownMenu>
                                <DropdownMenuTrigger as-child>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="More"
                                        data-test="thing-sketch-more"
                                    >
                                        <MoreHorizontal />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                        v-if="program.made"
                                        data-test="thing-sketch-as-own"
                                        @select="
                                            keep({
                                                sketch: draft,
                                                as_own: true,
                                            })
                                        "
                                    >
                                        Make it my own sketch
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        v-else
                                        data-test="thing-sketch-made"
                                        @select="keep({ whole: null })"
                                    >
                                        Back to made from its parts
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </span>
                    </Tip>
                </div>
            </div>

            <p v-if="program" class="text-muted-foreground text-xs">
                <template v-if="program.made">
                    Your own code goes between the “your own” marks: it is kept
                    when its parts change.
                </template>
                <template v-else>
                    Yours, kept as it is when its parts change.
                </template>
                {{
                    program.board === 'esp32'
                        ? `It finds the server at ${program.network}.`
                        : 'An Uno talks over USB.'
                }}
            </p>

            <div
                v-if="program && (canManage || program.libraries.length)"
                class="flex flex-wrap items-center gap-1.5"
                data-test="thing-sketch-libraries"
            >
                <span class="text-muted-foreground text-xs">Libraries</span>
                <Badge
                    v-for="name in program.libraries"
                    :key="name"
                    variant="outline"
                    class="gap-1"
                    data-test="thing-sketch-library"
                    >{{ name
                    }}<button
                        v-if="canManage"
                        type="button"
                        class="hover:text-destructive"
                        :aria-label="`Take ${name} off`"
                        @click="dropLibrary(name)"
                    >
                        <X class="size-3" /></button
                ></Badge>
                <Button
                    v-if="canManage"
                    variant="ghost"
                    size="sm"
                    class="h-6 px-2 text-xs"
                    data-test="thing-sketch-library-add"
                    @click="((adding = true), (found = null), (words = ''))"
                >
                    <Plus class="size-3" /> Add a library
                </Button>
            </div>

            <CodeEditor
                v-if="program"
                v-model="draft"
                language="arduino"
                label="Its program"
                :readonly="!canManage"
                :height="420"
                :marks="marks"
                data-test="thing-sketch-text"
            />
            <p v-else-if="!problem" class="text-muted-foreground text-sm">
                <LoaderCircle class="inline size-4 animate-spin" />
            </p>

            <ul
                v-if="problems.length"
                class="space-y-1 text-sm text-red-600"
                data-test="thing-sketch-problems"
            >
                <li
                    v-for="each in problems"
                    :key="each.line + each.message"
                    class="break-words whitespace-pre-wrap"
                >
                    {{ each.line ? `Line ${each.line}: ` : ''
                    }}{{ each.message }}
                </li>
            </ul>
            <ul
                v-if="warnings.length"
                class="space-y-1 text-sm text-amber-600"
                data-test="thing-sketch-warnings"
            >
                <li
                    v-for="each in warnings"
                    :key="'w' + each.line + each.message"
                    class="break-words whitespace-pre-wrap"
                >
                    {{ each.line ? `Line ${each.line}: ` : ''
                    }}{{ each.message }}
                </li>
            </ul>
            <p
                v-if="compiled?.ok"
                class="text-sm text-emerald-600"
                data-test="thing-sketch-compiled"
            >
                It compiles for
                {{ compiled.board === 'uno' ? 'an Uno' : 'an ESP32' }}:
                {{ size(compiled.flash) }} of program, {{ size(compiled.ram) }}
                of memory.
            </p>
            <div
                v-if="problem"
                class="text-destructive grid gap-2 text-sm"
                data-test="thing-sketch-said"
            >
                <p>{{ problem }}</p>
                <div v-if="outside">
                    <Button
                        variant="outline"
                        size="sm"
                        data-test="thing-sketch-keep-own"
                        @click="keep({ sketch: draft, as_own: true })"
                    >
                        Keep it as my own sketch
                    </Button>
                </div>
            </div>

            <div v-if="canManage && program" class="flex flex-wrap gap-2">
                <Button
                    size="sm"
                    data-test="thing-sketch-keep"
                    :disabled="!changed || keeping"
                    @click="keep({ sketch: draft })"
                >
                    <LoaderCircle v-if="keeping" class="animate-spin" />
                    <Save v-else />
                    Keep
                </Button>
                <Tip
                    :text="
                        program.compiler
                            ? 'Compile it on the server for its board'
                            : 'No Arduino compiler on this machine'
                    "
                >
                    <span>
                        <Button
                            variant="outline"
                            size="sm"
                            data-test="thing-sketch-compile"
                            :disabled="compiling || !program.compiler"
                            @click="compile"
                        >
                            <LoaderCircle
                                v-if="compiling"
                                class="animate-spin"
                            />
                            <Cpu v-else />
                            {{ compiling ? 'Compiling…' : 'Compile' }}
                        </Button>
                    </span>
                </Tip>
            </div>
        </section>

        <!-- Its board on USB: its program put on it, its Wi-Fi, a serial monitor (#170) -->
        <ThingUsb :thing="thing" :can-manage="canManage" />
    </div>

    <Dialog v-model:open="adding">
        <DialogContent class="sm:max-w-lg" data-test="thing-library-dialog">
            <DialogHeader>
                <DialogTitle>Add a library</DialogTitle>
                <DialogDescription>
                    From the Arduino library list. It is installed on the server
                    when the sketch compiles; #include it in your own code.
                </DialogDescription>
            </DialogHeader>
            <form class="flex gap-2" @submit.prevent="look">
                <Input
                    v-model="words"
                    placeholder="ssd1306, bme280, neopixel…"
                    aria-label="Look for a library"
                    data-test="thing-library-words"
                />
                <Button
                    type="submit"
                    variant="outline"
                    :disabled="looking || words.trim().length < 2"
                    data-test="thing-library-look"
                >
                    <LoaderCircle v-if="looking" class="animate-spin" />
                    <Search v-else />
                    Look
                </Button>
            </form>
            <p v-if="lookSaid" class="text-destructive text-sm">
                {{ lookSaid }}
            </p>
            <p
                v-else-if="found && !found.length"
                class="text-muted-foreground text-sm"
            >
                Nothing by those words.
            </p>
            <ul v-if="found?.length" class="grid max-h-80 gap-1 overflow-auto">
                <li
                    v-for="each in found"
                    :key="each.name"
                    class="hover:bg-muted flex items-start gap-2 rounded-md p-2"
                    data-test="thing-library-found"
                    :data-name="each.name"
                >
                    <div class="min-w-0 flex-1">
                        <p class="text-sm font-medium">
                            {{ each.name }}
                            <span class="text-muted-foreground text-xs">{{
                                each.version
                            }}</span>
                        </p>
                        <p class="text-muted-foreground line-clamp-2 text-xs">
                            {{ each.sentence }}
                        </p>
                    </div>
                    <Button
                        size="sm"
                        variant="outline"
                        :disabled="program?.libraries.includes(each.name)"
                        @click="useLibrary(each.name)"
                        >Add</Button
                    >
                </li>
            </ul>
        </DialogContent>
    </Dialog>

    <Dialog v-model:open="renewing">
        <DialogContent class="sm:max-w-md">
            <DialogHeader>
                <DialogTitle>Make a new secret?</DialogTitle>
                <DialogDescription>
                    The board can't log in with the old one any more: it needs
                    its sketch again with the new one.
                </DialogDescription>
            </DialogHeader>
            <DialogFooter>
                <Button variant="secondary" @click="renewing = false"
                    >Cancel</Button
                >
                <Button
                    :disabled="asking"
                    data-test="thing-renew"
                    @click="newSecret"
                    >Make a new one</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
