<script setup lang="ts">
// A room's type, in its panel (#187): a room not from a type is kept as one;
// one put down from a type says which, follows it or is a copy (switched
// here), is turned and flipped, and -- following it and changed by hand --
// updates the type from itself or is put back as the type is.
import { FlipHorizontal2, RotateCw } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { Item } from '@/features/boards/model/items';
import { tagOf } from '../roomTypes';
import { useRoomTypes } from '../useRoomTypes';

const props = defineProps<{ room: Item }>();

const rooms = useRoomTypes();
const tag = computed(() => tagOf(props.room));
const type = computed(() =>
    tag.value && rooms ? rooms.typeOf(tag.value.ref) : null,
);
const changed = computed(() =>
    tag.value && rooms && type.value ? rooms.changed(tag.value.of) : false,
);
const behind = computed(
    () => !!tag.value && !!type.value && type.value.revision > tag.value.rev,
);

// Keeping one: named as the room is, unless renamed here
const name = ref(props.room.text || 'Room');
const forProject = ref(false);
watch(
    () => props.room.id,
    () => (name.value = props.room.text || 'Room'),
);

const save = () => {
    if (rooms && name.value.trim()) {
        void rooms.save(props.room.id, name.value.trim(), forProject.value);
    }
};
</script>

<template>
    <div
        v-if="rooms"
        class="room-type-panel space-y-2"
        data-test="plan-room-type-panel"
    >
        <p class="inspector-label">Room type</p>

        <!-- Not from a type: kept as one -->
        <template v-if="!tag">
            <label class="plan-row">
                <span class="plan-key">Name</span>
                <Input
                    v-model="name"
                    class="h-8 flex-1 text-xs"
                    aria-label="The room type's name"
                    data-test="plan-room-type-name"
                />
            </label>
            <label v-if="rooms.forProject()" class="plan-row">
                <span class="plan-key">For all</span>
                <Switch
                    v-model="forProject"
                    aria-label="Keep it for the whole project"
                    data-test="plan-room-type-project"
                />
            </label>
            <Button
                variant="outline"
                size="sm"
                class="w-full"
                :disabled="rooms.busy.value"
                data-test="plan-room-type-save"
                @click="save"
            >
                Save as room type
            </Button>
            <p class="plan-note">
                Its walls, doors, windows and what is in it, to put on any plan
                from Rooms. This room then follows it.
            </p>
        </template>

        <!-- Put down from a type -->
        <template v-else>
            <p class="text-xs" data-test="plan-room-type-of">
                <template v-if="type">
                    {{ tag.follow ? 'Follows' : 'A copy of' }}
                    <strong>{{ type.name }}</strong>
                </template>
                <template v-else
                    >Its type has been deleted: it is a copy.</template
                >
            </p>

            <template v-if="type">
                <label class="plan-row">
                    <span class="plan-key">Follow</span>
                    <Switch
                        :model-value="tag.follow"
                        aria-label="Follow its type"
                        data-test="plan-room-type-follow"
                        @update:model-value="
                            (on: boolean) => rooms!.setFollow(tag!.of, on)
                        "
                    />
                </label>
                <p class="plan-note">
                    {{
                        tag.follow
                            ? 'Updating the type changes this room, on every plan.'
                            : 'On its own: the type and this room no longer change each other. Following again puts it back as the type is.'
                    }}
                </p>

                <p
                    v-if="tag.follow && changed"
                    class="plan-note text-amber-700 dark:text-amber-400"
                    data-test="plan-room-type-changed"
                >
                    Changed here. Update the type to take it to every room
                    following it, or reset this room: a change left here is lost
                    when the type is next updated.
                </p>
                <div v-if="tag.follow && changed" class="flex gap-1.5">
                    <Button
                        size="sm"
                        class="flex-1"
                        :disabled="rooms.busy.value || !type.can_change"
                        data-test="plan-room-type-update"
                        @click="rooms.updateType(tag!.of)"
                    >
                        Update type
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        class="flex-1"
                        data-test="plan-room-type-reset"
                        @click="rooms.reset(tag!.of)"
                    >
                        Reset
                    </Button>
                </div>
                <Button
                    v-if="tag.follow && behind"
                    variant="outline"
                    size="sm"
                    class="w-full"
                    data-test="plan-room-type-catch-up"
                    @click="rooms.reset(tag!.of)"
                >
                    Put down as the type is now
                </Button>

                <div class="flex gap-1.5">
                    <Button
                        variant="outline"
                        size="sm"
                        class="flex-1"
                        :disabled="changed"
                        :title="
                            changed
                                ? 'Changed by hand: reset it, or update the type, to turn it'
                                : ''
                        "
                        data-test="plan-room-type-turn"
                        @click="rooms.turn(tag!.of)"
                    >
                        <RotateCw class="size-3.5" /> Turn
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        class="flex-1"
                        :disabled="changed"
                        :title="
                            changed
                                ? 'Changed by hand: reset it, or update the type, to flip it'
                                : ''
                        "
                        data-test="plan-room-type-flip"
                        @click="rooms.flip(tag!.of)"
                    >
                        <FlipHorizontal2 class="size-3.5" /> Flip
                    </Button>
                </div>
            </template>
        </template>
    </div>
</template>
