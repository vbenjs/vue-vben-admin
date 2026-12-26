import type { App } from 'vue';

import { computed, createApp, h, nextTick } from 'vue';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LayoutSidebar from '../components/layout-sidebar.vue';
import { useSidebarDrag } from '../hooks/use-sidebar-drag';

vi.mock('@vben-core/composables', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@vben-core/composables')>();
  return {
    ...actual,
    useScrollLock: () => computed({ get: () => false, set: () => {} }),
  };
});

const EXPANDED_WIDTH = 224;
const COLLAPSED_WIDTH = 60;

let activeApp: App | undefined;

function mountSidebar(props: Record<string, unknown> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  activeApp = createApp(() =>
    h(LayoutSidebar, {
      collapseWidth: COLLAPSED_WIDTH,
      expandedWidth: EXPANDED_WIDTH,
      expandOnHover: true,
      extraWidth: EXPANDED_WIDTH,
      headerHeight: 50,
      theme: 'dark',
      themeSub: 'dark',
      width: EXPANDED_WIDTH,
      ...props,
    }),
  );
  activeApp.mount(host);
  const aside = document.querySelector('aside');
  if (!aside) {
    throw new TypeError('aside not rendered');
  }
  return aside;
}

function dragBy(deltaX: number) {
  const target = document.createElement('div');
  const dragBar = document.createElement('div');
  target.style.direction = document.documentElement.dir;
  target.append(dragBar);
  document.body.append(target);
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
    width: EXPANDED_WIDTH,
  } as DOMRect);
  const onDrag = vi.fn();
  useSidebarDrag().startDrag(
    new MouseEvent('mousedown', { clientX: 500 }),
    { max: 320, min: COLLAPSED_WIDTH },
    { dragBar, target },
    onDrag,
  );
  document.dispatchEvent(new MouseEvent('mouseup', { clientX: 500 + deltaX }));
  return onDrag;
}

afterEach(() => {
  activeApp?.unmount();
  activeApp = undefined;
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
  vi.restoreAllMocks();
});

describe('layout-sidebar in a right-to-left document (#8591)', () => {
  beforeEach(() => {
    document.documentElement.dir = 'rtl';
  });

  it('slides out over the right edge when hidden', () => {
    expect(mountSidebar({ show: false }).style.transform).toBe(
      'translate3d(100%, 0, 0)',
    );
  });

  it('clips the collapsed sidebar on its left side', () => {
    const aside = mountSidebar({ collapse: true, width: COLLAPSED_WIDTH });

    expect(aside.style.clipPath).toBe(
      `inset(0 0 0 ${EXPANDED_WIDTH - COLLAPSED_WIDTH}px)`,
    );
  });

  it('widens when dragged to the left', () => {
    expect(dragBy(-40)).toHaveBeenCalledWith(EXPANDED_WIDTH + 40);
  });

  it('follows a direction change while mounted', async () => {
    const aside = mountSidebar({ show: false });
    document.documentElement.dir = 'ltr';
    await vi.waitFor(async () => {
      await nextTick();
      expect(aside.style.transform).toBe('translate3d(-100%, 0, 0)');
    });
  });
});

describe('layout-sidebar in a left-to-right document', () => {
  it('keeps the existing hide, clip and drag directions', () => {
    const aside = mountSidebar({
      collapse: true,
      show: false,
      width: COLLAPSED_WIDTH,
    });

    expect(aside.style.transform).toBe('translate3d(-100%, 0, 0)');
    expect(aside.style.clipPath).toBe(
      `inset(0 ${EXPANDED_WIDTH - COLLAPSED_WIDTH}px 0 0)`,
    );
    expect(dragBy(40)).toHaveBeenCalledWith(EXPANDED_WIDTH + 40);
  });
});
