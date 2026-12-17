import type { App } from 'vue';

import { createApp, h, nextTick, reactive } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import VbenLayout from '../vben-layout.vue';

vi.mock('@vben-core/composables', async (imp) => ({
  ...(await imp<typeof import('@vben-core/composables')>()),
  useLayoutViewportHeight: vi.fn(),
  useScrollLock: () => ({ value: false }),
}));

let app: App | undefined;

const sel = (s: string) => document.querySelector<HTMLElement>(s);

async function mountLayout(initial: {
  isMobile?: boolean;
  sidebarEnable?: boolean;
}) {
  const state = reactive({
    isMobile: initial.isMobile ?? true,
    sidebarEnable: initial.sidebarEnable ?? true,
  });
  app = createApp({
    render: () =>
      h(VbenLayout, {
        isMobile: state.isMobile,
        layout: 'sidebar-nav',
        sidebarEnable: state.sidebarEnable,
        sidebarLogoVisible: false,
        tabbarEnable: false,
        'onUpdate:sidebarEnable': (value: boolean) => {
          state.sidebarEnable = value;
        },
      }),
  });
  const host = document.createElement('div');
  document.body.append(host);
  app.mount(host);
  await nextTick();
  return {
    set: async (p: Partial<typeof state>) => {
      Object.assign(state, p);
      await nextTick();
    },
  };
}

afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
});

describe('vben-layout mobile sidebar visibility', () => {
  it('hides the mobile toggle when the sidebar is disabled', async () => {
    const { set } = await mountLayout({ isMobile: true, sidebarEnable: false });
    expect(sel('[data-layout-action="toggle-sidebar"]')).toBeNull();
    await set({ sidebarEnable: true });
    expect(sel('[data-layout-action="toggle-sidebar"]')).not.toBeNull();
    await set({ sidebarEnable: false });
    expect(sel('[data-layout-action="toggle-sidebar"]')).toBeNull();
  });

  it('clears the open mobile drawer and mask when the sidebar becomes disabled', async () => {
    const { set } = await mountLayout({ isMobile: true, sidebarEnable: true });
    const toggle = sel('[data-layout-action="toggle-sidebar"]');
    if (!toggle) throw new TypeError('toggle not rendered');
    toggle.click();
    await nextTick();
    expect(sel('[data-layout-region="sidebar-mask"]')).not.toBeNull();

    await set({ sidebarEnable: false });
    expect(sel('[data-layout-region="sidebar"]')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sel('[data-layout-region="sidebar-mask"]')).toBeNull();

    await set({ sidebarEnable: true });
    expect(sel('[data-layout-region="sidebar-mask"]')).toBeNull();
    expect(sel('[data-layout-region="sidebar"]')).toBeNull();
  });
});
