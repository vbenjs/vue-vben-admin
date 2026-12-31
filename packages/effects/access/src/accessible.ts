import type { Component, DefineComponent } from 'vue';

import type {
  AccessModeType,
  GenerateMenuAndRoutesOptions,
  RouteRecordRaw,
} from '@vben/types';

import { defineComponent, h } from 'vue';

import {
  cloneDeep,
  generateMenus,
  generateRoutesByBackend,
  generateRoutesByFrontend,
  isFunction,
  isString,
  mapTree,
} from '@vben/utils';

type Router = GenerateMenuAndRoutesOptions['router'];
type RouteName = NonNullable<RouteRecordRaw['name']>;

interface ManagedAccessibleRoutes {
  /** 动态覆盖的原有根路由静态子节点（重新生成时先还原） */
  replacedStaticRootChildren: Map<RouteName, RouteRecordRaw>;
  /** 动态追加到根路由 children 的路由名称集合 */
  rootChildNames: Set<RouteName>;
  /** 动态追加到根路由 children 的路由对象引用集合（兜底无 name 路由） */
  rootChildren: Set<RouteRecordRaw>;
  /** 通过 router.addRoute 直接注册的顶级动态路由清理器 */
  standaloneRemovers: Array<{
    name?: RouteRecordRaw['name'];
    remove?: () => void;
  }>;
}

const managedAccessibleRoutesMap = new WeakMap<
  Router,
  ManagedAccessibleRoutes
>();

function removeRouteIfPresent(router: Router, name: RouteName) {
  if (!router.hasRoute || router.hasRoute(name)) {
    router.removeRoute(name);
  }
}

function cleanupManagedRoutes(
  router: Router,
  root: ReturnType<Router['getRoutes']>[number] | undefined,
  previous?: ManagedAccessibleRoutes,
) {
  if (!previous) {
    return;
  }

  for (const entry of previous.standaloneRemovers) {
    if (isFunction(entry.remove)) {
      entry.remove();
    } else if (entry.name !== undefined) {
      removeRouteIfPresent(router, entry.name);
    }
  }

  if (root?.children) {
    const nextChildren: RouteRecordRaw[] = [];
    for (const child of root.children) {
      if (
        child.name !== undefined &&
        previous.replacedStaticRootChildren.has(child.name)
      ) {
        const original = previous.replacedStaticRootChildren.get(child.name);
        if (original) {
          nextChildren.push(original);
        }
        continue;
      }

      const isManagedDynamic =
        previous.rootChildren.has(child) ||
        (child.name !== undefined && previous.rootChildNames.has(child.name));

      if (isManagedDynamic) {
        if (!root.name && child.name !== undefined) {
          removeRouteIfPresent(router, child.name);
        }
        continue;
      }

      nextChildren.push(child);
    }
    root.children.splice(0, root.children.length, ...nextChildren);
  } else {
    for (const name of previous.rootChildNames) {
      removeRouteIfPresent(router, name);
    }
  }
}

async function generateAccessible(
  mode: AccessModeType,
  options: GenerateMenuAndRoutesOptions,
) {
  const { router } = options;

  options.routes = cloneDeep(options.routes);

  // 生成路由
  const accessibleRoutes = await generateRoutes(mode, options);

  const root = router.getRoutes().find((item) => item.path === '/');

  // 重新生成路由前清理上一次动态注册的路由，避免已移除的菜单路由残留在路由表中
  cleanupManagedRoutes(router, root, managedAccessibleRoutesMap.get(router));

  const nextManaged: ManagedAccessibleRoutes = {
    replacedStaticRootChildren: new Map(),
    rootChildNames: new Set(),
    rootChildren: new Set(),
    standaloneRemovers: [],
  };

  // 动态添加到router实例内
  accessibleRoutes.forEach((route) => {
    if (root && !route.meta?.noBasicLayout) {
      // 为了兼容之前的版本用法，如果包含子路由，则将component移除，以免出现多层BasicLayout
      // 如果你的项目已经跟进了本次修改，移除了所有自定义菜单首级的BasicLayout，可以将这段if代码删除
      if (route.children && route.children.length > 0) {
        delete route.component;
      }
      // 根据router name判断，如果路由已经存在，则替换并记录原有静态路由以便后续还原
      const existingIndex =
        route.name !== undefined && root.children
          ? root.children.findIndex((item) => item.name === route.name)
          : -1;
      if (existingIndex !== -1 && root.children) {
        const existingRoute = root.children[existingIndex];
        if (
          existingRoute &&
          route.name !== undefined &&
          !nextManaged.rootChildNames.has(route.name) &&
          !nextManaged.replacedStaticRootChildren.has(route.name)
        ) {
          nextManaged.replacedStaticRootChildren.set(route.name, existingRoute);
        }
        root.children[existingIndex] = route;
      } else {
        root.children?.push(route);
        nextManaged.rootChildren.add(route);
        if (route.name !== undefined) {
          nextManaged.rootChildNames.add(route.name);
        }
      }
    } else {
      const remove = router.addRoute(route);
      nextManaged.standaloneRemovers.push({
        name: route.name,
        remove: isFunction(remove) ? remove : undefined,
      });
    }
  });

  managedAccessibleRoutesMap.set(router, nextManaged);

  if (root) {
    if (root.name) {
      router.removeRoute(root.name);
    }
    router.addRoute(root);
  }

  // 生成菜单
  const accessibleMenus = generateMenus(accessibleRoutes, options.router);

  return { accessibleMenus, accessibleRoutes };
}

/**
 * Generate routes
 * @param mode
 * @param options
 */
async function generateRoutes(
  mode: AccessModeType,
  options: GenerateMenuAndRoutesOptions,
) {
  const { forbiddenComponent, roles, routes } = options;

  let resultRoutes: RouteRecordRaw[] = routes;
  switch (mode) {
    case 'backend': {
      resultRoutes = await generateRoutesByBackend(options);
      break;
    }
    case 'frontend': {
      resultRoutes = await generateRoutesByFrontend(
        routes,
        roles || [],
        forbiddenComponent,
      );
      break;
    }
    case 'mixed': {
      const [frontend_resultRoutes, backend_resultRoutes] = await Promise.all([
        generateRoutesByFrontend(routes, roles || [], forbiddenComponent),
        generateRoutesByBackend(options),
      ]);
      resultRoutes = mergeRoutesByName(
        backend_resultRoutes,
        frontend_resultRoutes,
      );
      break;
    }
  }

  /**
   * 调整路由树，做以下处理：
   * 1. 对未添加redirect的路由添加redirect
   * 2. 将懒加载的组件名称修改为当前路由的名称（如果启用了keep-alive的话）
   */
  resultRoutes = mapTree(resultRoutes, (route, parent) => {
    // 重新包装component，使用与路由名称相同的name以支持keep-alive的条件缓存。
    if (
      route.meta?.keepAlive &&
      isFunction(route.component) &&
      route.name &&
      isString(route.name)
    ) {
      const originalComponent = route.component as () => Promise<{
        default: Component | DefineComponent;
      }>;
      route.component = async () => {
        const component = await originalComponent();
        if (!component.default) return component;
        return defineComponent({
          name: route.name as string,
          setup(props, { attrs, slots }) {
            return () => h(component.default, { ...props, ...attrs }, slots);
          },
        });
      };
    }

    // 如果有redirect或者没有子路由，则直接返回
    if (route.redirect || !route.children || route.children.length === 0) {
      return route;
    }
    const firstChild = route.children[0];

    if (!firstChild?.path || firstChild.path.startsWith('/')) {
      return route;
    }

    // fork 定制：如果第一个子路由是动态路由（如 :id），说明当前路由本身是一个
    // “列表+详情”页面（渲染自身组件），不应自动重定向到未填充的动态参数，
    // 否则地址栏会出现字面量 ":id" 或匹配失败导致 404。
    // 详见对上游重构 commit f00a8812 的修复。
    if (firstChild.path.startsWith(':')) {
      return route;
    }

    // 拼接子路由的重定向绝对路径。
    // - 当 parent.redirect 为字符串时，它已经是累计好的绝对路径，直接替换最后一段
    //   即可正确支持任意层级的深层嵌套（如 /demos/nested/menu2/menu2-1）。
    // - fork 定制：后端菜单可能传入对象形式的 redirect（如 { name }），无法 split，
    //   此时回退到使用 parent.path 拼接（这类 parent 为顶级路由，path 为绝对路径）。
    if (parent && parent.redirect && isString(parent.redirect)) {
      const parentSplit = parent.redirect.split('/');
      parentSplit.splice(-1, 2, route.path, firstChild.path);
      const redirectPath = parentSplit.join('/');
      route.redirect = redirectPath;
    } else if (parent && parent.redirect) {
      route.redirect = `${parent.path}/${route.path}/${firstChild.path}`;
    } else {
      route.redirect = `${route.path}/${firstChild.path}`;
    }

    return route;
  });

  return resultRoutes;
}

/**
 * 根据 name 合并前后端路由
 * @param baseRoutes 后端路由
 * @param extraRoutes 前端路由
 */
function mergeRoutesByName(
  baseRoutes: RouteRecordRaw[],
  extraRoutes: RouteRecordRaw[],
): RouteRecordRaw[] {
  const result: RouteRecordRaw[] = [];
  const routeMap = new Map<string, RouteRecordRaw>();

  for (const route of baseRoutes) {
    const clone = { ...route };
    result.push(clone);
    if (clone.name && isString(clone.name)) {
      routeMap.set(clone.name, clone);
    }
  }

  for (const route of extraRoutes) {
    if (route.name && isString(route.name) && routeMap.has(route.name)) {
      const existing = routeMap.get(route.name);
      if (!existing) {
        continue;
      }
      const existingChildren = existing.children ?? [];
      const routeChildren = route.children ?? [];

      const merged = {
        ...route,
        ...existing, // keep backend as base
        meta: {
          ...route.meta,
          ...existing.meta, // backend meta wins on conflicts
        },
      } as RouteRecordRaw;

      if (existingChildren.length > 0 || routeChildren.length > 0) {
        merged.children = mergeRoutesByName(existingChildren, routeChildren);
      }

      Object.assign(existing, merged);
    } else {
      const clone = { ...route };
      result.push(clone);
      if (clone.name && isString(clone.name)) {
        routeMap.set(clone.name, clone);
      }
    }
  }

  return result;
}

export { generateAccessible };
