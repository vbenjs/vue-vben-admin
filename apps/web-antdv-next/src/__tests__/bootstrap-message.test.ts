import { ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@vben/styles', () => ({}));
vi.mock('@vben/styles/antdv-next', () => ({}));
vi.mock('@vben/access', () => ({ registerAccessDirective: vi.fn() }));
vi.mock('@vben/common-ui/es/loading', () => ({
  registerLoadingDirective: vi.fn(),
}));
vi.mock('@vben/common-ui/es/tippy', () => ({ initTippy: vi.fn() }));
vi.mock('@vben/plugins/motion', () => ({ MotionPlugin: { install: vi.fn() } }));
vi.mock('@vben/stores', () => ({ initStores: vi.fn() }));
vi.mock('@vben/hooks', () => ({ useAntdDesignTokens: () => ({ tokens: {} }) }));
vi.mock('@vben/locales', () => ({
  i18n: { global: { locale: { value: 'zh-CN' } } },
  localeDirection: () => 'ltr',
}));
vi.mock('@vben/preferences', () => ({
  preferences: { app: { compact: false } },
  usePreferences: () => ({ isDark: ref(false) }),
}));
vi.mock('../adapter/component', () => ({ initComponentAdapter: vi.fn() }));
vi.mock('../adapter/form', () => ({ initSetupVbenForm: vi.fn() }));
vi.mock('#/locales', () => ({
  $t: String,
  antdLocale: ref({}),
  setupI18n: vi.fn(),
}));
vi.mock('antdv-next', async () => {
  const [app, cfg, msg, thm] = await Promise.all([
    import('antdv-next/dist/app/index'),
    import('antdv-next/dist/config-provider/index'),
    import('antdv-next/dist/message/index'),
    import('antdv-next/dist/theme/index'),
  ]);
  const StyleProvider = (
    _: unknown,
    c: { slots: { default?: () => unknown } },
  ) => c.slots.default?.();
  return {
    App: app.default,
    ConfigProvider: cfg.default,
    StyleProvider,
    message: msg.default,
    theme: thm.default,
  };
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('keeps static message working after pre-mount guard notice (#8571)', async () => {
  vi.resetModules();
  const { message } = await import('antdv-next');
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ component: { render: () => null }, path: '/' }],
  });
  router.beforeEach(async () => {
    await Promise.resolve();
    message.loading({ content: 'guard-loading', duration: 0 });
  });
  vi.doMock('../router', () => ({ router }));

  const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"></div>';

  const { bootstrap } = await import('../bootstrap');
  await bootstrap('test-ns');
  message.success({ content: 'after-mount', duration: 0 });
  await new Promise((r) => setTimeout(r, 30));

  expect(errSpy).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain('after-mount');
});
