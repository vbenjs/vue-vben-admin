import type { RouteLocationNormalizedLoaded } from 'vue-router';

import type { IBreadcrumb } from '@vben-core/shadcn-ui';

type MatchedRoute = RouteLocationNormalizedLoaded['matched'][number];

interface BuildBreadcrumbItemsOptions {
  hideWhenOnlyOne?: boolean;
  showHome?: boolean;
  translate: (key: string) => string;
}

/**
 * 把路由匹配记录转换成面包屑项。
 *
 * 单独放在这里是为了能直接测：组件里的 computed 依赖 $t 与 router，
 * 而“首页项有没有标题”这类问题不需要渲染就能判断。
 */
export function buildBreadcrumbItems(
  matched: MatchedRoute[],
  {
    hideWhenOnlyOne = false,
    showHome = false,
    translate,
  }: BuildBreadcrumbItemsOptions,
): IBreadcrumb[] {
  const items: IBreadcrumb[] = [];

  for (const match of matched) {
    const { meta, path } = match;
    const { hideChildrenInMenu, hideInBreadcrumb, icon, name, title } =
      meta || {};
    if (hideInBreadcrumb || hideChildrenInMenu || !path) {
      continue;
    }

    items.push({
      icon,
      path,
      title: title ? translate((title || name) as string) : '',
    });
  }

  if (showHome) {
    // 首页项必须带标题：showIcon 为 false 时组件不渲染图标，
    // 没有标题就会留下一个空白但可点击的面包屑项。
    items.unshift({
      icon: 'mdi:home-outline',
      isHome: true,
      path: '/',
      title: translate('common.home'),
    });
  }

  if (hideWhenOnlyOne && items.length === 1) {
    return [];
  }

  return items;
}
