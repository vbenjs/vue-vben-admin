import type { App } from 'vue';

import { createApp, defineComponent, h, nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import MenuItem from '../menu-item.vue';
import Menu from '../menu.vue';
import SubMenu from '../sub-menu.vue';

let activeApp: App | undefined;

async function mountMenu(options: {
  accordion: boolean;
  defaultActive?: string;
  onOpen?: (path: string, parentPaths: string[]) => void;
}) {
  activeApp?.unmount();
  const host = document.createElement('div');
  document.body.append(host);

  const Root = defineComponent(
    () => () =>
      h(
        Menu,
        {
          accordion: options.accordion,
          defaultActive: options.defaultActive,
          mode: 'vertical',
          onOpen: options.onOpen,
        },
        {
          default: () => [
            h(
              SubMenu,
              { path: '/demos' },
              {
                default: () => [
                  h(
                    MenuItem,
                    { path: '/demos/features' },
                    { title: () => 'Features' },
                  ),
                ],
                title: () => 'Demos',
              },
            ),
            h(
              SubMenu,
              { path: '/other' },
              {
                default: () => [
                  h(
                    MenuItem,
                    { path: '/other/page' },
                    { title: () => 'Other Page' },
                  ),
                ],
                title: () => 'Other',
              },
            ),
          ],
        },
      ),
  );

  activeApp = createApp(Root);
  activeApp.component(
    'router-link',
    defineComponent({
      props: {
        custom: { type: Boolean, default: false },
        to: { type: [String, Object], default: '' },
      },
      setup(_props, { slots }) {
        return () => slots.default?.({ href: '#' });
      },
    }),
  );
  activeApp.mount(host);
  await nextTick();
  await nextTick();
  return host;
}

afterEach(() => {
  activeApp?.unmount();
  activeApp = undefined;
  document.body.innerHTML = '';
});

describe('menu.vue initMenu open event', () => {
  it.each([false, true])(
    'expands active parent submenu without emitting open on initial mount (accordion=%s)',
    async (accordion) => {
      const onOpen = vi.fn();
      const host = await mountMenu({
        accordion,
        defaultActive: '/demos/features',
        onOpen,
      });

      const subMenus = [...host.querySelectorAll('li[class*="sub-menu"]')];
      expect(subMenus[0]?.classList.contains('is-opened')).toBe(true);
      expect(subMenus[1]?.classList.contains('is-opened')).toBe(false);
      expect(onOpen).not.toHaveBeenCalled();
    },
  );

  it('still emits open when user clicks a collapsed submenu', async () => {
    const onOpen = vi.fn();
    const host = await mountMenu({
      accordion: false,
      defaultActive: '/demos/features',
      onOpen,
    });

    const subMenus = [...host.querySelectorAll('li[class*="sub-menu"]')];
    const otherHeader = subMenus[1]?.querySelector('div');
    otherHeader?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextTick();

    expect(subMenus[1]?.classList.contains('is-opened')).toBe(true);
    expect(onOpen).toHaveBeenCalledWith('/other', ['/other']);
  });
});
