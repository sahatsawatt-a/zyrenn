<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, Trash2 } from '@lucide/vue';
import { computed } from 'vue';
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
import { Switch } from '@/components/ui/switch';
import { SPEEDS, total } from '@/lib/mediaEdit';
import type { EditorMedia, MediaEdit } from '@/lib/mediaEdit';
import MediaExpertFold from './MediaExpertFold.vue';
import MediaGradeControls from './MediaGradeControls.vue';
import MediaTransitionControls from './MediaTransitionControls.vue';
import { setHereAt } from './pieces';

// The video editor's Cut tool: the chosen piece -- moved earlier or later,
// taken out, its start and end typed or set to the playhead, its speed, and
// whether it is muted. Folded away until wanted: its colour and its transition.

const props = defineProps<{
    videos: Record<string, EditorMedia>;
    isVideo: boolean;
}>();
const edit = defineModel<MediaEdit>('edit', { required: true });
const chosen = defineModel<number>('chosen', { required: true });
const time = defineModel<number>('time', { required: true });

const piece = computed(() => edit.value.pieces[chosen.value] ?? null);

function removePiece() {
    if (edit.value.pieces.length > 1) {
        edit.value.pieces.splice(chosen.value, 1);
        chosen.value = Math.min(chosen.value, edit.value.pieces.length - 1);
        time.value = Math.min(time.value, total(edit.value.pieces));
    }
}

function movePiece(by: -1 | 1) {
    const to = chosen.value + by;
    const pieces = edit.value.pieces;

    if (to >= 0 && to < pieces.length) {
        [pieces[chosen.value], pieces[to]] = [pieces[to], pieces[chosen.value]];
        chosen.value = to;
    }
}

/** Where the chosen piece starts or ends, set to the playhead. */
function setHere(end: 'from' | 'to') {
    chosen.value = setHereAt(edit.value.pieces, time.value, end);
}

const durationOf = (source: string) =>
    props.videos[source]?.info.duration ?? Infinity;

/** A piece's start or end typed in: kept within its video. */
function setEnd(end: 'from' | 'to', value: string | number) {
    const one = piece.value!;
    const seconds = Number(value);

    if (Number.isFinite(seconds)) {
        one[end] =
            end === 'from'
                ? Math.max(0, Math.min(seconds, one.to - 0.1))
                : Math.min(
                      durationOf(one.source),
                      Math.max(seconds, one.from + 0.1),
                  );
    }
}
</script>

<template>
    <div class="space-y-3 text-sm" data-test="video-cut">
        <template v-if="piece">
            <div class="flex items-center gap-1">
                <span class="min-w-0 flex-1 truncate font-medium"
                    >Piece {{ chosen + 1 }} of
                    {{ edit.pieces.length }}
                    <span class="text-muted-foreground font-normal"
                        >· {{ videos[piece.source]?.name }}</span
                    ></span
                >
                <Tip text="Earlier">
                    <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Earlier"
                        :disabled="chosen === 0"
                        @click="movePiece(-1)"
                    >
                        <ArrowLeft />
                    </Button>
                </Tip>
                <Tip text="Later">
                    <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Later"
                        :disabled="chosen === edit.pieces.length - 1"
                        @click="movePiece(1)"
                    >
                        <ArrowRight />
                    </Button>
                </Tip>
                <Tip text="Take this piece out">
                    <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Take this piece out"
                        :disabled="edit.pieces.length === 1"
                        data-test="video-remove-piece"
                        @click="removePiece"
                    >
                        <Trash2 />
                    </Button>
                </Tip>
            </div>
            <div class="grid grid-cols-2 gap-2">
                <label
                    v-for="end in ['from', 'to'] as const"
                    :key="end"
                    class="space-y-1"
                >
                    <span class="text-muted-foreground text-xs"
                        >{{
                            end === 'from' ? 'Starts at' : 'Ends at'
                        }}
                        (s)</span
                    >
                    <div class="flex gap-1">
                        <Input
                            :model-value="piece[end]"
                            type="number"
                            step="0.1"
                            min="0"
                            class="h-8 min-w-0"
                            :data-test="`video-piece-${end}`"
                            @change="
                                setEnd(
                                    end,
                                    ($event.target as HTMLInputElement).value,
                                )
                            "
                        />
                        <Tip text="Set to the playhead">
                            <Button
                                size="icon-sm"
                                variant="outline"
                                class="h-8 shrink-0"
                                aria-label="Set to the playhead"
                                :data-test="`video-piece-${end}-here`"
                                @click="setHere(end)"
                            >
                                <Check />
                            </Button>
                        </Tip>
                    </div>
                </label>
            </div>
            <div class="flex items-center gap-3">
                <span class="text-muted-foreground text-xs">Speed</span>
                <Select
                    :model-value="String(piece.speed)"
                    @update:model-value="piece.speed = Number($event)"
                >
                    <SelectTrigger
                        size="sm"
                        class="w-24"
                        aria-label="Speed"
                        data-test="video-piece-speed"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="speed in SPEEDS"
                            :key="speed"
                            :value="String(speed)"
                            >{{ speed }}×</SelectItem
                        >
                    </SelectContent>
                </Select>
                <label class="ml-auto flex items-center gap-2 text-xs">
                    <Switch v-model="piece.mute" data-test="video-piece-mute" />
                    Muted
                </label>
            </div>
            <p class="text-muted-foreground text-xs">
                Split at the playhead to cut a part out, then take that piece
                out. Tap a piece on the line below to choose it.
            </p>
            <MediaExpertFold
                name="piece"
                :title="
                    isVideo
                        ? 'Expert: colour, transition'
                        : 'Expert: transition'
                "
            >
                <div class="space-y-3">
                    <MediaTransitionControls
                        v-model:edit="edit"
                        :chosen="chosen"
                        :is-video="isVideo"
                    />
                    <MediaGradeControls
                        v-if="videos[piece.source]?.info.video"
                        v-model:edit="edit"
                        :chosen="chosen"
                    />
                </div>
            </MediaExpertFold>
        </template>
    </div>
</template>
