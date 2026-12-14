import type { RouteLocationNormalizedLoaded } from 'vue-router';

import { describe, expect, it, vi } from 'vitest';

import { buildBreadcrumbItems } from '../breadcrumb-items';

type MatchedRoute = RouteLocationNormalizedLoaded['matched'][number];

function match(meta: Record<string, any>, path = '/dashboard'): MatchedRoute {
  return { meta, path } as MatchedRoute;
}

function translate(key: string) {
  return key === 'common.home' ? '首页' : `t:${key}`;
}

describe('buildBreadcrumbItems', () => {
  it('gives the home item a title so it is never blank', () => {
    const items = buildBreadcrumbItems([], { showHome: true, translate });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ isHome: true, path: '/' });
    // 组件在 showIcon=false 时不渲染图标，此时只能靠 title 显示文字
    expect(items[0]?.title).toBe('首页');
    expect(items[0]?.title).not.toBe('');
  });

  it('keeps the home item in front of the matched routes', () => {
    const items = buildBreadcrumbItems([match({ title: 'Dashboard' })], {
      showHome: true,
      translate,
    });

    expect(items.map((item) => item.title)).toEqual(['首页', 't:Dashboard']);
  });

  it('translates route titles and tolerates a missing one', () => {
    const items = buildBreadcrumbItems(
      [match({ title: 'Dashboard' }), match({}, '/no-title')],
      { translate },
    );

    expect(items.map((item) => item.title)).toEqual(['t:Dashboard', '']);
  });

  it('skips routes hidden from the breadcrumb or without a path', () => {
    const items = buildBreadcrumbItems(
      [
        match({ hideInBreadcrumb: true, title: 'Hidden' }),
        match({ hideChildrenInMenu: true, title: 'MenuHidden' }),
        match({ title: 'NoPath' }, ''),
        match({ title: 'Visible' }, '/visible'),
      ],
      { translate },
    );

    expect(items.map((item) => item.title)).toEqual(['t:Visible']);
  });

  it('collapses a breadcrumb that only contains the home item', () => {
    expect(
      buildBreadcrumbItems([], {
        hideWhenOnlyOne: true,
        showHome: true,
        translate,
      }),
    ).toEqual([]);
  });

  it('keeps the home item when hideWhenOnlyOne has more items to show', () => {
    const translateSpy = vi.fn(translate);
    const items = buildBreadcrumbItems([match({ title: 'Dashboard' })], {
      hideWhenOnlyOne: true,
      showHome: true,
      translate: translateSpy,
    });

    expect(items).toHaveLength(2);
    expect(translateSpy).toHaveBeenCalledWith('common.home');
  });
});
