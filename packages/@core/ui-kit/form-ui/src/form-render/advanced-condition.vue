<script setup lang="ts">
import type { FormFieldSchema } from '../types';
import type { NormalizedFormFieldSchema } from './schema';

import { useSimpleLocale } from '@vben-core/composables';
import { CircleMinus } from '@vben-core/icons';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  VbenIconButton,
} from '@vben-core/shadcn-ui';
import { cn, isString } from '@vben-core/shared/utils';

import { injectRenderFormProps } from './context';
import FormField from './form-field.vue';

const props = defineProps<{
  available: Pick<FormFieldSchema, 'fieldName' | 'label'>[];
  disabled: boolean;
  removable?: boolean;
  schema: NormalizedFormFieldSchema;
}>();

const emit = defineEmits<{
  change: [previous: string, next?: string];
}>();

const { $t } = useSimpleLocale();
const form = injectRenderFormProps();

function changeField(next: unknown) {
  if (isString(next) && next && next !== props.schema.fieldName) {
    emit('change', props.schema.fieldName, next);
  }
}
</script>

<template>
  <div
    :class="
      cn(
        'flex min-w-0 items-center gap-2',
        form.compact ? 'pb-[var(--vben-form-compact-padding,0.5rem)]' : 'pb-4',
        schema.formItemClass,
      )
    "
  >
    <template v-if="removable">
      <VbenIconButton
        type="button"
        class="shrink-0 rounded-sm text-muted-foreground hover:text-destructive"
        :aria-label="$t('common.remove-condition')"
        :disabled="disabled"
        @click="emit('change', schema.fieldName)"
      >
        <CircleMinus class="size-4" />
      </VbenIconButton>
      <span class="shrink-0">{{ $t('common.condition-and') }}</span>
    </template>
    <Select
      :model-value="schema.fieldName"
      :disabled="disabled"
      @update:model-value="changeField"
    >
      <SelectTrigger
        class="w-32 shrink-0"
        :aria-label="$t('common.condition-field')"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          v-for="item in [schema, ...available]"
          :key="item.fieldName"
          :value="item.fieldName"
        >
          {{ isString(item.label) ? item.label : item.fieldName }}
        </SelectItem>
      </SelectContent>
    </Select>
    <FormField
      v-bind="schema"
      class="min-w-0 flex-1 pb-0"
      :hide-label="false"
      label-class="sr-only"
    >
      <template #default="slotProps">
        <slot v-bind="slotProps"></slot>
      </template>
    </FormField>
  </div>
</template>
