import type { VueWrapper } from '@vue/test-utils';

import type { FormFieldSchema } from '../src/types';

import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

import { afterEach, beforeAll, describe, expect, it } from 'vitest';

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
        onInput: (event: Event) => {
          emit('update:modelValue', (event.target as HTMLInputElement).value);
        },
        value: attrs.modelValue ?? '',
      });
  },
});

beforeAll(() => {
  setupVbenForm({ config: {} });
});

afterEach(() => {
  for (const wrapper of wrappers.splice(0)) {
    wrapper.unmount();
  }
});

async function mountArrayForm(options: {
  children: FormFieldSchema[];
  defaultValue?: Record<string, any>[];
  showIndex?: boolean;
}) {
  const [Form, formApi] = useVbenForm({
    schema: [
      {
        arrayProps:
          options.showIndex === undefined
            ? undefined
            : { showIndex: options.showIndex },
        children: options.children,
        defaultValue: options.defaultValue ?? [{}],
        fieldName: 'items',
        type: 'array',
      },
    ],
    showDefaultActions: false,
  });
  const wrapper = mount(Form);
  wrappers.push(wrapper);
  await flushPromises();
  return { formApi, wrapper };
}

function getGridTemplateColumns(wrapper: VueWrapper) {
  const grid = wrapper.get<HTMLElement>(
    '[style*="--form-field-array-columns"]',
  );
  return grid.element.style.getPropertyValue('--form-field-array-columns');
}

describe('form field array column width', () => {
  it('uses minmax(0, 1fr) for all data columns by default', async () => {
    const { wrapper } = await mountArrayForm({
      children: [
        { component: TestInput, fieldName: 'name', label: 'Name' },
        { component: TestInput, fieldName: 'remark', label: 'Remark' },
      ],
      defaultValue: [{ name: 'Alice', remark: 'note' }],
    });

    const expected = '3rem minmax(0, 1fr) minmax(0, 1fr) 4rem';
    expect(getGridTemplateColumns(wrapper)).toBe(expected);
  });

  it('uses one column definition for the header and all rows', async () => {
    const { wrapper } = await mountArrayForm({
      children: [
        { colWidth: '100px', component: TestInput, fieldName: 'code' },
        { colWidth: 120, component: TestInput, fieldName: 'count' },
        {
          colWidth: 'minmax(0, 2.5fr)',
          component: TestInput,
          fieldName: 'remark',
        },
        { colWidth: '  160px  ', component: TestInput, fieldName: 'tag' },
      ],
      defaultValue: [
        { code: 'A1', count: '1', remark: 'first', tag: 'x' },
        { code: 'A2', count: '2', remark: 'second', tag: 'y' },
      ],
    });

    const expected = '3rem 100px 120px minmax(0, 2.5fr) 160px 4rem';
    expect(getGridTemplateColumns(wrapper)).toBe(expected);
    const grid = wrapper.get('[style*="--form-field-array-columns"]');
    expect(grid.element.children).toHaveLength(3);
    for (const row of grid.element.children) {
      expect(
        row.classList.contains(
          'sm:supports-[grid-template-columns:subgrid]:grid-cols-subgrid',
        ),
      ).toBe(true);
    }
  });

  it('falls back to minmax(0, 1fr) for empty, blank, and invalid colWidth values', async () => {
    const { wrapper } = await mountArrayForm({
      children: [
        { colWidth: '', component: TestInput, fieldName: 'empty' },
        { colWidth: '   ', component: TestInput, fieldName: 'blank' },
        { colWidth: 0, component: TestInput, fieldName: 'zero' },
        { colWidth: -24, component: TestInput, fieldName: 'negative' },
        { colWidth: Number.NaN, component: TestInput, fieldName: 'nan' },
        {
          colWidth: Number.POSITIVE_INFINITY,
          component: TestInput,
          fieldName: 'infinity',
        },
        { colWidth: undefined, component: TestInput, fieldName: 'undef' },
      ],
    });

    const expected = `3rem ${Array.from({ length: 7 }, () => 'minmax(0, 1fr)').join(' ')} 4rem`;
    expect(getGridTemplateColumns(wrapper)).toBe(expected);
  });

  it('respects showIndex false and true with custom colWidth', async () => {
    const { formApi, wrapper } = await mountArrayForm({
      children: [
        {
          colWidth: '100px',
          component: TestInput,
          fieldName: 'name',
          formItemClass: 'custom-field-class',
        },
        { colWidth: 'minmax(0, 2fr)', component: TestInput, fieldName: 'desc' },
      ],
      showIndex: false,
    });

    expect(getGridTemplateColumns(wrapper)).toBe('100px minmax(0, 2fr) 4rem');
    expect(wrapper.find('.custom-field-class').exists()).toBe(true);

    formApi.updateSchema([
      { arrayProps: { showIndex: true }, fieldName: 'items' },
    ]);
    await flushPromises();

    expect(getGridTemplateColumns(wrapper)).toBe(
      '3rem 100px minmax(0, 2fr) 4rem',
    );
  });
});
