import type { VueWrapper } from '@vue/test-utils';

import type { FormSchemaRuleType, VbenFormFieldSlotProps } from '../src/types';

import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, nextTick } from 'vue';

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { setupVbenForm } from '../src/config';
import { resetDeprecationWarnings } from '../src/deprecation';
import { useVbenForm } from '../src/use-vben-form';

const wrappers: VueWrapper[] = [];

function createDeferred<T>() {
  let resolvePromise: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

const TestInput = defineComponent({
  inheritAttrs: false,
  props: {
    eventMode: {
      default: 'model-value',
      type: String,
    },
  },
  emits: ['change', 'update:modelValue', 'update:value'],
  setup(props, { attrs, emit }) {
    function handleInput(event: Event) {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) {
        return;
      }
      if (props.eventMode === 'change-only') {
        emit('change', event);
        return;
      }
      if (props.eventMode === 'value-and-change') {
        emit('update:value', target.value);
        emit('change', event);
        return;
      }
      emit('update:modelValue', target.value);
    }

    return () =>
      h('input', {
        ...attrs,
        onInput: handleInput,
        value: attrs.modelValue ?? '',
      });
  },
});

beforeAll(() => {
  setupVbenForm({
    config: {},
    rules: {
      required(value, _params, context) {
        return value ? true : `${context.label} is required`;
      },
    },
  });
});

afterEach(() => {
  for (const wrapper of wrappers.splice(0)) {
    wrapper.unmount();
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useVbenForm integration', () => {
  it('provides empty defaults for native zod string formats', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'email',
          rules: z.email(),
        },
        {
          component: TestInput,
          fieldName: 'address',
          rules: z.ipv4(),
        },
      ],
      showDefaultActions: false,
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(await formApi.getValues()).toEqual({
      address: '',
      email: '',
    });
  });

  it('filters native zod formats from nested default extraction', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'profile',
          rules: z.object({
            email: z.email(),
            address: z.object({
              ip: z.ipv4(),
              backup: z.email().default('backup@example.com'),
            }),
          }),
        },
      ],
      showDefaultActions: false,
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(warn).not.toHaveBeenCalled();
    expect(await formApi.getValues()).toEqual({
      profile: {
        address: { backup: 'backup@example.com', ip: '' },
        email: '',
      },
    });
  });

  it('uses model updates as the primary channel and preserves empty strings', async () => {
    // TanStack Form schedules async validation on a timer.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const validateValue = vi.fn();
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          componentProps: { eventMode: 'value-and-change' },
          defaultValue: 'initial',
          fieldName: 'name',
          modelPropName: 'value',
          rules: z.string().superRefine((value) => validateValue(value)),
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();
    const initialValidationCount = validateValue.mock.calls.length;

    await wrapper.get('input').setValue('');
    await vi.runAllTimersAsync();

    expect(await formApi.getValues()).toEqual({ name: '' });
    expect(validateValue).toHaveBeenCalledTimes(initialValidationCount + 1);
  });

  it('binds the built-in VbenCheckbox through modelValue', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: 'VbenCheckbox',
          fieldName: 'agreePolicy',
          label: 'Agree',
          rules: z.boolean().refine((value) => value, 'Agreement required'),
        },
      ],
      showDefaultActions: false,
    });
    const wrapper = mount(Form, { attachTo: document.body });
    wrappers.push(wrapper);
    await flushPromises();

    await wrapper.get('button[role="checkbox"]').trigger('click');
    await flushPromises();

    expect(await formApi.getValues()).toEqual({ agreePolicy: true });
    expect(await formApi.validate()).toEqual({ errors: {}, valid: true });
  });

  it('keeps only the active model protocol in field slot componentProps', async () => {
    interface ModelProtocolValues {
      defaultField: string;
      valueField: string;
    }

    const staleDefaultBlur = vi.fn();
    const staleDefaultUpdate = vi.fn();
    const staleValueUpdate = vi.fn();
    let defaultSlotProps: Record<string, any> | undefined;
    let valueSlotProps: Record<string, any> | undefined;
    const [Form, formApi] = useVbenForm<ModelProtocolValues>({
      schema: [
        {
          component: TestInput,
          componentProps: {
            modelValue: 'stale-default-value',
            name: 'stale-default-name',
            onBlur: staleDefaultBlur,
            'onUpdate:modelValue': staleDefaultUpdate,
          },
          defaultValue: 'default-initial',
          fieldName: 'defaultField',
        },
        {
          component: TestInput,
          componentProps: {
            eventMode: 'value-and-change',
            modelValue: 'stale-model-value',
            'onUpdate:value': staleValueUpdate,
            value: 'stale-value',
          },
          defaultValue: 'value-initial',
          fieldName: 'valueField',
          modelPropName: 'value',
        },
      ],
    });
    const wrapper = mount(Form, {
      slots: {
        defaultField(slotProps: Record<string, any>) {
          defaultSlotProps = slotProps;
          return h(TestInput, {
            ...slotProps.componentProps,
            class: 'default-protocol-input',
          });
        },
        valueField(slotProps: Record<string, any>) {
          valueSlotProps = slotProps;
          return h(TestInput, {
            ...slotProps.componentProps,
            class: 'value-protocol-input',
          });
        },
      },
    });
    wrappers.push(wrapper);
    await flushPromises();

    expect(defaultSlotProps).toBeDefined();
    expect(valueSlotProps).toBeDefined();
    if (!defaultSlotProps || !valueSlotProps) return;

    expect(defaultSlotProps.componentProps.disabled).toBe(false);
    expect(defaultSlotProps.componentProps.modelValue).toBe('default-initial');
    expect(defaultSlotProps.componentProps.name).toBe('defaultField');
    expect(defaultSlotProps.componentProps).toHaveProperty(
      'onUpdate:modelValue',
    );
    expect(defaultSlotProps.componentProps).not.toHaveProperty('value');

    expect(valueSlotProps.componentProps.disabled).toBe(false);
    expect(valueSlotProps.componentProps.value).toBe('value-initial');
    expect(valueSlotProps.componentProps).toHaveProperty('onUpdate:value');
    expect(valueSlotProps.componentProps).not.toHaveProperty('modelValue');
    expect(valueSlotProps.componentProps).not.toHaveProperty(
      'onUpdate:modelValue',
    );

    await wrapper.get('.default-protocol-input').trigger('blur');
    await wrapper.get('.default-protocol-input').setValue('default-updated');
    await wrapper.get('.value-protocol-input').setValue('value-updated');
    await flushPromises();

    expect(defaultSlotProps.field.state.meta.isTouched).toBe(true);
    expect(staleDefaultBlur).not.toHaveBeenCalled();
    expect(staleDefaultUpdate).not.toHaveBeenCalled();
    expect(staleValueUpdate).not.toHaveBeenCalled();
    expect(await formApi.getValues()).toEqual({
      defaultField: 'default-updated',
      valueField: 'value-updated',
    });
  });

  it('keeps values reactive when exposed through the default slot', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          defaultValue: 'Ada',
          fieldName: 'name',
        },
      ],
      showDefaultActions: false,
    });
    const wrapper = mount(Form, {
      slots: {
        default: ({ values }: { values: Record<string, any> }) =>
          h('span', { class: 'slot-value' }, values.name),
      },
    });
    wrappers.push(wrapper);
    await flushPromises();

    expect(wrapper.get('.slot-value').text()).toBe('Ada');

    await formApi.setFieldValue('name', 'Grace');
    await flushPromises();

    expect(wrapper.get('.slot-value').text()).toBe('Grace');
  });

  it('groups control bindings in field slot componentProps', async () => {
    interface SlotFormValues {
      name: string;
    }

    let latestSlotProps:
      | undefined
      | VbenFormFieldSlotProps<SlotFormValues, 'name'>;
    const [Form, formApi] = useVbenForm<SlotFormValues>({
      schema: [
        {
          component: TestInput,
          defaultValue: 'Ada',
          fieldName: 'name',
        },
      ],
    });
    const wrapper = mount(Form, {
      slots: {
        name(slotProps: VbenFormFieldSlotProps<SlotFormValues, 'name'>) {
          latestSlotProps = slotProps;
          return h(TestInput, {
            ...slotProps.componentProps,
            class: 'slot-component',
          });
        },
      },
    });
    wrappers.push(wrapper);
    await flushPromises();

    expect(latestSlotProps).toBeDefined();
    if (!latestSlotProps) return;
    expect(latestSlotProps.formApi).toBe(formApi);
    expect(latestSlotProps.values).toEqual({ name: 'Ada' });
    expect(latestSlotProps.modelValue).toBe('Ada');
    expect(latestSlotProps.componentProps.modelValue).toBe('Ada');
    expect(latestSlotProps.componentProps.disabled).toBe(false);
    expect(latestSlotProps.componentProps).toHaveProperty(
      'onUpdate:modelValue',
    );
    expect(latestSlotProps.componentProps).not.toHaveProperty('formApi');
    expect(latestSlotProps.componentProps).not.toHaveProperty('values');
    expect(latestSlotProps).not.toHaveProperty('onUpdate:modelValue');

    await wrapper.get('.slot-component').setValue('Grace');
    await flushPromises();

    expect(latestSlotProps.modelValue).toBe('Grace');
    expect(latestSlotProps.values.name).toBe('Grace');
  });

  it('normalizes disabled state in field slot componentProps', async () => {
    interface DisabledFormValues {
      commonDisabled: string;
      dependencyDisabled: string;
    }

    const fieldSlotProps: Record<string, Record<string, any>> = {};
    const [Form] = useVbenForm<DisabledFormValues>({
      commonConfig: { disabled: true },
      schema: [
        {
          component: TestInput,
          componentProps: { disabled: false },
          fieldName: 'commonDisabled',
        },
        {
          component: TestInput,
          componentProps: { disabled: false },
          dependencies: {
            resolve: () => ({ disabled: true }),
            triggerFields: [],
          },
          fieldName: 'dependencyDisabled',
        },
      ],
    });
    const wrapper = mount(Form, {
      slots: {
        commonDisabled(slotProps: Record<string, any>) {
          fieldSlotProps.commonDisabled = slotProps;
          return h(TestInput, slotProps.componentProps);
        },
        dependencyDisabled(slotProps: Record<string, any>) {
          fieldSlotProps.dependencyDisabled = slotProps;
          return h(TestInput, slotProps.componentProps);
        },
      },
    });
    wrappers.push(wrapper);
    await flushPromises();

    expect(fieldSlotProps.commonDisabled).toBeDefined();
    expect(fieldSlotProps.dependencyDisabled).toBeDefined();
    expect(fieldSlotProps.commonDisabled?.disabled).toBe(true);
    expect(fieldSlotProps.commonDisabled?.componentProps.disabled).toBe(true);
    expect(fieldSlotProps.dependencyDisabled?.disabled).toBe(true);
    expect(fieldSlotProps.dependencyDisabled?.componentProps.disabled).toBe(
      true,
    );
  });

  it('supports a field-level change event fallback for legacy components', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          componentProps: { eventMode: 'change-only' },
          changeEventFallback: true,
          fieldName: 'name',
          modelPropName: 'value',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    await wrapper.get('input').setValue('fallback');
    await flushPromises();

    expect(await formApi.getValues()).toEqual({ name: 'fallback' });
  });

  it('warns once for legacy dependency callbacks', async () => {
    resetDeprecationWarnings();
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [Form] = useVbenForm({
      schema: [
        {
          component: TestInput,
          dependencies: {
            show: true,
            triggerFields: ['toggle'],
          },
          fieldName: 'first',
        },
        {
          component: TestInput,
          dependencies: {
            disabled: false,
            triggerFields: ['toggle'],
          },
          fieldName: 'second',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(warning).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalledWith(
      '[Vben Form] Legacy dependency callbacks are deprecated. Use `dependencies.resolve(context)` instead.',
    );
  });

  it('binds fields, renders accessible errors, and submits valid values', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const handleSubmit = vi.fn();
    const [Form, formApi] = useVbenForm({
      handleSubmit,
      schema: [
        {
          component: TestInput,
          fieldName: 'name',
          label: 'Name',
          rules: z.string().min(1, 'Name is required'),
          valueFormat: (value) => value.trim(),
        },
        {
          component: TestInput,
          fieldName: 'alias',
          label: 'Alias',
          rules: 'required',
        },
      ],
    });
    const wrapper = mount(Form, { attachTo: document.body });
    wrappers.push(wrapper);
    await flushPromises();

    expect(await formApi.validate()).toEqual({
      errors: {
        alias: 'Alias is required',
        name: 'Name is required',
      },
      valid: false,
    });
    await flushPromises();

    const inputs = wrapper.findAll('input');
    expect(inputs).toHaveLength(2);
    expect(inputs[0]?.attributes('aria-invalid')).toBe('true');
    expect(wrapper.text()).toContain('Name is required');
    expect(wrapper.text()).toContain('Alias is required');

    await inputs[0]?.setValue('Ada');
    await formApi.setFieldValue('alias', 'Countess', true);
    await flushPromises();
    expect(wrapper.text()).not.toContain('Name is required');

    expect(await formApi.validateField('name')).toEqual({
      errors: {},
      valid: true,
    });
    expect(await formApi.validateAndSubmit()).toEqual({
      alias: 'Countess',
      name: 'Ada',
    });
    expect(handleSubmit).toHaveBeenCalledOnce();
    expect(handleSubmit).toHaveBeenCalledWith(
      {
        alias: 'Countess',
        name: 'Ada',
      },
      {
        alias: 'Countess',
        name: 'Ada',
      },
    );
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('recomputes dependencies only from declared trigger fields', async () => {
    const dependency = vi.fn((values: Record<string, any>) => {
      return values.toggle === 'show';
    });
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'toggle',
          label: 'Toggle',
        },
        {
          component: TestInput,
          dependencies: {
            if: dependency,
            triggerFields: ['toggle'],
          },
          fieldName: 'details',
          label: 'Details',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(wrapper.find('input[name="details"]').exists()).toBe(false);
    const initialCalls = dependency.mock.calls.length;

    await formApi.setFieldValue('unrelated', 'value');
    await flushPromises();
    expect(dependency).toHaveBeenCalledTimes(initialCalls);

    await formApi.setFieldValue('toggle', 'show');
    await flushPromises();
    expect(wrapper.find('input[name="details"]').exists()).toBe(true);
    expect(dependency.mock.calls.length).toBeGreaterThan(initialCalls);
  });

  it('resolves dependency patches atomically from declared fields', async () => {
    const pendingPatch = createDeferred<{
      componentProps: { placeholder: string };
      if: boolean;
    }>();
    const resolve = vi.fn(({ values }: { values: Record<string, any> }) => {
      if (values.toggle === 'pending') {
        return pendingPatch.promise;
      }
      return {
        componentProps: { placeholder: 'initial' },
        if: false,
      };
    });
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'toggle',
          label: 'Toggle',
        },
        {
          component: TestInput,
          dependencies: {
            resolve,
            triggerFields: ['toggle'],
          },
          fieldName: 'details',
          label: 'Details',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(wrapper.find('input[name="details"]').exists()).toBe(false);
    const initialCalls = resolve.mock.calls.length;

    await formApi.setFieldValue('unrelated', 'value');
    await flushPromises();
    expect(resolve).toHaveBeenCalledTimes(initialCalls);

    await formApi.setFieldValue('toggle', 'pending');
    await flushPromises();
    expect(wrapper.find('input[name="details"]').exists()).toBe(false);

    pendingPatch.resolve({
      componentProps: { placeholder: 'resolved' },
      if: true,
    });
    await flushPromises();

    const details = wrapper.find('input[name="details"]');
    expect(details.exists()).toBe(true);
    expect(details.attributes('placeholder')).toBe('resolved');
  });

  it('applies required rules enabled by dependencies after mount', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'toggle',
          label: 'Toggle',
        },
        {
          component: TestInput,
          dependencies: {
            required(values) {
              return values.toggle === true;
            },
            triggerFields: ['toggle'],
          },
          fieldName: 'details',
          label: 'Details',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(await formApi.validate()).toEqual({ errors: {}, valid: true });

    await formApi.setFieldValue('toggle', true);
    await flushPromises();
    expect(await formApi.validate()).toEqual({
      errors: { details: 'Details is required' },
      valid: false,
    });

    await formApi.setFieldValue('details', 'ready');
    expect(await formApi.validate()).toEqual({ errors: {}, valid: true });
  });

  it('allows dependencies to disable static rules with null', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'toggle',
          label: 'Toggle',
        },
        {
          component: TestInput,
          dependencies: {
            rules(values) {
              return values.toggle === true
                ? z.string().min(1, 'Details is required')
                : null;
            },
            triggerFields: ['toggle'],
          },
          fieldName: 'details',
          label: 'Details',
          rules: z.string().min(1, 'Static details rule'),
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(await formApi.validate()).toEqual({ errors: {}, valid: true });

    await formApi.setFieldValue('toggle', true);
    await flushPromises();
    expect(await formApi.validate()).toEqual({
      errors: { details: 'Details is required' },
      valid: false,
    });
  });

  it('ignores stale async dependency rule results', async () => {
    const requiredRules = createDeferred<FormSchemaRuleType>();
    const optionalRules = createDeferred<FormSchemaRuleType>();
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'mode',
          label: 'Mode',
        },
        {
          component: TestInput,
          dependencies: {
            rules(values) {
              if (values.mode === 'required') {
                return requiredRules.promise;
              }
              if (values.mode === 'optional') {
                return optionalRules.promise;
              }
              return null;
            },
            triggerFields: ['mode'],
          },
          fieldName: 'details',
          label: 'Details',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    await formApi.setFieldValue('mode', 'required');
    await flushPromises();
    await formApi.setFieldValue('mode', 'optional');
    await flushPromises();

    optionalRules.resolve(null);
    await flushPromises();
    requiredRules.resolve(z.string().min(1, 'Stale required rule'));
    await flushPromises();

    expect(await formApi.validate()).toEqual({ errors: {}, valid: true });
  });

  it('keeps array values and rendered rows aligned after mutations', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          children: [
            {
              component: TestInput,
              fieldName: 'name',
              label: 'Name',
              rules: z.string().min(1, 'Name is required'),
            },
          ],
          defaultValue: [{ name: 'Ada' }],
          fieldName: 'contacts',
          type: 'array',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(wrapper.findAll('input')).toHaveLength(1);
    formApi.form.pushFieldValue('contacts', { name: 'Grace' });
    await flushPromises();
    expect(wrapper.findAll('input')).toHaveLength(2);
    expect(await formApi.getValues()).toEqual({
      contacts: [{ name: 'Ada' }, { name: 'Grace' }],
    });

    await formApi.form.removeFieldValue('contacts', 0);
    await flushPromises();
    expect(wrapper.findAll('input')).toHaveLength(1);
    expect(await formApi.getValues()).toEqual({
      contacts: [{ name: 'Grace' }],
    });
  });

  it('preserves array row inputs and focus while editing', async () => {
    const [Form] = useVbenForm({
      schema: [
        {
          children: [
            {
              component: TestInput,
              fieldName: 'name',
              label: 'Name',
            },
          ],
          defaultValue: [{ name: 'Ada' }],
          fieldName: 'contacts',
          type: 'array',
        },
      ],
    });
    const wrapper = mount(Form, { attachTo: document.body });
    wrappers.push(wrapper);
    await flushPromises();
    const input = wrapper.get('input');
    const inputElement = input.element;
    inputElement.focus();

    await input.setValue('Ada Lovelace');
    await flushPromises();

    expect(wrapper.get('input').element).toBe(inputElement);
    expect((input.element as HTMLInputElement).value).toBe('Ada Lovelace');
    expect(document.activeElement).toBe(inputElement);
  });

  it('updates optimized array rows when values and schemas change', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          children: [
            {
              component: TestInput,
              fieldName: 'name',
              label: 'Name',
            },
          ],
          defaultValue: [{ name: 'Ada' }, { name: 'Grace' }],
          fieldName: 'contacts',
          type: 'array',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();
    const firstInput = wrapper.get('input[name="contacts[0].name"]');
    const firstInputElement = firstInput.element;

    await formApi.setFieldValue('contacts[0].name', 'Ada Lovelace');
    await flushPromises();

    expect(wrapper.get('input[name="contacts[0].name"]').element).toBe(
      firstInputElement,
    );
    expect(firstInput.element.getAttribute('value')).toBe('Ada Lovelace');

    formApi.updateSchema([
      {
        componentProps: { disabled: true },
        fieldName: 'contacts.name',
      },
    ]);
    await flushPromises();

    expect(
      wrapper.get('input[name="contacts[0].name"]').attributes(),
    ).toHaveProperty('disabled');
    expect(
      wrapper.get('input[name="contacts[1].name"]').attributes(),
    ).toHaveProperty('disabled');
  });

  it('scopes resolve dependencies to array rows', async () => {
    const resolve = vi.fn(({ schema }: Record<string, any>) => ({
      componentProps: {
        disabled: schema.row?.role === 'viewer',
      },
    }));
    const [Form] = useVbenForm({
      schema: [
        {
          children: [
            {
              component: TestInput,
              fieldName: 'role',
              label: 'Role',
            },
            {
              component: TestInput,
              dependencies: {
                resolve,
                triggerFields: ['role'],
              },
              fieldName: 'phone',
              label: 'Phone',
            },
          ],
          defaultValue: [{ phone: '', role: 'viewer' }],
          fieldName: 'contacts',
          type: 'array',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({
        schema: expect.objectContaining({
          fieldName: 'contacts[0].phone',
          row: { phone: '', role: 'viewer' },
          rowIndex: 0,
          rowPath: 'contacts[0]',
        }),
      }),
    );
    expect(
      wrapper.get('input[name="contacts[0].phone"]').attributes('disabled'),
    ).toBeDefined();
  });

  it('reports changed fields and submits valid changes', async () => {
    vi.useFakeTimers();
    const handleSubmit = vi.fn();
    const handleValuesChange = vi.fn();
    const [Form, formApi] = useVbenForm({
      changeDebouncedTime: 0,
      handleSubmit,
      handleValuesChange,
      schema: [
        {
          component: TestInput,
          fieldName: 'name',
          label: 'Name',
          rules: z.string().min(1, 'Name is required'),
          valueFormat: (value) => value.trim(),
        },
      ],
      submitOnChange: true,
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    await formApi.setFieldValue('name', ' Ada ');
    await nextTick();
    await vi.runAllTimersAsync();
    await flushPromises();

    expect(handleValuesChange).toHaveBeenCalledWith(
      { name: ' Ada ' },
      ['name'],
      expect.any(Function),
    );
    const valuesChangeCall = handleValuesChange.mock.calls.at(0);
    expect(valuesChangeCall).toBeDefined();
    if (!valuesChangeCall) return;
    expect(valuesChangeCall[2]()).toEqual({ name: 'Ada' });
    expect(handleSubmit).toHaveBeenCalledWith(
      { name: 'Ada' },
      { name: ' Ada ' },
    );
  });

  it('respects blur and change validation triggers', async () => {
    // TanStack Form schedules async validation on a timer.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const [Form] = useVbenForm({
      schema: [
        {
          component: TestInput,
          defaultValue: 'valid',
          fieldName: 'name',
          formFieldProps: {
            validateOn: ['blur'],
          },
          label: 'Name',
          rules: z.string().min(1, 'Name is required'),
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();
    const input = wrapper.get('input');

    await input.setValue('');
    await vi.runAllTimersAsync();
    expect(wrapper.text()).not.toContain('Name is required');

    await input.trigger('blur');
    await vi.runAllTimersAsync();
    expect(wrapper.text()).toContain('Name is required');

    await input.setValue('Ada');
    await vi.runAllTimersAsync();
    expect(wrapper.text()).not.toContain('Name is required');

    await input.trigger('blur');
    await vi.runAllTimersAsync();
    expect(wrapper.text()).not.toContain('Name is required');
  });

  it('ignores stale asynchronous validation results', async () => {
    let resolveTaken: (() => void) | undefined;
    const usernameRule = z.string().refine(async (value) => {
      if (value === 'taken') {
        await new Promise<void>((resolve) => {
          resolveTaken = resolve;
        });
      }
      return value !== 'taken';
    }, 'Username is already taken');
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          fieldName: 'username',
          label: 'Username',
          rules: usernameRule,
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();
    const input = wrapper.get('input');

    await input.setValue('taken');
    await vi.waitFor(() => {
      expect(resolveTaken).toBeDefined();
    });
    if (!resolveTaken) return;

    await input.setValue('available');
    await flushPromises();
    resolveTaken();
    await flushPromises();

    expect(formApi.form.getFieldError('username')).toBeUndefined();
  });

  it('passes formatted values and raw values to handleSubmit callback', async () => {
    const handleSubmit = vi.fn();
    const [Form, formApi] = useVbenForm({
      codec: {
        decode(values: Readonly<{ normalizedName: string }>) {
          return { name: values.normalizedName };
        },
        encode(values: Readonly<{ name: string }>) {
          return { normalizedName: values.name.trim().toUpperCase() };
        },
      },
      handleSubmit,
      schema: [
        {
          component: TestInput,
          defaultValue: '',
          fieldName: 'name',
          rules: 'required',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    await formApi.setFieldValue('name', ' test ');
    await formApi.validateAndSubmit();
    await flushPromises();

    expect(handleSubmit).toHaveBeenCalledOnce();
    expect(handleSubmit).toHaveBeenCalledWith(
      { normalizedName: 'TEST' },
      { name: ' test ' },
    );
  });

  it('does not expose raw values through native form submit events', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const onSubmit = vi.fn();
    const [Form, formApi] = useVbenForm({
      schema: [
        {
          component: TestInput,
          defaultValue: '',
          fieldName: 'name',
          rules: 'required',
          valueFormat: (value) => value.trim().toUpperCase(),
        },
      ],
    });
    const wrapper = mount(Form, { attrs: { onSubmit } });
    wrappers.push(wrapper);
    await flushPromises();

    await formApi.setFieldValue('name', ' raw ');
    await wrapper.get('form').trigger('submit');
    await vi.runAllTimersAsync();

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledWith(undefined);
  });

  it('calls handleReset with formatted values on reset button click', async () => {
    const handleReset = vi.fn();
    const [Form, formApi] = useVbenForm({
      codec: {
        decode(values: Readonly<{ normalizedName: string }>) {
          return { name: values.normalizedName };
        },
        encode(values: Readonly<{ name: string }>) {
          return { normalizedName: values.name.toUpperCase() };
        },
      },
      handleReset,
      schema: [
        {
          component: TestInput,
          defaultValue: 'hello',
          fieldName: 'name',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    expect(await formApi.getValues()).toEqual({ normalizedName: 'HELLO' });
    const resetButton = wrapper.findAll('button')[0];
    expect(resetButton).toBeDefined();
    if (!resetButton) return;
    await resetButton.trigger('click');
    await flushPromises();

    expect(handleReset).toHaveBeenCalledOnce();
    expect(handleReset).toHaveBeenCalledWith({ normalizedName: 'HELLO' });
  });

  it('setValues with multiple fields emits only the final values', async () => {
    const handleValuesChange = vi.fn();
    const [Form, formApi] = useVbenForm({
      handleValuesChange,
      schema: [
        { component: TestInput, fieldName: 'first' },
        { component: TestInput, fieldName: 'second' },
        { component: TestInput, fieldName: 'third' },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();
    const initialCallCount = handleValuesChange.mock.calls.length;

    await formApi.setValues({ first: 'a', second: 'b', third: 'c' });
    await flushPromises();

    const calls = handleValuesChange.mock.calls.slice(initialCallCount);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toEqual({
      first: 'a',
      second: 'b',
      third: 'c',
    });
  });

  it('preserves nested defaults during partial setValues updates', async () => {
    interface NestedFormValues {
      profile: {
        email: string;
        nickname: string;
      };
    }

    const [Form, formApi] = useVbenForm<NestedFormValues>({
      schema: [
        {
          component: TestInput,
          defaultValue: 'old@example.com',
          fieldName: 'profile.email',
        },
        {
          component: TestInput,
          defaultValue: 'Ada',
          fieldName: 'profile.nickname',
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    await formApi.setValues({
      profile: { email: 'new@example.com' },
    });
    await flushPromises();

    expect(await formApi.getRawValues()).toEqual({
      profile: {
        email: 'new@example.com',
        nickname: 'Ada',
      },
    });
  });

  it('retains initial values for unspecified fields on partial reset', async () => {
    const [Form, formApi] = useVbenForm({
      schema: [
        { component: TestInput, defaultValue: 'original', fieldName: 'name' },
        { component: TestInput, defaultValue: 'keep', fieldName: 'alias' },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    await formApi.setValues({ alias: 'changed', name: 'changed' });
    await formApi.reset({ values: { name: 'reset' } });
    await flushPromises();

    expect(await formApi.getValues()).toEqual({
      alias: 'keep',
      name: 'reset',
    });
  });

  it('applies valueFormat consistently across value APIs', async () => {
    const handleSubmit = vi.fn();
    const [Form, formApi] = useVbenForm({
      handleSubmit,
      schema: [
        {
          component: TestInput,
          fieldName: 'name',
          valueFormat: (value) => (value ? value.trim().toUpperCase() : ''),
        },
      ],
    });
    const wrapper = mount(Form);
    wrappers.push(wrapper);
    await flushPromises();

    await formApi.setFieldValue('name', ' hello ');
    await flushPromises();

    expect(await formApi.getValues()).toEqual({ name: 'HELLO' });
    expect(await formApi.getValueSnapshot()).toEqual({
      rawValues: { name: ' hello ' },
      values: { name: 'HELLO' },
    });

    await formApi.validateAndSubmit();
    await flushPromises();
    expect(handleSubmit).toHaveBeenCalledWith(
      { name: 'HELLO' },
      { name: ' hello ' },
    );
  });
});
