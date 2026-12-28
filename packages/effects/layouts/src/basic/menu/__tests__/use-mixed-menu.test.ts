import type { App } from 'vue';

import type { MenuRecordRaw } from '@vben/types';

import { createApp, nextTick, reactive } from 'vue';

import { describe, expect, it, vi } from 'vitest';

import { useMixedMenu } from '../use-mixed-menu';

vi.mock('@vben/preferences', async () => {
  const { ref } = await import('vue');
  return {
    preferences: {
      navigation: { split: true },
      sidebar: { autoActivateChild: false, enable: true },
      widget: { sidebarToggle: true },
    },
    usePreferences: () => ({
      isHeaderMixedNav: ref(false),
      isMixedNav: ref(true),
      isMobile: ref(false),
    }),
  };
});

const routeHolder = vi.hoisted(() => ({
  current: { meta: {}, path: '/' },
}));

/** 路由声明的静态 meta，模拟 router.resolve 的合并结果。 */
const routeMetaHolder = vi.hoisted(() => ({
  map: {} as Record<string, Record<string, unknown>>,
}));

vi.mock('vue-router', () => ({
  useRoute: () => routeHolder.current,
  useRouter: () => ({
    resolve: (path: string) => ({ meta: routeMetaHolder.map[path] ?? {} }),
  }),
}));

const storeHolder = vi.hoisted(() => ({
  accessMenus: [] as MenuRecordRaw[],
}));

vi.mock('@vben/stores', () => ({
  useAccessStore: () => storeHolder,
}));

const navigationHolder = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock('../use-navigation', () => ({
  useNavigation: () => ({
    navigation: navigationHolder.fn,
    willOpenedByWindow: () => false,
  }),
}));

// 与 generateMenus 的产物一致：一级菜单没有 parents，只有子菜单带 parent/parents。
function createMenus(): MenuRecordRaw[] {
  return [
    {
      name: '系统管理',
      path: '/system',
      children: [
        {
          name: '用户管理',
          path: '/system/user',
          parent: '/system',
          parents: ['/system'],
          children: [],
        },
      ],
    },
  ];
}

let activeApp: App | undefined;

function setRoute(path: string, meta: Record<string, unknown> = {}) {
  routeHolder.current = reactive({ meta, path });
}

function mountMixedMenu() {
  const holder: { api?: ReturnType<typeof useMixedMenu> } = {};
  const host = document.createElement('div');
  document.body.append(host);
  activeApp = createApp({
    setup() {
      holder.api = useMixedMenu();
      return () => null;
    },
  });
  activeApp.mount(host);
  if (!holder.api) {
    throw new Error('useMixedMenu was not mounted');
  }
  return holder.api;
}

function cleanup() {
  activeApp?.unmount();
  activeApp = undefined;
  document.body.innerHTML = '';
  routeHolder.current.path = '/';
  routeHolder.current.meta = {};
  routeMetaHolder.map = {};
}

describe('useMixedMenu', () => {
  it('在非菜单页面（如用户下拉里的 /profile）保留当前侧边菜单', async () => {
    try {
      storeHolder.accessMenus = createMenus();
      setRoute('/system/user');
      const api = mountMixedMenu();

      await nextTick();
      expect(api.sidebarVisible.value).toBe(true);
      expect(api.sidebarMenus.value).toHaveLength(1);
      expect(api.headerActive.value).toBe('/system');

      // 侧边栏消失的真实用户路径：从用户下拉进入内置的 /profile（hideInMenu）。
      routeHolder.current.path = '/profile';
      await nextTick();

      expect(api.sidebarVisible.value).toBe(true);
      expect(api.sidebarMenus.value).toHaveLength(1);
      expect(api.headerActive.value).toBe('/system');
    } finally {
      cleanup();
    }
  });

  it('仍然能切换到另一个一级菜单的侧边菜单', async () => {
    try {
      storeHolder.accessMenus = [
        ...createMenus(),
        {
          name: '演示',
          path: '/demos',
          children: [
            {
              name: '示例',
              path: '/demos/example',
              parent: '/demos',
              parents: ['/demos'],
              children: [],
            },
          ],
        },
      ];
      setRoute('/system/user');
      const api = mountMixedMenu();
      await nextTick();

      routeHolder.current.path = '/demos/example';
      await nextTick();

      expect(api.headerActive.value).toBe('/demos');
      expect(api.sidebarMenus.value[0]?.path).toBe('/demos/example');
    } finally {
      cleanup();
    }
  });

  it('当前路由声明 hideSidebar 时隐藏侧边栏，顶栏菜单保持不变', async () => {
    try {
      storeHolder.accessMenus = createMenus();
      setRoute('/system/user');
      const api = mountMixedMenu();
      await nextTick();
      expect(api.sidebarVisible.value).toBe(true);
      expect(api.hideSidebar.value).toBe(false);
      expect(api.headerToggleSidebar.value).toBe(true);

      // 就地改 meta，模拟导航到声明 hideSidebar 的路由。
      routeHolder.current.meta = { hideSidebar: true };
      await nextTick();

      expect(api.hideSidebar.value).toBe(true);
      expect(api.sidebarVisible.value).toBe(false);
      // 侧边栏不存在时顶栏的折叠按钮也没有意义
      expect(api.headerToggleSidebar.value).toBe(false);
      // 只隐藏侧边栏，顶栏菜单与激活项不受影响
      expect(api.headerActive.value).toBe('/system');
      expect(api.headerMenus.value.map((item) => item.path)).toContain(
        '/system',
      );
    } finally {
      cleanup();
    }
  });

  it('离开声明 hideSidebar 的路由后侧边栏恢复', async () => {
    try {
      storeHolder.accessMenus = createMenus();
      setRoute('/system/user', { hideSidebar: true });
      const api = mountMixedMenu();
      await nextTick();
      expect(api.sidebarVisible.value).toBe(false);

      routeHolder.current.meta = {};
      await nextTick();

      expect(api.sidebarVisible.value).toBe(true);
      expect(api.sidebarMenus.value).toHaveLength(1);
     } finally {
      cleanup();
    }
  });

  it('在声明 hideSidebar 的页面点击顶级菜单时导航到记住的可见子页', async () => {
    try {
      storeHolder.accessMenus = createMenus();
      // 记住的默认子页自身不声明 hideSidebar：导航过去即可恢复侧边栏。
      routeMetaHolder.map['/system/user'] = {};
      setRoute('/system/user', { hideSidebar: true });
      const api = mountMixedMenu();
      await nextTick();
      expect(api.sidebarVisible.value).toBe(false);

      // autoActivateChild 为默认值 false：此前点击只切换数据不导航，
      // 路由不变导致侧边栏永远无法恢复。
      navigationHolder.fn.mockClear();
      api.handleMenuSelect('/system');

      // defaultSubMap 把顶级菜单解析到它的默认子页。
      expect(navigationHolder.fn).toHaveBeenCalledWith('/system/user');

      // 模拟导航落地：侧边栏随可见子页恢复。
      routeHolder.current.meta = {};
      await nextTick();
      expect(api.sidebarVisible.value).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('记住的子页自身也声明 hideSidebar 时退回顶级路径', async () => {
    try {
      storeHolder.accessMenus = createMenus();
      // 记住的子页与当前页同源：它自己也声明 hideSidebar，导航回去
      // 侧边栏依旧隐藏，必须退回顶级菜单路径。
      routeMetaHolder.map['/system/user'] = { hideSidebar: true };
      setRoute('/system/user', { hideSidebar: true });
      const api = mountMixedMenu();
      await nextTick();
      expect(api.sidebarVisible.value).toBe(false);

      navigationHolder.fn.mockClear();
      api.handleMenuSelect('/system');

      expect(navigationHolder.fn).toHaveBeenCalledWith('/system');

      // 模拟导航落地：顶级路径不声明 hideSidebar，侧边栏恢复。
      routeHolder.current.meta = {};
      await nextTick();
      expect(api.sidebarVisible.value).toBe(true);
    } finally {
      cleanup();
    }
  });
});