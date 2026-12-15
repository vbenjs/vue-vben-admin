import type { App } from 'vue';

import { createApp, h, nextTick, reactive, ref } from 'vue';

import { CSS_VARIABLE_LAYOUT_FOOTER_HEIGHT } from '@vben-core/shared/constants';

import { afterEach, describe, expect, it, vi } from 'vitest';

import VbenLayout from '../vben-layout.vue';

const F_VAR = CSS_VARIABLE_LAYOUT_FOOTER_HEIGHT;

vi.mock('@vben-core/composables', async (imp) => ({
  ...(await imp<typeof import('@vben-core/composables')>()),
  useLayoutViewportHeight: vi.fn(),
  useScrollLock: () => ref(false),
}));

let app: App | undefined;

const sel = (s: string) => document.querySelector<HTMLElement>(s);

const bounds = (el: HTMLElement) =>
  `${el.style.top}|${el.style.bottom}|${document.documentElement.style.getPropertyValue(F_VAR)}`;

async function scrollToY(el: HTMLElement, top: number) {
  el.scrollTop = top;
  el.dispatchEvent(new Event('scroll'));
  await nextTick();
}

async function mountLayout() {
  const state = reactive({
    footerEnable: false,
    footerFixed: false,
    footerHeight: 32,
    headerHeight: 50,
    headerMode: ref<'auto-scroll' | 'fixed' | 'static'>('fixed'),
    layout: ref<'full-content' | 'sidebar-nav'>('sidebar-nav'),
    sidebarLogoVisible: true,
    tabbarEnable: true,
    tabbarHeight: 38,
  });
  const slots = {
    content: () => h('div'),
    'content-overlay': () => h('div'),
  };
  app = createApp({ render: () => h(VbenLayout, { ...state }, slots) });
  const host = document.createElement('div');
  document.body.append(host);
  app.mount(host);
  await nextTick();
  const el = sel('[data-layout-region="content-overlay"]');
  const scroll = sel('#__vben_layout_scroll');
  if (!el || !scroll) throw new TypeError('missing layout regions');
  const set = async (p: Partial<typeof state>) => {
    Object.assign(state, p);
    await nextTick();
  };
  return { el, scroll, set };
}

afterEach(() => {
  app?.unmount();
  app = undefined;
  document.body.innerHTML = '';
  document.documentElement.style.removeProperty(F_VAR);
});

describe('vben-layout content-overlay bounds (#8565)', () => {
  it('bounds overlay to main viewport across footer, header, and full-content modes', async () => {
    const { el, scroll, set } = await mountLayout();
    expect(el.parentElement?.dataset.layoutRegion).toBe('main');
    expect(bounds(el)).toBe('88px|0px|0px');
    await set({ footerEnable: true });
    expect(bounds(el)).toBe('88px|0px|32px');
    await set({ footerFixed: true });
    expect(bounds(el)).toBe('88px|32px|32px');
    await set({ headerMode: 'auto-scroll' });
    await scrollToY(scroll, 120);
    await scrollToY(scroll, 300);
    expect(el.style.top).toBe('0px');
    await set({ headerMode: 'static' });
    await scrollToY(scroll, 40);
    expect(el.style.top).toBe('48px');
    await scrollToY(scroll, 120);
    expect(el.style.top).toBe('0px');
    await set({ layout: 'full-content' });
    expect(bounds(el)).toBe('0px|0px|0px');
  });
});
