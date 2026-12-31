<script setup lang="ts">
import type { ZodType } from 'zod';

import type {
  FormCommonConfig,
  FormFieldSchema,
  FormGroupSchema,
  FormRenderProps,
  FormShape,
} from '../types';
import type { NormalizedFormFieldSchema } from './schema';

import { computed, reactive, toRaw, toRefs, unref } from 'vue';

import { useSimpleLocale } from '@vben-core/composables';
import { Button } from '@vben-core/shadcn-ui';
import { cn, isString } from '@vben-core/shared/utils';

import { injectFormProps } from '../use-form-context';
import AdvancedCondition from './advanced-condition.vue';
import { provideFormRenderProps } from './context';
import { useExpandable } from './expandable';
import FormField from './form-field.vue';
import FormGroup from './form-group.vue';
import { getBaseRules, getDefaultValueInZodStack } from './helper';
import {
  createFormFieldSchema,
  getFormFieldSchemas,
  isFormGroupSchema,
} from './schema';
import { useFormLabelWidth } from './utils';

interface NormalizedFormGroupSchema extends FormGroupSchema {
  fields: NormalizedFormFieldSchema[];
  hidden: boolean;
  key: string;
}

interface Props extends FormRenderProps {}

const props = withDefaults(
  defineProps<Props & { globalCommonConfig?: FormCommonConfig }>(),
  {
    collapsedRows: 1,
    commonConfig: () => ({}),
    globalCommonConfig: () => ({}),
    showCollapseButton: false,
    wrapperClass: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3',
  },
);

const emits = defineEmits<{
  submit: [event: any];
}>();

const { $t } = useSimpleLocale();
const [rootProps] = injectFormProps();
const api = computed(() => unref(rootProps).formApi);
const advanced = computed(() => api.value?.getAdvancedLayout());

const primary = computed(
  () => advanced.value?.primary.map((item) => normalizeFieldSchema(item)) ?? [],
);
const extra = computed(
  () => advanced.value?.extra.map((item) => normalizeFieldSchema(item)) ?? [],
);
const disabled = computed(
  () =>
    props.commonConfig?.disabled ?? props.globalCommonConfig?.disabled ?? false,
);
const extraCollapsed = computed(
  () => props.showCollapseButton && props.collapsed,
);

function changeField(previous: string, next?: string) {
  const fields = api.value?.getAdvancedFields() ?? [];
  const index = fields.indexOf(previous);
  if (index === -1 || (next && fields.includes(next))) return;
  if (next) fields[index] = next;
  else fields.splice(index, 1);
  api.value?.setAdvancedFields(fields);
}

function addField() {
  const next = advanced.value?.available[0];
  if (!api.value || !next) return;
  api.value.setAdvancedFields([
    ...api.value.getAdvancedFields(),
    next.fieldName,
  ]);
}

function getWrapperClass(gridClass?: string) {
  const cls = ['flex'];
  if (props.layout === 'inline') {
    cls.push('flex-wrap gap-x-2');
  } else {
    cls.push(props.compact ? 'gap-x-2' : 'gap-x-4', 'flex-col grid');
  }
  // 紧凑搜索表单可由容器接管行间距,独立表单保持原有字段底部留白。
  if (props.compact) {
    cls.push('gap-y-[var(--vben-form-compact-row-gap,0px)]');
  }
  return cn(...cls, gridClass);
}

const wrapperClass = computed(() => getWrapperClass(props.wrapperClass));

provideFormRenderProps(reactive({ ...toRefs(props), ...useFormLabelWidth() }));

// @ts-expect-error unused
const { isCalculated, keepFormItemIndex, wrapperRef } = useExpandable(props);

const formFieldSchemas = computed(() => {
  return getFormFieldSchemas(props.schema ?? []);
});

const shapes = computed(() => {
  const resultShapes: FormShape[] = [];
  formFieldSchemas.value.forEach((schema) => {
    const { fieldName } = schema;
    const rules = toRaw(schema.rules) as ZodType;

    const baseRules = getBaseRules(rules) as ZodType;

    resultShapes.push({
      default: getDefaultValueInZodStack(rules),
      fieldName,
      required: Boolean(rules && !isString(rules) && !rules.isOptional()),
      rules: baseRules,
    });
  });
  return resultShapes;
});

const formComponent = 'form';

const formComponentProps = computed(() => {
  return props.form
    ? {
        onSubmit: props.form.handleSubmit(() => emits('submit', undefined)),
      }
    : {
        onSubmit: (event: Event) => {
          event.preventDefault();
          emits('submit', event);
        },
      };
});

const formCollapsed = computed(() => {
  return props.collapsed && isCalculated.value;
});

function normalizeFieldSchema(schema: FormFieldSchema, hidden = false) {
  return createFormFieldSchema(schema as never, {
    commonConfig: props.commonConfig,
    globalCommonConfig: props.globalCommonConfig,
    hidden,
  });
}

const computedSchema = computed(
  (): Array<NormalizedFormFieldSchema | NormalizedFormGroupSchema> => {
    const keepIndex = keepFormItemIndex.value;
    const result: Array<NormalizedFormFieldSchema | NormalizedFormGroupSchema> =
      [];

    (props.schema ?? []).forEach((schema, index) => {
      if (
        schema.fieldName &&
        advanced.value?.candidates.has(schema.fieldName)
      ) {
        return;
      }
      const hidden =
        // 非高级搜索 & 折叠状态 & 显示折叠按钮 & 当前索引大于保留索引（分组按一个顶层项计算）
        !advanced.value &&
        props.showCollapseButton &&
        !!formCollapsed.value &&
        keepIndex
          ? keepIndex <= index
          : false;

      if (isFormGroupSchema(schema)) {
        if (schema.hide || schema.children.length === 0) {
          return;
        }
        result.push({
          ...schema,
          fields: schema.children.map((field) => normalizeFieldSchema(field)),
          hidden,
          key: schema.name ?? `group-${index}`,
        });
        return;
      }

      result.push(normalizeFieldSchema(schema, hidden));
    });

    return result;
  },
);

function isNormalizedFormGroupSchema(
  schema: NormalizedFormFieldSchema | NormalizedFormGroupSchema,
): schema is NormalizedFormGroupSchema {
  return isFormGroupSchema(schema);
}

function getGroupWrapperClass(schema: NormalizedFormGroupSchema) {
  return getWrapperClass(schema.wrapperClass ?? props.wrapperClass);
}
</script>

<template>
  <component :is="formComponent" v-bind="formComponentProps">
    <div ref="wrapperRef" :class="wrapperClass">
      <template v-if="advanced">
        <AdvancedCondition
          v-for="schema in primary"
          :key="schema.fieldName"
          :schema="schema"
          :available="advanced.available"
          :disabled="disabled"
          @change="changeField"
        >
          <template #default="slotProps">
            <slot v-bind="slotProps" :name="schema.fieldName"></slot>
          </template>
        </AdvancedCondition>
        <slot :shapes="shapes"></slot>
        <div
          v-if="extra.length > 0"
          v-show="!extraCollapsed"
          class="col-span-full basis-full border-t border-border pt-2"
        ></div>
        <AdvancedCondition
          v-for="schema in extra"
          v-show="!extraCollapsed"
          :key="schema.fieldName"
          :schema="schema"
          :available="advanced.available"
          :disabled="disabled"
          removable
          @change="changeField"
        >
          <template #default="slotProps">
            <slot v-bind="slotProps" :name="schema.fieldName"></slot>
          </template>
        </AdvancedCondition>
      </template>
      <template
        v-for="cSchema in computedSchema"
        :key="
          isNormalizedFormGroupSchema(cSchema) ? cSchema.key : cSchema.fieldName
        "
      >
        <FormGroup
          v-if="isNormalizedFormGroupSchema(cSchema)"
          :content-class="getGroupWrapperClass(cSchema)"
          :hidden="cSchema.hidden"
          :schema="cSchema"
        >
          <FormField
            v-for="fieldSchema in cSchema.fields"
            :key="fieldSchema.fieldName"
            v-bind="fieldSchema"
            :class="fieldSchema.formItemClass"
            :rules="fieldSchema.rules"
          >
            <template #default="slotProps">
              <slot v-bind="slotProps" :name="fieldSchema.fieldName"></slot>
            </template>
          </FormField>
        </FormGroup>
        <!-- <div v-if="$slots[cSchema.fieldName]" :class="cSchema.formItemClass">
          <slot :definition="cSchema" :name="cSchema.fieldName"> </slot>
        </div> -->
        <FormField
          v-else
          v-bind="cSchema"
          :class="cSchema.formItemClass"
          :rules="cSchema.rules"
        >
          <template #default="slotProps">
            <slot v-bind="slotProps" :name="cSchema.fieldName"> </slot>
          </template>
        </FormField>
      </template>
      <div
        v-if="advanced"
        v-show="!extraCollapsed"
        class="col-span-full basis-full"
      >
        <Button
          type="button"
          variant="link"
          :disabled="disabled || advanced.available.length === 0"
          @click="addField"
        >
          + {{ $t('common.add-condition') }}
        </Button>
      </div>
      <slot v-else :shapes="shapes"></slot>
    </div>
  </component>
</template>
