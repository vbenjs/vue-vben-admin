import type { VueWrapper } from '@vue/test-utils';

import type {
  FormFieldSchema,
  FormItemDependencies,
  VbenFormProps,
} from '../src/types';

import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

import { CircleMinus } from '@vben-core/icons';
import { VbenExpandableArrow } from '@vben-core/shadcn-ui';

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { hasQueryContent, useAdvancedMode } from '../src/advanced-mode';
import { setupVbenForm } from '../src/config';
import { useVbenForm } from '../src/use-vben-form';

const wrappers: VueWrapper[] = [];
const TestInput = defineComponent({
  inheritAttrs: false,
  emits: ['update:modelValue'],
  setup(_props, { attrs, emit }) {
    return () =>
      h('input', {
        ...attrs,
        onInput: (event: Event) =>
          emit('update:modelValue', (event.target as HTMLInputElement).value),
        value: attrs.modelValue ?? '',
      });
  },
});
beforeAll(() => setupVbenForm({ config: {} }));
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  vi.useRealTimers();
});

function addButton(wrapper: VueWrapper) {
  const button = wrapper
    .findAll('button')
    .find((item) => /Add condition|添加条件/.test(item.text()));
  if (!button) throw new Error('Add condition button is missing');
  return button;
}

function removeButton(wrapper: VueWrapper) {
  return wrapper.get(
    'button[aria-label="删除条件"],button[aria-label="Remove condition"]',
  );
}

async function createForm(options: VbenFormProps = {}) {
  const [Form, api] = useVbenForm({
    advancedMode: true,
    schema: [
      {
        component: TestInput,
        defaultValue: 'fixed',
        fieldName: 'tenant',
        hide: true,
      },
      {
        component: TestInput,
        defaultValue: 'first',
        fieldName: 'name',
        label: 'Name',
      },
      { component: TestInput, fieldName: 'enabled', label: 'Enabled' },
      { component: TestInput, fieldName: 'tags', label: 'Tags' },
      {
        component: TestInput,
        fieldName: 'extra',
        label: 'Extra',
        rules: z.string().min(1),
      },
    ],
    ...options,
  });
  const wrapper = mount(Form);
  wrappers.push(wrapper);
  await flushPromises();
  return { api, wrapper };
}

describe('advanced search forms', () => {
  it('selects two default fields and one extra without modifying schema', async () => {
    const { api, wrapper } = await createForm();
    expect(api.getAdvancedFields()).toEqual(['name', 'enabled', 'tags']);
    expect(api.state?.schema).toHaveLength(5);
    expect(wrapper.findAll('input')).toHaveLength(3);
    await expect(api.validate()).resolves.toMatchObject({ valid: true });
    expect(await api.getValues()).toEqual({ tenant: 'fixed', name: 'first' });
  });

  it('removes values and errors before validating the next selection', async () => {
    const { api } = await createForm();
    await api.setFieldValue('extra', '');
    await expect(api.validate()).resolves.toMatchObject({ valid: false });
    api.setAdvancedFields(['tags']);
    await expect(api.validate()).resolves.toMatchObject({ valid: true });
    expect(await api.getValues()).toEqual({ tenant: 'fixed' });
    expect(api.getLatestSubmissionValues()).toEqual({
      tenant: 'fixed',
      name: 'first',
    });
  });

  it('uses the global empty value unless the removed field overrides it', async () => {
    setupVbenForm({ config: { emptyStateValue: null } });
    try {
      const { api } = await createForm({
        schema: [
          { component: TestInput, defaultValue: 'A', fieldName: 'a' },
          {
            component: TestInput,
            defaultValue: 'B',
            emptyStateValue: undefined,
            fieldName: 'b',
          },
        ],
      });
      api.setAdvancedFields([]);
      expect(await api.getRawValues()).toStrictEqual({ a: null, b: undefined });
      expect(await api.getValues()).toEqual({});
    } finally {
      setupVbenForm({ config: {} });
    }
  });

  it('preserves a form-level null empty value on removal', async () => {
    const { api } = await createForm({
      commonConfig: { emptyStateValue: null },
    });
    api.setAdvancedFields(['enabled', 'tags']);
    expect(await api.getRawValues()).toHaveProperty('name', null);
  });

  it('activates programmatic values including zero and false', async () => {
    const { api } = await createForm();
    api.setAdvancedFields([]);
    await api.setValues({ enabled: false, extra: 'ok', unknown: 1 });
    await api.setFieldValue('tags', 0);
    expect(api.getAdvancedFields()).toEqual(['enabled', 'extra', 'tags']);
    expect(await api.getValues()).toEqual({
      tenant: 'fixed',
      enabled: false,
      extra: 'ok',
      tags: 0,
    });
  });

  it('filters nested and literal paths before codec encoding, preserving raw values', async () => {
    const encode = vi.fn((values) => ({ query: values }));
    const { api } = await createForm({
      advancedMode: { defaultFields: 0 },
      codec: { decode: (values) => values.query, encode },
      schema: [
        { component: TestInput, fieldName: 'filters.name', defaultValue: 'n' },
        { component: TestInput, fieldName: 'filters.status' },
        { component: TestInput, fieldName: '[raw.key]' },
      ],
    });
    expect(await api.getValues()).toEqual({
      query: { filters: { name: 'n' } },
    });
    const raw = { filters: { name: 'n', status: 0 }, 'raw.key': 'literal' };
    expect(api.formatValues(raw)).toEqual({
      query: { filters: { name: 'n' } },
    });
    expect(raw.filters.status).toBe(0);
    expect(raw['raw.key']).toBe('literal');
    api.setAdvancedFields(['filters.name', 'filters.status', '[raw.key]']);
    expect(api.formatValues(raw)).toEqual({ query: raw });
    api.setAdvancedFields([]);
    await api.setFieldValue('filters', { name: 'new' });
    expect(api.getAdvancedFields()).toEqual(['filters.name']);
    expect(await api.getValues()).toEqual({
      query: { filters: { name: 'new' } },
    });
  });

  it('does not call inactive legacy formatters or emit mapped parameters', async () => {
    const format = vi.fn(() => 'unexpected');
    const { api } = await createForm({
      advancedMode: { defaultFields: 0 },
      fieldMappingTime: [['period', ['start', 'end'], null]],
      schema: [
        { component: TestInput, fieldName: 'name' },
        {
          component: TestInput,
          fieldName: 'period',
          defaultValue: [1, 2],
          valueFormat: format,
        },
      ],
    });
    expect(await api.getValues()).toEqual({});
    expect(format).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'validates a newly mounted condition with filterFields=%s',
    async (filterFields) => {
      const { api } = await createForm();
      await api.setValues({ extra: '' }, filterFields, true);
      expect(api.form.errors.extra).toBeTruthy();
    },
  );

  it.each(['setFieldValue', 'setValues'])(
    'validates and submits once when %s activates a field with zero debounce',
    async (method) => {
      const handleSubmit = vi.fn();
      const { api } = await createForm({
        advancedMode: { defaultFields: 0 },
        changeDebouncedTime: 0,
        handleSubmit,
        schema: [
          { component: TestInput, fieldName: 'a' },
          { component: TestInput, fieldName: 'b' },
        ],
        submitOnChange: true,
      });
      vi.useFakeTimers();
      const validate = vi.spyOn(api, 'validate');
      await (method === 'setFieldValue'
        ? api.setFieldValue('b', 'value')
        : api.setValues({ b: 'value' }));
      await vi.runAllTimersAsync();
      expect(validate).toHaveBeenCalledOnce();
      expect(handleSubmit).toHaveBeenCalledExactlyOnceWith(
        { b: 'value' },
        { b: 'value' },
      );
    },
  );

  it('submits a newly selected default value once, ignoring layout changes', async () => {
    const handleSubmit = vi.fn();
    const { api, wrapper } = await createForm({
      advancedMode: { defaultFields: 0 },
      handleSubmit,
      schema: [
        { component: TestInput, fieldName: 'a' },
        { component: TestInput, fieldName: 'b', defaultValue: 0 },
      ],
      submitOnChange: true,
    });
    vi.useFakeTimers();
    await addButton(wrapper).trigger('click');
    await vi.advanceTimersByTimeAsync(400);
    expect(handleSubmit).toHaveBeenCalledExactlyOnceWith({ b: 0 }, { b: 0 });
    api.setState({ collapsed: true });
    api.setAdvancedFields(['a', 'b']);
    await vi.advanceTimersByTimeAsync(400);
    expect(handleSubmit).toHaveBeenCalledOnce();
    api.setAdvancedFields(['a']);
    await vi.advanceTimersByTimeAsync(400);
    expect(handleSubmit).toHaveBeenCalledTimes(2);
    expect(handleSubmit).toHaveBeenLastCalledWith({}, { b: undefined });
  });

  it('keeps the action slot mounted when the first extra field changes', async () => {
    const [Form, api] = useVbenForm({
      advancedMode: true,
      schema: ['a', 'b', 'c', 'd'].map((fieldName) => ({
        component: TestInput,
        fieldName,
      })),
    });
    const wrapper = mount(Form, {
      slots: { default: () => h('input', { id: 'action' }) },
    });
    wrappers.push(wrapper);
    const original = wrapper.get('#action').element;
    for (const fields of [
      ['a', 'b', 'd'],
      ['a', 'b'],
      ['a', 'b', 'c'],
    ]) {
      api.setAdvancedFields(fields);
      await flushPromises();
      expect(wrapper.get('#action').element).toBe(original);
    }
  });

  it('merges pending changes and submits the restored defaults once', async () => {
    const handleSubmit = vi.fn();
    const { api } = await createForm({ submitOnChange: true, handleSubmit });
    vi.useFakeTimers();
    api.setAdvancedFields(['name']);
    await api.setFieldValue('name', 'changed');
    await vi.advanceTimersByTimeAsync(100);
    await api.reset();
    await vi.advanceTimersByTimeAsync(250);
    expect(handleSubmit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    const values = { tenant: 'fixed', name: 'first' };
    expect(handleSubmit).toHaveBeenCalledExactlyOnceWith(values, {
      ...values,
      extra: '',
    });
    expect(api.getAdvancedFields()).toEqual(['name', 'enabled', 'tags']);
  });

  it.each([0, 300])(
    'submits a selection-only reset once with a %d ms debounce',
    async (changeDebouncedTime) => {
      const handleSubmit = vi.fn();
      const { api } = await createForm({
        changeDebouncedTime,
        handleSubmit,
        submitOnChange: true,
      });
      vi.useFakeTimers();
      api.setAdvancedFields(['name']);
      await vi.advanceTimersByTimeAsync(400);
      handleSubmit.mockClear();
      const before = await api.getValues();
      await api.reset();
      expect(await api.getValues()).toEqual(before);
      await vi.advanceTimersByTimeAsync(400);
      expect(handleSubmit).toHaveBeenCalledOnce();
      await api.reset();
      await vi.advanceTimersByTimeAsync(400);
      expect(handleSubmit).toHaveBeenCalledOnce();
    },
  );

  it('keeps a pending submit when a standalone reset changes nothing', async () => {
    const handleSubmit = vi.fn();
    const { api } = await createForm({ submitOnChange: true, handleSubmit });
    vi.useFakeTimers();
    api.setAdvancedFields(['name']);
    await flushPromises();
    api.setAdvancedFields(['name', 'enabled', 'tags']);
    await flushPromises();
    await api.reset();
    await vi.advanceTimersByTimeAsync(400);
    expect(handleSubmit).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    'validates reset values before auto-submit with advancedMode=%s',
    async (advancedMode) => {
      const handleSubmit = vi.fn();
      const { api } = await createForm({
        advancedMode,
        changeDebouncedTime: 0,
        handleSubmit,
        schema: [
          {
            component: TestInput,
            defaultValue: '',
            fieldName: 'name',
            rules: z.string().min(1),
          },
        ],
        submitOnChange: true,
      });
      vi.useFakeTimers();
      await api.setFieldValue('name', 'valid');
      await vi.runAllTimersAsync();
      expect(handleSubmit).toHaveBeenCalledOnce();
      await api.reset();
      await vi.runAllTimersAsync();
      expect(api.form.errors.name).toBeTruthy();
      expect(handleSubmit).toHaveBeenCalledOnce();
    },
  );

  it('leaves reset to the caller when auto-submit is disabled', async () => {
    const handleSubmit = vi.fn();
    const { api } = await createForm({ handleSubmit });
    vi.useFakeTimers();
    await api.setFieldValue('name', 'changed');
    await api.reset();
    await vi.advanceTimersByTimeAsync(400);
    expect(handleSubmit).not.toHaveBeenCalled();
    expect(await api.getValues()).toEqual({ tenant: 'fixed', name: 'first' });
  });

  it('handles async schema, explicit empty selection, and replacement of equal length', async () => {
    const { api } = await createForm({ schema: [] });
    const schema = [
      { component: TestInput, fieldName: 'a' },
      { component: TestInput, fieldName: 'b' },
    ];
    api.setState({ schema });
    expect(api.getAdvancedFields()).toEqual(['a', 'b']);
    api.setAdvancedFields([]);
    api.updateSchema([{ fieldName: 'a', label: 'Updated' }]);
    expect(api.getAdvancedFields()).toEqual([]);
    await api.setFieldValue('a', 'old');
    await api.setFieldError('a', 'Invalid');
    api.setState({
      schema: [
        { component: TestInput, fieldName: 'c' },
        { component: TestInput, fieldName: 'b' },
      ],
    });
    expect(await api.getValues()).not.toHaveProperty('a', 'old');
    expect(api.getAdvancedFields()).toEqual(['c', 'b']);
    await expect(api.validate()).resolves.toMatchObject({ valid: true });
    api.setState({ schema });
    expect(api.getAdvancedFields()).toEqual(['a', 'b']);
    api.setAdvancedFields([]);
    api.setState({ schema: [{ component: TestInput, fieldName: 'new' }] });
    expect(api.getAdvancedFields()).toEqual([]);
  });

  it('ignores delayed errors for unselected fields', async () => {
    const { api } = await createForm();
    await api.setFieldError('extra', 'Outdated');
    await expect(api.validate()).resolves.toMatchObject({ valid: true });
  });

  it('leaves groups fixed and selects array fields as a whole', async () => {
    const { api, wrapper } = await createForm({
      advancedMode: { defaultFields: 0 },
      schema: [
        {
          type: 'group',
          title: 'Fixed group',
          children: [
            {
              component: TestInput,
              fieldName: 'tenant',
              defaultValue: 'fixed',
            },
          ],
        },
        { component: TestInput, fieldName: 'name' },
        {
          type: 'array',
          fieldName: 'rows',
          children: [{ component: TestInput, fieldName: 'value' }],
          defaultValue: [{ value: 'x' }],
        },
      ],
    });
    expect(wrapper.text()).toContain('Fixed group');
    expect(api.getAdvancedFields()).toEqual(['name']);
    expect(await api.getValues()).toEqual({ tenant: 'fixed' });
    await api.setFieldValue('rows[0].value', 'selected');
    expect(api.getAdvancedFields()).toEqual(['name', 'rows']);
    expect(await api.getValues()).toEqual({
      tenant: 'fixed',
      rows: [{ value: 'selected' }],
    });
    await api.setFieldError('rows[0].value', 'Invalid');
    api.setAdvancedFields(['name']);
    await expect(api.validate()).resolves.toMatchObject({ valid: true });
    expect(await api.getValues()).toEqual({ tenant: 'fixed' });
  });

  it('renders add/remove controls and prevents duplicate selection', async () => {
    const { api, wrapper } = await createForm();
    const add = addButton(wrapper);
    expect(removeButton(wrapper).findComponent(CircleMinus).exists()).toBe(
      true,
    );
    await add.trigger('click');
    expect(api.getAdvancedFields()).toEqual([
      'name',
      'enabled',
      'tags',
      'extra',
    ]);
    expect(add.attributes('disabled')).toBeDefined();
    await removeButton(wrapper).trigger('click');
    expect(api.getAdvancedFields()).toEqual(['name', 'enabled', 'extra']);
    api.setAdvancedFields(['name', 'name', 'unknown']);
    expect(api.getAdvancedFields()).toEqual(['name']);
  });

  it('counts populated extra conditions while collapsed and supports opt out', async () => {
    const { api, wrapper } = await createForm({
      collapsed: true,
      showCollapseButton: true,
    });
    const toggle = wrapper.getComponent(VbenExpandableArrow);
    expect(toggle.text()).not.toMatch(/\d/);
    await api.setFieldValue('tags', false);
    await flushPromises();
    expect(toggle.text()).toMatch(/1$/);
    expect(
      removeButton(wrapper).element.closest('[style*="display: none"]'),
    ).not.toBeNull();
    await toggle.trigger('click');
    expect(toggle.text()).toMatch(/1$/);
    api.setState({ advancedMode: { showConditionCount: false } });
    await flushPromises();
    expect(toggle.text()).not.toMatch(/\d/);
  });

  it('leaves ordinary mode unchanged and supports runtime disabling', async () => {
    const { api, wrapper } = await createForm({ advancedMode: false });
    expect(wrapper.findAll('input')).toHaveLength(4);
    await expect(api.validate()).resolves.toMatchObject({ valid: false });
    api.setState({ advancedMode: true });
    const result = await api.validate();
    expect(result.valid).toBe(true);
    api.setState({ advancedMode: { enabled: false } });
    await flushPromises();
    expect(wrapper.findAll('input')).toHaveLength(4);
  });
});

describe('advanced defaults and content', () => {
  it.each([
    [null, false],
    ['', false],
    [' ', false],
    [[], false],
    [[null, ''], false],
    [0, true],
    [false, true],
    [[false], true],
  ])('counts %j as %s', (value, result) => {
    expect(hasQueryContent(value)).toBe(result);
  });
  it('normalizes field names and counts', () => {
    const schema = ['a', 'b', 'c'].map((fieldName) => ({
      component: TestInput,
      fieldName,
    }));
    const advanced = useAdvancedMode();
    const defaults = (defaultFields: number | string[]) => {
      advanced.sync(schema, { defaultFields });
      return advanced.layout.value?.primary.map((item) => item.fieldName);
    };
    expect(defaults(['b', 'missing', 'b', 'a'])).toEqual(['b', 'a']);
    expect(defaults(-1)).toEqual([]);
    expect(defaults(99)).toEqual(['a', 'b', 'c']);
  });
});

function regionSchema(
  dependencies: FormItemDependencies,
  province = '吉林',
): FormFieldSchema[] {
  return [
    {
      component: TestInput,
      fieldName: 'province',
      label: 'Province',
      defaultValue: province,
    },
    {
      component: TestInput,
      fieldName: 'city',
      label: 'City',
      defaultValue: '长春',
      dependencies,
    },
    { component: TestInput, fieldName: 'other', label: 'Other' },
  ];
}

describe('advanced condition dependencies', () => {
  it.each([
    ['if', undefined],
    ['show', false],
    ['if', true],
    ['show', true],
  ] as const)(
    'preserves hidden values and skips validation for %s with advancedSelectable=%s',
    async (key, advancedSelectable) => {
      const resolve = vi.fn(({ values }) => ({ [key]: !!values.province }));
      const schema = regionSchema({
        advancedSelectable,
        resolve,
        triggerFields: ['province'],
      });
      const city = schema[1];
      if (city) city.rules = z.string().min(3);
      const handleSubmit = vi.fn();
      const { api, wrapper } = await createForm({ schema, handleSubmit });
      const selected = advancedSelectable === true;
      expect(api.getAdvancedFields().includes('city')).toBe(selected);
      expect(
        wrapper
          .findAll('[role="combobox"]')
          .some((item) => item.text().includes('City')),
      ).toBe(selected);
      await expect(api.validate()).resolves.toMatchObject({ valid: false });

      await api.setFieldValue('province', '');
      await flushPromises();
      const input = wrapper.find('input[name="city"]');
      const hidden =
        key === 'if'
          ? !input.exists()
          : input.element.closest<HTMLElement>('[data-slot="form-item"]')?.style
              .display === 'none';
      expect(hidden).toBe(true);

      expect(api.getAdvancedFields().includes('city')).toBe(selected);
      const expected = expect.objectContaining({ province: '', city: '长春' });
      expect(await api.validateAndSubmit()).toEqual(expected);
      expect(handleSubmit).toHaveBeenCalledWith(expected, expected);

      await api.setFieldValue('province', '辽宁');
      await flushPromises();
      expect(
        wrapper.get<HTMLInputElement>('input[name="city"]').element.value,
      ).toBe('长春');
      expect(resolve).toHaveBeenCalledTimes(3);
    },
  );

  it('ignores nonselectable dependencies in defaults, selection APIs and programmatic activation', async () => {
    const { api, wrapper } = await createForm({
      advancedMode: { defaultFields: ['city', 'province'] },
      schema: regionSchema({
        triggerFields: ['province'],
        resolve: () => ({ disabled: true }),
      }),
    });
    expect(api.getAdvancedFields()).toEqual(['province', 'other']);
    expect(wrapper.find('input[name="city"]').attributes()).toHaveProperty(
      'disabled',
    );
    api.setAdvancedFields(['city', 'other']);
    await api.setValues({ city: '沈阳' });
    await api.setFieldValue('city', '大连');
    expect(api.getAdvancedFields()).toEqual(['other']);
    expect(await api.getValues()).toEqual({ city: '大连' });
    expect(wrapper.find('input[name="city"]').exists()).toBe(true);
  });

  it('allows dependent fields to render when no selectable conditions are selected', async () => {
    const { api, wrapper } = await createForm({
      schema: regionSchema({
        triggerFields: ['province'],
        resolve: ({ values }) => ({ show: !!values.province }),
      }),
    });
    api.setAdvancedFields([]);
    // Use raw actions to update an unselected parent without activating it.
    await api.form.setFieldValue('province', '浙江');
    await flushPromises();
    expect(api.getAdvancedFields()).toEqual([]);
    expect(wrapper.find('input[name="city"]').isVisible()).toBe(true);
    expect(await api.getValues()).toEqual({ city: '长春' });
  });

  it.each(['if', 'show'] as const)(
    'keeps a hidden %s condition removable',
    async (key) => {
      const { api, wrapper } = await createForm({
        advancedMode: { defaultFields: 1 },
        schema: regionSchema(
          {
            advancedSelectable: true,
            triggerFields: ['province'],
            resolve: ({ values }) => ({ [key]: !!values.province }),
          },
          '',
        ),
      });
      expect(await api.getValues()).toHaveProperty('city', '长春');
      expect(wrapper.findAll('[role="combobox"]')).toHaveLength(2);
      const remove = removeButton(wrapper);
      expect(remove.isVisible()).toBe(true);
      await remove.trigger('click');
      expect(api.getAdvancedFields()).toEqual(['province']);
      expect(await api.getValues()).not.toHaveProperty('city');
    },
  );

  it('does not evaluate unselected dependent candidates or override their disabled state', async () => {
    const resolve = vi.fn(() => ({ disabled: true }));
    const schema = regionSchema({
      advancedSelectable: true,
      triggerFields: ['province'],
      resolve,
    });
    const { api, wrapper } = await createForm({
      advancedMode: { defaultFields: 0 },
      schema,
    });
    expect(api.getAdvancedFields()).toEqual(['province']);
    expect(resolve).not.toHaveBeenCalled();
    await api.setFieldValue('province', '浙江');
    await flushPromises();
    expect(resolve).not.toHaveBeenCalled();
    api.setAdvancedFields(['province', 'city']);
    await flushPromises();
    expect(resolve).toHaveBeenCalledOnce();
    expect(wrapper.find('input[name="city"]').attributes()).toHaveProperty(
      'disabled',
    );
    // A disabled input must not trap its independently selectable condition.
    expect(
      wrapper.findAll('[role="combobox"]')[1]?.attributes('disabled'),
    ).toBeUndefined();
    api.setAdvancedFields(['province']);
    expect(api.form.getFieldValue('city')).toBeUndefined();
    expect(await api.getValues()).not.toHaveProperty('city');
  });

  it('allows snapshots and submission while a dependency is pending', async () => {
    const pending = Promise.withResolvers<{ show: boolean }>();
    const snapshots: unknown[] = [];
    const { api } = await createForm({
      schema: regionSchema({
        triggerFields: ['province'],
        resolve: async ({ controller }) => {
          snapshots.push(await controller.getValues());
          return pending.promise;
        },
      }),
    });
    try {
      expect(snapshots).toEqual([expect.objectContaining({ city: '长春' })]);
      expect(await api.validateAndSubmit()).toMatchObject({ city: '长春' });
      expect(await api.getValueSnapshot()).toMatchObject({
        values: { city: '长春' },
      });
    } finally {
      pending.resolve({ show: false });
      await flushPromises();
    }
    expect(await api.getValues()).toMatchObject({ city: '长春' });
  });

  it('leaves conditional submission filtering to the developer codec', async () => {
    const { api } = await createForm({
      codec: {
        decode: (values) => values,
        encode: ({ city, ...values }) =>
          values.province ? { ...values, city } : values,
      },
      schema: regionSchema({
        triggerFields: ['province'],
        resolve: ({ values }) => ({ show: !!values.province }),
      }),
    });
    await api.setFieldValue('province', '');
    await flushPromises();
    expect(await api.getValues()).not.toHaveProperty('city');
    expect(await api.getRawValues()).toMatchObject({ city: '长春' });
  });

  it.each([undefined, false, true])(
    'ignores advancedSelectable=%s in ordinary mode',
    async (advancedSelectable) => {
      const { api, wrapper } = await createForm({
        advancedMode: false,
        schema: regionSchema({
          advancedSelectable,
          triggerFields: ['province'],
          resolve: ({ values }) => ({ if: !!values.province }),
        }),
      });
      expect(wrapper.findAll('[role="combobox"]')).toHaveLength(0);
      await api.setFieldValue('province', '');
      await flushPromises();
      expect(wrapper.find('input[name="city"]').exists()).toBe(false);
      expect(await api.getValues()).toMatchObject({ city: '长春' });
      expect(api.getAdvancedFields()).toEqual([]);
    },
  );

  it('supports legacy dependencies and preserves values when candidate roles change', async () => {
    const { api } = await createForm({
      schema: regionSchema({
        advancedSelectable: true,
        triggerFields: ['province'],
        disabled: true,
      }),
    });
    expect(api.getAdvancedFields()).toContain('city');
    api.updateSchema([
      {
        fieldName: 'city',
        dependencies: {
          advancedSelectable: false,
          triggerFields: ['province'],
          disabled: true,
        },
      },
    ]);
    await flushPromises();
    expect(api.getAdvancedFields()).not.toContain('city');
    expect(await api.getValues()).toMatchObject({ city: '长春' });
  });
});
