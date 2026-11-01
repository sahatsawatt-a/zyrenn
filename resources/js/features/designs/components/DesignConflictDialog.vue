<script setup lang="ts">
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { DesignPlan } from '../composables/useDesign';

// Someone else saved the design since it was opened here: load theirs, or
// save this one over them. It is not closed any other way.
const props = defineProps<{ plan: DesignPlan }>();

const conflictOpen = computed({
    get: () => props.plan.conflict.value !== null,
    set: () => {},
});
</script>

<template>
    <Dialog v-model:open="conflictOpen">
        <DialogContent
            class="sm:max-w-md"
            data-test="design-conflict"
            @escape-key-down.prevent
            @pointer-down-outside.prevent
        >
            <DialogHeader>
                <DialogTitle>This design changed elsewhere</DialogTitle>
                <DialogDescription>
                    {{
                        plan.conflict.value?.edited_by
                            ? `${plan.conflict.value.edited_by} saved`
                            : 'Someone saved'
                    }}
                    changes since you opened it. Keep theirs, or save yours over
                    them?
                </DialogDescription>
            </DialogHeader>
            <DialogFooter class="gap-2">
                <Button
                    variant="outline"
                    data-test="take-theirs"
                    @click="plan.takeTheirs()"
                >
                    Load their version
                </Button>
                <Button data-test="keep-mine" @click="plan.keepMine()"
                    >Keep mine</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
