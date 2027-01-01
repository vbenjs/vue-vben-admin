import type { ComputedRef } from 'vue';

import type { MenuRecordRaw } from '@vben/types';

import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { preferences } from '@vben/preferences';
import { useAccessStore } from '@vben/stores';
import { findRootMenuByPath } from '@vben/utils';

import { useNavigation } from './use-navigation';

function useExtraMenu(useRootMenus?: ComputedRef<MenuRecordRaw[]>) {
  const accessStore = useAccessStore();
  const { navigation, willOpenedByWindow } = useNavigation();

  const menus = computed(() => useRootMenus?.value ?? accessStore.accessMenus);

  /** 记录当前顶级菜单下哪个子菜单最后激活 */
  const defaultSubMap = new Map<string, string>();
  const extraRootMenus = ref<MenuRecordRaw[]>([]);
  const lastMatchedRootPath = ref('');
  const route = useRoute();
  const extraMenus = ref<MenuRecordRaw[]>([]);
  const sidebarExtraVisible = ref<boolean>(false);
  const extraActiveMenu = ref('');
  const parentLevel = computed(() =>
    preferences.app.layout === 'header-mixed-nav' ? 1 : 0,
  );

  /**
   * 选择混合菜单事件
   * @param menu
   */
  const handleMixedMenuSelect = async (menu: MenuRecordRaw) => {
    const _extraMenus = menu?.children ?? [];
    const hasChildren = _extraMenus.length > 0;

    if (!willOpenedByWindow(menu.path)) {
      extraMenus.value = _extraMenus ?? [];
      extraActiveMenu.value = menu.parents?.[parentLevel.value] ?? menu.path;
      sidebarExtraVisible.value = hasChildren;
    }

    if (!hasChildren) {
      await navigation(menu.path);
    } else if (preferences.sidebar.autoActivateChild) {
      await navigation(
        defaultSubMap.has(menu.path)
          ? (defaultSubMap.get(menu.path) as string)
          : menu.path,
      );
    }
  };

  /**
   * 选择默认菜单事件
   * @param menu
   * @param rootMenu
   */
  const handleDefaultSelect = async (
    menu: MenuRecordRaw,
    rootMenu?: MenuRecordRaw,
  ) => {
    extraMenus.value = rootMenu?.children ?? extraRootMenus.value ?? [];
    extraActiveMenu.value = menu.parents?.[parentLevel.value] ?? menu.path;

    if (preferences.sidebar.expandOnHover) {
      sidebarExtraVisible.value = extraMenus.value.length > 0;
    }
  };

  /**
   * 解析当前路径所属的一级菜单。
   * 默认子路由 path 为 '' 时（如 /cards），父子菜单路径相同，findMenuByPath 会先命中
   * 一级菜单自身，而一级菜单没有 parents，rootMenu 解析不出来会导致二级菜单为空。
   */
  function resolveRootMenu(currentPath: string, level = 0) {
    const { findMenu, rootMenu, rootMenuPath } = findRootMenuByPath(
      menus.value,
      currentPath,
      level,
    );
    const resolved =
      rootMenu ?? menus.value.find((item) => item.path === currentPath);
    return {
      findMenu,
      rootMenu: resolved,
      rootMenuPath: rootMenuPath ?? resolved?.path,
    };
  }

  /**
   * 侧边菜单鼠标移出事件
   */
  const handleSideMouseLeave = () => {
    if (preferences.sidebar.expandOnHover) {
      return;
    }

    const { findMenu, rootMenu, rootMenuPath } = resolveRootMenu(
      route.meta?.activePath || route.path,
      parentLevel.value,
    );
    if (!rootMenuPath && !findMenu) {
      // 路由不在菜单树里：恢复上一次匹配到的分区，而不是保留悬停预览
      if (extraRootMenus.value.length > 0) {
        extraMenus.value = extraRootMenus.value;
        extraActiveMenu.value = lastMatchedRootPath.value;
        sidebarExtraVisible.value = true;
      }
      return;
    }
    extraActiveMenu.value = rootMenuPath ?? findMenu?.path ?? '';
    extraMenus.value = rootMenu?.children ?? [];
  };

  const handleMenuMouseEnter = (menu: MenuRecordRaw) => {
    if (!preferences.sidebar.expandOnHover) {
      const { findMenu } = findRootMenuByPath(menus.value, menu.path);
      extraMenus.value = findMenu?.children ?? [];
      extraActiveMenu.value = menu.parents?.[parentLevel.value] ?? menu.path;
      sidebarExtraVisible.value = extraMenus.value.length > 0;
    }
  };

  function calcExtraMenus(path: string) {
    const currentPath = route.meta?.activePath || path;
    const { findMenu, rootMenu, rootMenuPath } = resolveRootMenu(
      currentPath,
      parentLevel.value,
    );
    if (!rootMenuPath && !findMenu) {
      // 当前路由不在菜单树里（例如用户下拉进入的 /profile）：保留上一次的二级菜单，
      // 否则 header 混合布局的侧边栏会整体消失。
      return;
    }
    lastMatchedRootPath.value = rootMenuPath ?? findMenu?.path ?? '';
    extraRootMenus.value = rootMenu?.children ?? [];
    if (rootMenuPath) defaultSubMap.set(rootMenuPath, currentPath);
    extraActiveMenu.value = rootMenuPath ?? findMenu?.path ?? '';
    extraMenus.value = rootMenu?.children ?? [];
    sidebarExtraVisible.value = extraMenus.value.length > 0;
  }

  // 悬停时 layout-sidebar 会直接把 sidebarExtraVisible 置真，没有二级菜单时必须压回去，
  // 否则空面板仍会展开并遮挡正文
  watch([sidebarExtraVisible, extraMenus], ([visible, items]) => {
    if (visible && items.length === 0) {
      sidebarExtraVisible.value = false;
    }
  });

  watch(
    () =>
      [
        route.path,
        preferences.app.layout,
        preferences.sidebar.expandOnHover,
        menus.value,
      ] as const,
    ([path]) => {
      calcExtraMenus(path || '');
    },
    { immediate: true },
  );

  return {
    extraActiveMenu,
    extraMenus,
    handleDefaultSelect,
    handleMenuMouseEnter,
    handleMixedMenuSelect,
    handleSideMouseLeave,
    sidebarExtraVisible,
  };
}

export { useExtraMenu };
