<script setup lang="ts">
import { computed, ref } from 'vue';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { onMounted } from 'vue';
import type { Material } from './materials';
import {
    MATERIALS,
    forgetMaterial,
    loadOwnMaterials,
    ownMaterials,
} from './materials';

// What a sheet is: one of the usual materials -- which says how thick it
// usually comes and its kerf, told to whoever asked -- or a name typed in.
const material = defineModel<string>({ required: true });
const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ chosen: [material: Material] }>();

onMounted(loadOwnMaterials);

const known = (name: string) =>
    [...ownMaterials.value, ...MATERIALS].find(
        (one) =>
            one.key === name.trim().toLowerCase() ||
            one.label.toLowerCase() === name.trim().toLowerCase(),
    );

const typing = ref(material.value !== '' && !known(material.value));
const choice = computed(() =>
    typing.value ? 'other' : (known(material.value)?.key ?? 'other'),
);

const choose = (key: string) => {
    const one = [...ownMaterials.value, ...MATERIALS].find(
        (m) => m.key === key,
    );

    if (one) {
        typing.value = false;
        material.value = one.key;
        emit('chosen', one);
    } else {
        typing.value = true;
        material.value = '';
    }
};
</script>

<template>
    <div class="space-y-2">
        <Select
            :model-value="choice"
            :disabled="props.disabled"
            @update:model-value="choose(String($event))"
        >
            <SelectTrigger
                class="w-full"
                aria-label="What it is"
                data-test="cad-material"
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <template v-if="ownMaterials.length">
                    <SelectLabel>Mine</SelectLabel>
                    <SelectItem
                        v-for="one in ownMaterials"
                        :key="one.key"
                        :value="one.key"
                        :data-test="`cad-material-${one.key}`"
                    >
                        {{ one.label }}
                    </SelectItem>
                    <SelectSeparator />
                </template>
                <SelectItem
                    v-for="one in MATERIALS"
                    :key="one.key"
                    :value="one.key"
                >
                    {{ one.label }}
                </SelectItem>
                <SelectSeparator />
                <SelectItem value="other">Something else</SelectItem>
            </SelectContent>
        </Select>
        <button
            v-if="known(material)?.key.startsWith('mine-') && !props.disabled"
            type="button"
            class="text-muted-foreground hover:text-destructive text-xs"
            data-test="cad-material-forget"
            @click="forgetMaterial(known(material)!.key)"
        >
            Forget “{{ known(material)!.label }}”
        </button>
        <Input
            v-if="typing"
            v-model="material"
            :disabled="props.disabled"
            placeholder="What it is: felt, cork…"
            aria-label="What it is, in words"
        />
    </div>
</template>
