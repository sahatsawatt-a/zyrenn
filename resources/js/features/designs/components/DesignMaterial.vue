<script setup lang="ts">
import { Weight } from '@lucide/vue';
import NumberField from '@/components/common/NumberField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import {
    MATERIALS,
    WALLS,
    useDesignMaterial,
} from '../composables/useDesignMaterial';

// What the weight under the preview is worked out for.
const { chosen } = useDesignMaterial();

const OPTIONS = MATERIALS.map((one) => ({
    value: one.id as string,
    label: `${one.label} (${one.density} g/cm³)`,
}));
</script>

<template>
    <!-- The tip goes round the whole of it: between a popover and its trigger
         it would take the popover's anchor -->
    <Tip text="Material and infill, for the weight">
        <span class="inline-flex">
            <Popover>
                <PopoverTrigger as-child>
                    <Button
                        variant="secondary"
                        size="icon-sm"
                        aria-label="Material and infill"
                        data-test="design-material"
                    >
                        <Weight />
                    </Button>
                </PopoverTrigger>
                <PopoverContent class="grid w-64 gap-3" align="end">
                    <label class="grid gap-1 text-xs font-medium">
                        Material
                        <TicketPick
                            v-model="chosen.id"
                            compact
                            label="Material"
                            data-test="design-material-pick"
                            :options="OPTIONS"
                        />
                    </label>
                    <label class="grid gap-1 text-xs font-medium">
                        Infill
                        <NumberField
                            v-model="chosen.infill"
                            label="Infill"
                            :min="1"
                            :max="100"
                            unit="%"
                            compact
                            data-test="design-infill"
                        />
                    </label>
                    <label class="grid gap-1 text-xs font-medium">
                        Solid walls
                        <NumberField
                            :model-value="chosen.walls ?? WALLS"
                            label="Solid walls"
                            :min="0"
                            :max="5"
                            :step="0.1"
                            unit="mm"
                            compact
                            data-test="design-walls"
                            @update:model-value="
                                (mm: number | null) =>
                                    (chosen = { ...chosen, walls: mm ?? WALLS })
                            "
                        />
                    </label>
                    <p class="text-muted-foreground text-xs">
                        The outside is printed solid to this thickness (walls,
                        top and bottom: about your perimeters × line width), the
                        inside to the infill.
                    </p>
                </PopoverContent>
            </Popover>
        </span>
    </Tip>
</template>
