<script lang="ts" setup>
import { ref } from 'vue';

import { useVbenForm } from '#/adapter/form';

const submitted = ref('');

const [SearchForm, searchApi] = useVbenForm({
  advancedMode: { defaultFields: ['name', 'enabled'] },
  collapsed: false,
  async handleReset() {
    await searchApi.reset();
    submitted.value = '';
  },
  handleSubmit(values) {
    submitted.value = JSON.stringify(values, null, 2);
  },
  layout: 'vertical',
  schema: [
    {
      component: 'Input',
      componentProps: { placeholder: '输入商品名称' },
      fieldName: 'name',
      label: '商品名称',
    },
    {
      component: 'Switch',
      defaultValue: true,
      fieldName: 'enabled',
      label: '是否上架',
    },
    {
      component: 'InputNumber',
      componentProps: {
        class: 'w-full',
        controls: false,
        min: 0,
        placeholder: '如 0',
      },
      fieldName: 'count',
      label: '库存数量',
    },
    {
      component: 'Select',
      componentProps: {
        allowClear: true,
        class: 'w-full',
        options: [
          { label: '数码', value: 'digital' },
          { label: '家居', value: 'home' },
          { label: '运动', value: 'sports' },
        ],
        placeholder: '选择分类',
      },
      fieldName: 'category',
      label: '商品分类',
    },
    {
      component: 'Input',
      componentProps: { placeholder: '输入品牌' },
      fieldName: 'brand',
      label: '品牌',
    },
  ],
  showCollapseButton: true,
  submitButtonOptions: { content: '查询' },
  wrapperClass: 'grid-cols-1',
});
</script>

<template>
  <div class="w-full min-w-0">
    <SearchForm />
    <div class="rounded-md bg-muted p-3 text-sm" aria-live="polite">
      <div>最近一次查询参数</div>
      <pre v-if="submitted" class="mt-2 overflow-auto">{{ submitted }}</pre>
      <div v-else class="mt-1 text-muted-foreground">
        点击「查询」查看提交的字段和值。
      </div>
    </div>
  </div>
</template>
