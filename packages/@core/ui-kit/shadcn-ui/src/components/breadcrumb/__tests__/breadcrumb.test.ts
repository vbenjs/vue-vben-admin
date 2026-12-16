import type { App } from 'vue';

import type { IBreadcrumb } from '../types';

import { createApp, defineComponent, h, nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import Breadcrumb from '../breadcrumb.vue';

const HomeIcon = defineComponent(
  () => () => h('svg', { 'data-test': 'home-icon' }),
);

let activeApp: App | undefined;

async function mountBreadcrumb(
  breadcrumbs: IBreadcrumb[],
  options: { onSelect?: (path: string) => void; showIcon?: boolean } = {},
) {
  activeApp?.unmount();
  const host = document.createElement('div');
  document.body.append(host);
  activeApp = createApp(() => h(Breadcrumb, { breadcrumbs, ...options }));
  activeApp.mount(host);
  await nextTick();
  return host;
}

const separatorFlags = (host: Element) =>
  [...host.querySelectorAll('[data-slot="breadcrumb-item"]')].map((el) =>
    Boolean(el.querySelector('[data-slot="breadcrumb-separator"]')),
  );

const slotText = (root: Element, slot: string) =>
  root.querySelector(`[data-slot="${slot}"]`)?.textContent?.trim();

afterEach(() => {
  activeApp?.unmount();
  activeApp = undefined;
  document.body.innerHTML = '';
});

describe('breadcrumb.vue', () => {
  it.each([false, true])(
    'renders a separator after the home item when followed by another item (showIcon=%s)',
    async (showIcon) => {
      const host = await mountBreadcrumb(
        [
          { icon: HomeIcon, isHome: true, path: '/', title: '首页' },
          { path: '/dashboard', title: 'Dashboard' },
        ],
        { showIcon },
      );

      expect(separatorFlags(host)).toEqual([true, false]);
      expect(slotText(host, 'breadcrumb-link')).toBe('首页');
      expect(slotText(host, 'breadcrumb-page')).toBe('Dashboard');
      expect(Boolean(host.querySelector('[data-test="home-icon"]'))).toBe(
        showIcon,
      );
    },
  );

  it.each([false, true])(
    'omits separators when home is the only breadcrumb item (showIcon=%s)',
    async (showIcon) => {
      const host = await mountBreadcrumb(
        [{ icon: HomeIcon, isHome: true, path: '/', title: '首页' }],
        { showIcon },
      );

      expect(separatorFlags(host)).toEqual([false]);
      expect(slotText(host, 'breadcrumb-page')).toBe('首页');
      expect(host.querySelector('[data-slot="breadcrumb-link"]')).toBeNull();
    },
  );

  it('keeps separator rules intact for intermediate and trailing dropdown items', async () => {
    const dropdown: IBreadcrumb = {
      items: [{ path: '/system/user', title: 'User' }],
      path: '/system',
      title: 'System',
    };
    const multiHost = await mountBreadcrumb([
      { isHome: true, path: '/', title: '首页' },
      dropdown,
      { path: '/system/user', title: 'User' },
    ]);
    expect(separatorFlags(multiHost)).toEqual([true, true, false]);
    expect(
      multiHost.querySelector('[data-slot="dropdown-menu-trigger"]'),
    ).toBeTruthy();

    const trailingHost = await mountBreadcrumb([
      { isHome: true, path: '/', title: '首页' },
      dropdown,
    ]);
    expect(separatorFlags(trailingHost)).toEqual([true, false]);
    expect(
      trailingHost.querySelector('[data-slot="dropdown-menu-trigger"]'),
    ).toBeTruthy();
  });

  it('emits select when clicking a non-last breadcrumb link', async () => {
    const onSelect = vi.fn();
    const host = await mountBreadcrumb(
      [
        { isHome: true, path: '/', title: '首页' },
        { path: '/dashboard', title: 'Dashboard' },
      ],
      { onSelect },
    );

    const link = host.querySelector('[data-slot="breadcrumb-link"]');
    expect(link).toBeInstanceOf(HTMLElement);
    (link as HTMLElement).click();
    await nextTick();
    expect(onSelect).toHaveBeenCalledWith('/');
  });
});
