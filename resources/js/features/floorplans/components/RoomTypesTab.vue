<script setup lang="ts">
// The Rooms tab down a floor plan's left (#187): the room types to put on it
// -- one's own, and the project's on its plan -- picked, then clicked on the
// plan to put down, turned or flipped first; as rooms following their type
// or as copies on their own. Renamed and deleted from here too.
import { DoorOpen, FlipHorizontal2, RotateCw, Trash2 } from '@lucide/vue';
import { ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Input } from '@/components/ui/input';
import { lengthText } from '../model';
import type { RoomType } from '../roomTypes';
import type { RoomTypes } from '../useRoomTypes';

const props = defineProps<{ rooms: RoomTypes }>();

const managing = ref(false);
// Deleting takes a second tap on the same one
const deleting = ref<string | null>(null);

const remove = (type: RoomType) => {
    if (deleting.value !== type.ref_id) {
        deleting.value = type.ref_id;

        return;
    }

    deleting.value = null;
    void props.rooms.removeType(type);
};
</script>

<template>
    <div class="room-types" data-test="plan-room-types">
        <!-- Follow the type, or a copy on its own -->
        <div
            class="room-types-mode"
            role="radiogroup"
            aria-label="Rooms put down"
        >
            <button
                type="button"
                role="radio"
                :aria-checked="rooms.follow.value"
                :class="{ 'is-on': rooms.follow.value }"
                data-test="plan-room-follow"
                @click="rooms.follow.value = true"
            >
                Follow type
            </button>
            <button
                type="button"
                role="radio"
                :aria-checked="!rooms.follow.value"
                :class="{ 'is-on': !rooms.follow.value }"
                data-test="plan-room-copy"
                @click="rooms.follow.value = false"
            >
                Copy
            </button>
        </div>
        <p class="room-types-hint">
            {{
                rooms.follow.value
                    ? 'Rooms put down change with their type whenever it is updated.'
                    : 'Rooms put down are copies: changing one, or the type, never changes the other.'
            }}
        </p>

        <div
            v-if="rooms.armed.value"
            class="room-types-armed"
            data-test="plan-room-armed"
        >
            <p>
                Click on the plan to put “{{ rooms.armed.value.type.name }}”
                down; it stays picked for the next. Esc to stop.
            </p>
            <div class="room-types-turns">
                <Tip text="Turn a quarter">
                    <button
                        type="button"
                        aria-label="Turn a quarter"
                        data-test="plan-room-armed-turn"
                        @click="rooms.turnArmed()"
                    >
                        <RotateCw class="size-3.5" />
                    </button>
                </Tip>
                <Tip text="Flip left for right">
                    <button
                        type="button"
                        aria-label="Flip left for right"
                        data-test="plan-room-armed-flip"
                        @click="rooms.flipArmed()"
                    >
                        <FlipHorizontal2 class="size-3.5" />
                    </button>
                </Tip>
            </div>
        </div>

        <div class="room-types-head">
            <span>Room types</span>
            <button
                v-if="rooms.types.value.some((one) => one.can_change)"
                type="button"
                class="room-types-manage"
                data-test="plan-room-types-manage"
                @click="managing = !managing"
            >
                {{ managing ? 'Done' : 'Manage' }}
            </button>
        </div>

        <p
            v-if="!rooms.types.value.length"
            class="room-types-hint"
            data-test="plan-room-types-empty"
        >
            None yet. Pick a room on the plan and keep it with “Save as room
            type” in its panel, to put it on any plan.
        </p>

        <div class="room-types-list">
            <div
                v-for="type in rooms.types.value"
                :key="type.ref_id"
                class="room-type"
                :class="{
                    'is-on': rooms.armed.value?.type.ref_id === type.ref_id,
                }"
            >
                <button
                    type="button"
                    class="room-type-pick"
                    :title="`${type.name}: click, then click on the plan`"
                    :data-test="`plan-room-type-${type.ref_id}`"
                    :disabled="managing"
                    @click="rooms.arm(type)"
                >
                    <span class="room-type-picture">
                        <img v-if="type.preview" :src="type.preview" alt="" />
                        <DoorOpen v-else class="text-muted-foreground size-6" />
                    </span>
                    <span v-if="!managing" class="room-type-name">{{
                        type.name
                    }}</span>
                    <span class="room-type-size">
                        {{ lengthText(type.width) }} ×
                        {{ lengthText(type.height) }}
                        <template v-if="type.shared"> · project</template>
                    </span>
                </button>
                <div
                    v-if="managing && type.can_change"
                    class="room-type-manage"
                >
                    <Input
                        :model-value="type.name"
                        class="h-7 text-xs"
                        aria-label="The room type's name"
                        :data-test="`plan-room-type-name-${type.ref_id}`"
                        @change="
                            (event: Event) =>
                                rooms.renameType(
                                    type,
                                    (event.target as HTMLInputElement).value,
                                )
                        "
                    />
                    <Tip
                        :text="
                            deleting === type.ref_id
                                ? 'Tap again to delete: its rooms stay, as copies'
                                : 'Delete'
                        "
                    >
                        <button
                            type="button"
                            class="room-type-delete"
                            :class="{ 'is-sure': deleting === type.ref_id }"
                            aria-label="Delete the room type"
                            :data-test="`plan-room-type-delete-${type.ref_id}`"
                            @click="remove(type)"
                        >
                            <Trash2 class="size-3.5" />
                        </button>
                    </Tip>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.room-types {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-height: 0;
    overflow-y: auto;
}

.room-types-mode {
    display: inline-flex;
    padding: 2px;
    border-radius: 0.5rem;
    background-color: var(--muted);
}

.room-types-mode button {
    flex: 1;
    height: 1.625rem;
    border-radius: 0.4rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
}

.room-types-mode button.is-on {
    background-color: var(--background);
    color: var(--foreground);
    box-shadow: 0 1px 2px rgb(15 23 42 / 0.12);
}

.room-types-hint,
.room-types-armed p {
    font-size: 0.6875rem;
    line-height: 1.35;
    color: var(--muted-foreground);
}

.room-types-armed {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.375rem 0.5rem;
    border-radius: var(--radius-md);
    background-color: var(--muted);
}

.room-types-turns {
    display: flex;
    gap: 0.125rem;
}

.room-types-turns button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: var(--radius-sm);
    background-color: var(--background);
}

.room-types-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--muted-foreground);
}

.room-types-manage {
    font-size: 0.6875rem;
    font-weight: 500;
    text-transform: none;
    letter-spacing: 0;
    color: var(--primary);
}

.room-types-list {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.375rem;
}

.room-type {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.375rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
}

.room-type.is-on {
    border-color: var(--primary);
    box-shadow: 0 0 0 1px var(--primary);
}

.room-type-pick {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.25rem;
    text-align: left;
}

.room-type-picture {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 4.5rem;
    border-radius: var(--radius-sm);
    background: linear-gradient(to bottom, var(--muted), transparent);
    overflow: hidden;
}

.room-type-picture img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
}

.room-type-name {
    font-size: 0.6875rem;
    line-height: 1.25;
}

.room-type-size {
    font-size: 0.625rem;
    color: var(--muted-foreground);
    font-variant-numeric: tabular-nums;
}

.room-type-manage {
    display: flex;
    align-items: center;
    gap: 0.25rem;
}

.room-type-delete {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: var(--radius-sm);
    color: var(--muted-foreground);
}

.room-type-delete.is-sure {
    background-color: rgb(220 38 38);
    color: white;
}
</style>
