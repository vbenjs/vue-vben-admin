import type { RouteRecordRaw } from '@vben/types';

import { describe, expect, it, vi } from 'vitest';

import { generateAccessible } from '../accessible';

// generateAccessible 会操作传入的 router 实例。这里用最小 stub 覆盖它实际调用的方法：
// - getRoutes(): 返回 [] -> 不存在根路由 '/', 走 router.addRoute 分支
// - addRoute/removeRoute: 空实现
// 我们只断言返回的 accessibleRoutes 上自动生成的 redirect。
function createRouterStub() {
  return {
    addRoute: () => {},
    getRoutes: () => [],
    removeRoute: () => {},
  } as any;
}

async function generate(routes: RouteRecordRaw[]) {
  const { accessibleRoutes } = await generateAccessible('frontend', {
    router: createRouterStub(),
    routes,
  });
  return accessibleRoutes;
}

function findByName(
  routes: RouteRecordRaw[],
  name: string,
): RouteRecordRaw | undefined {
  for (const route of routes) {
    if (route.name === name) {
      return route;
    }
    if (route.children) {
      const found = findByName(route.children, name);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

describe('generateAccessible - redirect normalization', () => {
  it('不为动态参数(:id)首子路由的父级生成 redirect', async () => {
    const routes = [
      {
        name: 'DyeSets',
        path: 'dye-sets',
        children: [
          {
            name: 'DyeSetDetail',
            path: ':id',
            meta: { hideInMenu: true, title: 'detail' },
          },
        ],
        meta: { title: 'dye-sets' },
      },
    ] as unknown as RouteRecordRaw[];

    const result = await generate(routes);
    expect(findByName(result, 'DyeSets')?.redirect).toBeUndefined();
  });

  it('父级为对象 redirect({name}) 且含 :id 子路由时不抛异常且不生成 redirect', async () => {
    const routes = [
      {
        name: 'Production',
        path: '/production',
        redirect: { name: 'ProductionTasks' },
        children: [
          {
            name: 'ProductionTasks',
            path: 'production-tasks',
            children: [
              {
                name: 'ProductionTaskDetail',
                path: ':id',
                meta: { hideInMenu: true, title: 'detail' },
              },
              {
                name: 'ProductionTaskMatch',
                path: ':id/match',
                meta: { hideInMenu: true, title: 'match' },
              },
            ],
            meta: { title: 'tasks' },
          },
        ],
        meta: { title: 'production' },
      },
    ] as unknown as RouteRecordRaw[];

    const result = await generate(routes);
    // 顶级对象 redirect 保持不变
    expect(findByName(result, 'Production')?.redirect).toEqual({
      name: 'ProductionTasks',
    });
    // :id 首子路由的父级不生成 redirect
    expect(findByName(result, 'ProductionTasks')?.redirect).toBeUndefined();
  });

  it('父级为对象 redirect 时，普通相对首子路由回退用 parent.path 拼接', async () => {
    const routes = [
      {
        name: 'Setting',
        path: '/setting',
        redirect: { name: 'SettingService' },
        children: [
          {
            name: 'SettingGroup',
            path: 'group',
            children: [
              {
                name: 'SettingService',
                path: 'service',
                meta: { title: 'service' },
              },
            ],
            meta: { title: 'group' },
          },
        ],
        meta: { title: 'setting' },
      },
    ] as unknown as RouteRecordRaw[];

    const result = await generate(routes);
    expect(findByName(result, 'SettingGroup')?.redirect).toBe(
      '/setting/group/service',
    );
  });

  it('深层嵌套(上游风格)相对路径逐级生成正确的累计绝对 redirect', async () => {
    const routes = [
      {
        name: 'Demos',
        path: '/demos',
        children: [
          {
            name: 'NestedDemos',
            path: 'nested',
            children: [
              {
                name: 'Menu1Demo',
                path: 'menu1',
                meta: { title: 'menu1' },
              },
              {
                name: 'Menu2Demo',
                path: 'menu2',
                children: [
                  {
                    name: 'Menu21Demo',
                    path: 'menu2-1',
                    meta: { title: 'menu2-1' },
                  },
                ],
                meta: { title: 'menu2' },
              },
            ],
            meta: { title: 'nested' },
          },
        ],
        meta: { title: 'demos' },
      },
    ] as unknown as RouteRecordRaw[];

    const result = await generate(routes);
    // Demos 重定向到第一级子路由，子路由继续级联到叶子
    expect(findByName(result, 'Demos')?.redirect).toBe('/demos/nested');
    expect(findByName(result, 'NestedDemos')?.redirect).toBe(
      '/demos/nested/menu1',
    );
    expect(findByName(result, 'Menu2Demo')?.redirect).toBe(
      '/demos/nested/menu2/menu2-1',
    );
  });

  it('首子路由为绝对路径(/foo)时不生成 redirect', async () => {
    const routes = [
      {
        name: 'Dashboard',
        path: '/dashboard',
        children: [
          {
            name: 'Analytics',
            path: '/analytics',
            meta: { title: 'analytics' },
          },
        ],
        meta: { title: 'dashboard' },
      },
    ] as unknown as RouteRecordRaw[];

    const result = await generate(routes);
    expect(findByName(result, 'Dashboard')?.redirect).toBeUndefined();
  });

  it('首子路由为空 path 时不生成 redirect', async () => {
    const routes = [
      {
        name: 'HideChildrenParent',
        path: 'hide-menu-children',
        children: [
          {
            name: 'HideChildren',
            path: '',
            meta: { title: 'hide' },
          },
        ],
        meta: { title: 'parent' },
      },
    ] as unknown as RouteRecordRaw[];

    const result = await generate(routes);
    expect(findByName(result, 'HideChildrenParent')?.redirect).toBeUndefined();
  });

  it('已存在的 redirect 保持不变', async () => {
    const routes = [
      {
        name: 'Custom',
        path: '/custom',
        redirect: '/custom/keep',
        children: [
          {
            name: 'CustomChild',
            path: 'child',
            meta: { title: 'child' },
          },
        ],
        meta: { title: 'custom' },
      },
    ] as unknown as RouteRecordRaw[];

    const result = await generate(routes);
    expect(findByName(result, 'Custom')?.redirect).toBe('/custom/keep');
  });
});

// 模拟 vue-router 对根路由、嵌套子路由、addRoute 返回 remover 以及 removeRoute 的真实行为
function createStatefulRouter(initialRoutes: RouteRecordRaw[] = []) {
  const topLevelRoutes: RouteRecordRaw[] = [...initialRoutes];

  const flattenRoutes = (
    list: RouteRecordRaw[],
    parentPath = '',
  ): RouteRecordRaw[] => {
    const result: RouteRecordRaw[] = [];
    for (const route of list) {
      const fullPath = route.path.startsWith('/')
        ? route.path
        : `${parentPath.replace(/\/$/, '')}/${route.path}`;
      const normalized = {
        ...route,
        children: route.children ?? [],
        path: fullPath || '/',
      } as RouteRecordRaw;
      result.push(normalized);
      if (route.children && route.children.length > 0) {
        result.push(...flattenRoutes(route.children, fullPath));
      }
    }
    return result;
  };

  const removeFromList = (
    list: RouteRecordRaw[],
    name: RouteRecordRaw['name'],
  ): boolean => {
    const idx = list.findIndex((item) => item.name === name);
    if (idx !== -1) {
      list.splice(idx, 1);
      return true;
    }
    for (const item of list) {
      if (item.children && removeFromList(item.children, name)) {
        return true;
      }
    }
    return false;
  };

  const router = {
    addRoute(route: RouteRecordRaw) {
      if (route.name !== undefined) {
        removeFromList(topLevelRoutes, route.name);
      }
      topLevelRoutes.push(route);
      return () => {
        const idx = topLevelRoutes.indexOf(route);
        if (idx !== -1) {
          topLevelRoutes.splice(idx, 1);
        }
      };
    },
    getRoutes() {
      return flattenRoutes(topLevelRoutes);
    },
    hasRoute(name: RouteRecordRaw['name']) {
      return flattenRoutes(topLevelRoutes).some((item) => item.name === name);
    },
    removeRoute(name: RouteRecordRaw['name']) {
      removeFromList(topLevelRoutes, name);
    },
  };

  return router as any;
}

function createRootRoute(children: RouteRecordRaw[] = []): RouteRecordRaw {
  return {
    children,
    meta: { title: 'Root' },
    name: 'Root',
    path: '/',
  };
}

describe('generateAccessible - stale dynamic route cleanup', () => {
  it('重新生成动态路由时移除已不在新菜单中的旧路由及其子路由', async () => {
    const router = createStatefulRouter([createRootRoute()]);

    await generateAccessible('frontend', {
      roles: ['admin'],
      router,
      routes: [
        {
          meta: { title: 'Dashboard' },
          name: 'Dashboard',
          path: '/dashboard',
        },
        {
          children: [
            {
              meta: { title: 'Users' },
              name: 'AdminUsers',
              path: 'users',
            },
          ],
          meta: { authority: ['admin'], title: 'Admin' },
          name: 'Admin',
          path: '/admin',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(router.hasRoute('Dashboard')).toBe(true);
    expect(router.hasRoute('Admin')).toBe(true);
    expect(router.hasRoute('AdminUsers')).toBe(true);

    // 权限变更：失去 admin 角色后重新生成路由
    await generateAccessible('frontend', {
      roles: ['user'],
      router,
      routes: [
        {
          meta: { title: 'Dashboard' },
          name: 'Dashboard',
          path: '/dashboard',
        },
        {
          children: [
            {
              meta: { title: 'Users' },
              name: 'AdminUsers',
              path: 'users',
            },
          ],
          meta: { authority: ['admin'], title: 'Admin' },
          name: 'Admin',
          path: '/admin',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(router.hasRoute('Dashboard')).toBe(true);
    expect(router.hasRoute('Admin')).toBe(false);
    expect(router.hasRoute('AdminUsers')).toBe(false);
    expect(
      router
        .getRoutes()
        .some((route: RouteRecordRaw) => route.path === '/admin/users'),
    ).toBe(false);
  });

  it('保留根路由上原有的静态子路由，并在动态覆盖移除后恢复原静态路由', async () => {
    const staticHome = {
      meta: { title: 'StaticHome' },
      name: 'StaticHome',
      path: '/static-home',
    } as unknown as RouteRecordRaw;
    const staticProfile = {
      meta: { title: 'StaticProfile' },
      name: 'StaticProfile',
      path: '/static-profile',
    } as unknown as RouteRecordRaw;
    const router = createStatefulRouter([
      createRootRoute([staticHome, staticProfile]),
    ]);

    await generateAccessible('frontend', {
      router,
      routes: [
        {
          meta: { title: 'DynamicHome' },
          name: 'StaticHome',
          path: '/dynamic-home',
        },
        {
          meta: { title: 'Reports' },
          name: 'Reports',
          path: '/reports',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(router.hasRoute('Reports')).toBe(true);
    expect(
      router
        .getRoutes()
        .find((route: RouteRecordRaw) => route.name === 'StaticHome')?.path,
    ).toBe('/dynamic-home');

    // 重新生成后不再包含 Reports 与 StaticHome 的动态覆盖
    await generateAccessible('frontend', {
      router,
      routes: [],
    });

    expect(router.hasRoute('Reports')).toBe(false);
    expect(router.hasRoute('StaticProfile')).toBe(true);
    expect(router.hasRoute('StaticHome')).toBe(true);
    expect(
      router
        .getRoutes()
        .find((route: RouteRecordRaw) => route.name === 'StaticHome')?.path,
    ).toBe('/static-home');
  });

  it('重新生成动态路由时移除已失效的 noBasicLayout 顶级路由及无根路由时的旧路由', async () => {
    const routerWithRoot = createStatefulRouter([createRootRoute()]);

    await generateAccessible('frontend', {
      router: routerWithRoot,
      routes: [
        {
          meta: { noBasicLayout: true, title: 'Screen' },
          name: 'BigScreen',
          path: '/big-screen',
        },
        {
          meta: { title: 'Dashboard' },
          name: 'Dashboard',
          path: '/dashboard',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(routerWithRoot.hasRoute('BigScreen')).toBe(true);

    await generateAccessible('frontend', {
      router: routerWithRoot,
      routes: [
        {
          meta: { title: 'Dashboard' },
          name: 'Dashboard',
          path: '/dashboard',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(routerWithRoot.hasRoute('Dashboard')).toBe(true);
    expect(routerWithRoot.hasRoute('BigScreen')).toBe(false);

    // 无 '/' 根路由时也能清理已移除的顶级动态路由
    const routerWithoutRoot = createStatefulRouter([]);

    await generateAccessible('frontend', {
      router: routerWithoutRoot,
      routes: [
        {
          meta: { title: 'StandaloneA' },
          name: 'StandaloneA',
          path: '/standalone-a',
        },
        {
          meta: { title: 'StandaloneB' },
          name: 'StandaloneB',
          path: '/standalone-b',
        },
      ] as unknown as RouteRecordRaw[],
    });

    await generateAccessible('frontend', {
      router: routerWithoutRoot,
      routes: [
        {
          meta: { title: 'StandaloneB' },
          name: 'StandaloneB',
          path: '/standalone-b',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(routerWithoutRoot.hasRoute('StandaloneA')).toBe(false);
    expect(routerWithoutRoot.hasRoute('StandaloneB')).toBe(true);
  });

  it('后端模式下菜单减少并重新生成路由时移除已删除的菜单路由', async () => {
    const router = createStatefulRouter([createRootRoute()]);
    let menus = [
      {
        component: 'BasicLayout',
        meta: { title: 'Analytics' },
        name: 'Analytics',
        path: '/analytics',
      },
      {
        component: 'BasicLayout',
        meta: { title: 'Billing' },
        name: 'Billing',
        path: '/billing',
      },
    ];

    await generateAccessible('backend', {
      fetchMenuListAsync: async () => menus,
      layoutMap: { BasicLayout: {} as any },
      pageMap: {},
      router,
      routes: [],
    });

    expect(router.hasRoute('Analytics')).toBe(true);
    expect(router.hasRoute('Billing')).toBe(true);

    menus = [
      {
        component: 'BasicLayout',
        meta: { title: 'Analytics' },
        name: 'Analytics',
        path: '/analytics',
      },
    ];

    await generateAccessible('backend', {
      fetchMenuListAsync: async () => menus,
      layoutMap: { BasicLayout: {} as any },
      pageMap: {},
      router,
      routes: [],
    });

    expect(router.hasRoute('Analytics')).toBe(true);
    expect(router.hasRoute('Billing')).toBe(false);
  });

  it('生成路由失败时保留现有路由，且不同 router 实例之间互不影响', async () => {
    const routerA = createStatefulRouter([createRootRoute()]);
    const routerB = createStatefulRouter([createRootRoute()]);

    await generateAccessible('frontend', {
      router: routerA,
      routes: [
        { meta: { title: 'RouteA' }, name: 'RouteA', path: '/a' },
      ] as unknown as RouteRecordRaw[],
    });
    await generateAccessible('frontend', {
      router: routerB,
      routes: [
        { meta: { title: 'RouteB' }, name: 'RouteB', path: '/b' },
      ] as unknown as RouteRecordRaw[],
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        generateAccessible('backend', {
          fetchMenuListAsync: async () => {
            throw new Error('network error');
          },
          layoutMap: {},
          pageMap: {},
          router: routerA,
          routes: [],
        }),
      ).rejects.toThrow('network error');
    } finally {
      errorSpy.mockRestore();
    }

    expect(routerA.hasRoute('RouteA')).toBe(true);
    expect(routerB.hasRoute('RouteB')).toBe(true);

    await generateAccessible('frontend', {
      router: routerA,
      routes: [],
    });

    expect(routerA.hasRoute('RouteA')).toBe(false);
    expect(routerB.hasRoute('RouteB')).toBe(true);
  });

  it('支持在根路由与 noBasicLayout 顶级路由间切换以及移除无 name 动态路由', async () => {
    const router = createStatefulRouter([createRootRoute()]);

    await generateAccessible('frontend', {
      router,
      routes: [
        {
          meta: { title: 'Movable' },
          name: 'Movable',
          path: '/movable',
        },
        {
          meta: { title: 'Unnamed' },
          path: '/unnamed',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(
      router
        .getRoutes()
        .some((route: RouteRecordRaw) => route.path === '/unnamed'),
    ).toBe(true);

    // 将 Movable 切换为 noBasicLayout 顶级路由，同时移除无 name 的 /unnamed
    await generateAccessible('frontend', {
      router,
      routes: [
        {
          meta: { noBasicLayout: true, title: 'Movable' },
          name: 'Movable',
          path: '/movable',
        },
      ] as unknown as RouteRecordRaw[],
    });

    expect(
      router
        .getRoutes()
        .some((route: RouteRecordRaw) => route.path === '/unnamed'),
    ).toBe(false);
    expect(
      router
        .getRoutes()
        .filter((route: RouteRecordRaw) => route.name === 'Movable'),
    ).toHaveLength(1);
    const rootAfter = router
      .getRoutes()
      .find((route: RouteRecordRaw) => route.path === '/');
    expect(
      rootAfter?.children?.some(
        (child: RouteRecordRaw) => child.name === 'Movable',
      ),
    ).toBe(false);
  });
});
