import type {
  BaseFormComponentType,
  FieldMappingTime,
  FormSchema,
  FormValues,
  VbenFormProps,
} from './types';

import { computed, shallowRef } from 'vue';

import { cloneDeep, isEqual } from '@vben-core/shared/utils';

import {
  deleteValueByFieldName,
  getValueByFieldName,
  resolveFieldNamePath,
} from './field-name';
import {
  isFormGroupSchema,
  removeFormSchemaByFields,
} from './form-render/schema';

type Mode = VbenFormProps['advancedMode'];
type Schema = FormSchema<BaseFormComponentType, Record<string, any>, any>;
type Candidate = Exclude<Schema, { type: 'group' }>;

function isCandidate(item: Schema): item is Candidate {
  return (
    !isFormGroupSchema(item) &&
    !item.hide &&
    (!item.dependencies || item.dependencies.advancedSelectable === true) &&
    item.dependencies?.if !== false &&
    item.dependencies?.show !== false
  );
}

function resolveConfig(schema: Schema[], mode: Mode) {
  if (!mode || (typeof mode === 'object' && mode.enabled === false)) {
    return null;
  }
  const defaults = typeof mode === 'object' ? mode.defaultFields : undefined;
  const candidates = new Map<string, Candidate>();
  for (const item of schema) {
    if (isCandidate(item)) candidates.set(item.fieldName, item);
  }
  const names = [...candidates.keys()];
  const count =
    typeof defaults === 'number' && Number.isFinite(defaults)
      ? Math.max(0, Math.floor(defaults))
      : 2;
  const primary = new Set(
    Array.isArray(defaults)
      ? defaults.filter((name) => candidates.has(name))
      : names.slice(0, count),
  );
  const next = names.find((name) => !primary.has(name));
  return {
    candidates,
    defaults,
    initial: next === undefined ? [...primary] : [...primary, next],
    primaryCount: primary.size,
  };
}

/** null 跟随 schema 默认选择，[] 保留用户显式清空的状态。 */
export function useAdvancedMode() {
  const config = shallowRef<ReturnType<typeof resolveConfig>>(null);
  const selection = shallowRef<null | string[]>(null);
  const fields = computed(() => selection.value ?? config.value?.initial ?? []);
  const layout = computed(() => {
    const current = config.value;
    if (!current) return null;
    const { candidates, primaryCount } = current;
    const active = new Set(fields.value);
    const selected = fields.value.flatMap((name) => candidates.get(name) ?? []);
    const available = [...candidates.values()].filter(
      (item) => !active.has(item.fieldName),
    );
    const excluded = new Set(available.map((item) => item.fieldName));
    return {
      available,
      candidates,
      excluded,
      primary: selected.slice(0, primaryCount),
      extra: selected.slice(primaryCount),
    };
  });

  function sync(schema: Schema[], mode: Mode) {
    const previous = config.value;
    const current = resolveConfig(schema, mode);
    config.value = current;
    if (!current || !isEqual(previous?.defaults, current.defaults)) {
      selection.value = null;
    } else if (selection.value && selection.value.length > 0) {
      const retained = selection.value.filter((name) =>
        current.candidates.has(name),
      );
      selection.value = retained.length > 0 ? retained : null;
    }
  }

  function select(names: string[]) {
    const current = config.value;
    if (!current) return [];
    const next = new Set(names.filter((name) => current.candidates.has(name)));
    const removed = fields.value.filter((name) => !next.has(name));
    selection.value = [...next];
    return removed.flatMap((name) => current.candidates.get(name) ?? []);
  }

  function activate(values: FormValues) {
    const additions = layout.value?.available.filter(
      ({ fieldName }) => getValueByFieldName(values, fieldName) !== undefined,
    );
    if (!additions?.length) return false;
    selection.value = [
      ...fields.value,
      ...additions.map((item) => item.fieldName),
    ];
    return true;
  }

  function reset(values?: FormValues) {
    selection.value = null;
    if (values) activate(values);
  }

  function isExcluded(field: string) {
    const excluded = layout.value?.excluded;
    if (!excluded) return false;
    if (excluded.has(field)) return true;
    for (const name of excluded) {
      if (isChildField(name, field)) return true;
    }
    return false;
  }

  function prepareSubmitValues<TSchema extends Schema>(
    rawValues: Readonly<FormValues>,
    schema: TSchema[],
    fieldMappingTime?: FieldMappingTime,
  ) {
    const excluded = layout.value?.excluded;
    if (!excluded?.size) return { values: rawValues, schema, fieldMappingTime };

    const values = { ...rawValues };
    for (const field of excluded) {
      const [root, child] = resolveFieldNamePath(field).pathSegments;
      if (!root || !Object.hasOwn(values, root)) continue;
      // 删除嵌套字段前，只复制仍与原始表单共享的分支。
      if (child && values[root] === rawValues[root]) {
        values[root] = cloneDeep(values[root]);
      }
      deleteValueByFieldName(values, field);
    }

    return {
      values,
      schema: removeFormSchemaByFields(schema, [...excluded]),
      fieldMappingTime: fieldMappingTime?.filter(
        ([field]) => !excluded.has(field),
      ),
    };
  }

  return {
    activate,
    fields,
    isExcluded,
    layout,
    prepareSubmitValues,
    reset,
    select,
    sync,
  };
}

export function isChildField(parent: string, field: string) {
  return field.startsWith(`${parent}.`) || field.startsWith(`${parent}[`);
}

export function hasQueryContent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some((item) => hasQueryContent(item));
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}
