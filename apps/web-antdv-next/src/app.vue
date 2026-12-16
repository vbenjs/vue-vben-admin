<script lang="ts">
import { computed, watch } from 'vue';

import { useAntdDesignTokens } from '@vben/hooks';
import { i18n, localeDirection } from '@vben/locales';
import { preferences, usePreferences } from '@vben/preferences';

import { App, ConfigProvider, StyleProvider, theme } from 'antdv-next';

import { antdLocale } from '#/locales';

export function syncAntdGlobalConfig() {
  const { isDark } = usePreferences();
  const { tokens } = useAntdDesignTokens();

  const tokenTheme = computed(() => {
    const algorithm = isDark.value
      ? [theme.darkAlgorithm]
      : [theme.defaultAlgorithm];

    // antd 紧凑模式算法
    if (preferences.app.compact) algorithm.push(theme.compactAlgorithm);
    return { algorithm, token: tokens };
  });

  const apply = () =>
    ConfigProvider.config({
      locale: antdLocale.value,
      theme: tokenTheme.value,
    });

  apply();
  return { apply, tokenTheme };
}
</script>

<script lang="ts" setup>
defineOptions({ name: 'App' });

const direction = computed(() => localeDirection(i18n.global.locale.value));
const { apply, tokenTheme } = syncAntdGlobalConfig();

watch([tokenTheme, antdLocale], apply);
</script>

<template>
  <!-- layer: antd 组件样式注入 @layer antd，让 Tailwind 工具类可以覆盖组件样式 -->
  <StyleProvider layer>
    <ConfigProvider
      :direction="direction"
      :locale="antdLocale"
      :theme="tokenTheme"
    >
      <App>
        <RouterView />
      </App>
    </ConfigProvider>
  </StyleProvider>
</template>
