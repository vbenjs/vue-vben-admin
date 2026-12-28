import type { MenuRecordRaw } from '@vben/types';

import { computed, onBeforeMount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { preferences, usePreferences } from '@vben/preferences';
import { useAccessStore } from '@vben/stores';
import { findRootMenuByPath } from '@vben/utils';

import { useNavigation } from './use-navigation';

function useMixedMenu() {
  const { navigation, willOpenedByWindow } = useNavigation();
  const accessStore = useAccessStore();
  const route = useRoute();
  const router = useRouter();
  const splitSideMenus = ref<MenuRecordRaw[]>([]);
  const rootMenuPath = ref<string>('');
  const mixedRootMenuPath = ref<string>('');
  const mixExtraMenus = ref<MenuRecordRaw[]>([]);
  /** 记录当前顶级菜单下哪个子菜单最后激活 */
  const defaultSubMap = new Map<string, string>();
  const { isMixedNav, isHeaderMixedNav, isMobile } = usePreferences();

  const needSplit = computed(
    () =>
      !isMobile.value &&
      ((preferences.navigation.split && isMixedNav.value) ||
        isHeaderMixedNav.value),
  );

  /**
   * 当前路由是否要求隐藏侧边栏（meta.hideSidebar）。
   * 路由 meta 沿匹配链合并，因此子路由会继承父路由的声明。
   */
  const hideSidebar = computed(() => Boolean(route.meta?.hideSidebar));

  /**
   * 顶栏的「折叠/展开侧边栏」按钮是否可用。
   * 侧边栏被路由隐藏时按钮没有意义，一并隐藏。
   */
  const headerToggleSidebar = computed(
    () => preferences.widget.sidebarToggle && !hideSidebar.value,
  );

  const sidebarVisible = computed(() => {
    if (hideSidebar.value) {
      return false;
    }
    const enableSidebar = preferences.sidebar.enable;
    if (needSplit.value) {
      return enableSidebar && splitSideMenus.value.length > 0;
    }
    return enableSidebar;
  });
  const menus = computed(() => accessStore.accessMenus);

  /**
   * 头部菜单
   */
  const headerMenus = computed(() => {
    if (!needSplit.value) {
      return menus.value;
    }
    return menus.value.map((item) => {
      return {
        ...item,
        children: [],
      };
    });
  });

  /**
   * 侧边菜单
   */
  const sidebarMenus = computed(() => {
    return needSplit.value ? splitSideMenus.value : menus.value;
  });

  const mixHeaderMenus = computed(() => {
    return isHeaderMixedNav.value ? sidebarMenus.value : headerMenus.value;
  });

  /**
   * 侧边菜单激活路径
   */
  const sidebarActive = computed(() => {
    return (route?.meta?.activePath as string) ?? route.path;
  });

  /**
   * 头部菜单激活路径
   */
  const headerActive = computed(() => {
    if (!needSplit.value) {
      return route.meta?.activePath ?? route.path;
    }
    return rootMenuPath.value;
  });

  /**
   * 从声明 hideSidebar 的页面恢复侧边栏时的导航目标：
   * defaultSubMap 记住的子页面若自身也声明了 hideSidebar，导航过去侧边栏
   * 依旧隐藏（路由 meta 是静态的，落地不会改变），此时退回顶级菜单自身的路径。
   * @param key 顶级菜单路径
   * @returns 能恢复侧边栏的导航目标
   */
  const resolveSidebarRestoringTarget = (key: string): string => {
    const remembered = defaultSubMap.get(key);
    if (
      remembered &&
      remembered !== key &&
      !router.resolve(remembered).meta?.hideSidebar
    ) {
      return remembered;
    }
    return key;
  };

  /**
   * 菜单点击事件处理
   * @param key 菜单路径
   * @param mode 菜单模式
   */
  const handleMenuSelect = (key: string, mode?: string) => {
    if (!needSplit.value || mode === 'vertical') {
      void navigation(key);
      return;
    }
    const rootMenu = menus.value.find((item) => item.path === key);
    const _splitSideMenus = rootMenu?.children ?? [];

    if (!willOpenedByWindow(key)) {
      rootMenuPath.value = rootMenu?.path ?? '';
      splitSideMenus.value = _splitSideMenus;
    }

    // 当前路由声明了 hideSidebar 时，侧边栏的可见性取决于路由跳转：
    // 点击顶级菜单若只切换 splitSideMenus（autoActivateChild 为 false），
    // 路由不变，侧边栏就永远无法恢复，因此这里必须导航。
    if (_splitSideMenus.length === 0 || hideSidebar.value) {
      void navigation(resolveSidebarRestoringTarget(key));
    } else if (rootMenu && preferences.sidebar.autoActivateChild) {
      void navigation(
        defaultSubMap.has(rootMenu.path)
          ? (defaultSubMap.get(rootMenu.path) as string)
          : rootMenu.path,
      );
    }
  };

  /**
   * 侧边菜单展开事件
   * @param key 路由路径
   * @param parentsPath 父级路径
   */
  const handleMenuOpen = (key: string, parentsPath: string[]) => {
    if (parentsPath.length <= 1 && preferences.sidebar.autoActivateChild) {
      void navigation(
        defaultSubMap.has(key) ? (defaultSubMap.get(key) as string) : key,
      );
    }
  };

  /**
   * 计算侧边菜单
   * @param path 路由路径
   * @returns 当前路径是否命中菜单树
   */
  function calcSideMenus(path: string = route.path): boolean {
    let { rootMenu } = findRootMenuByPath(menus.value, path);
    if (!rootMenu) {
      rootMenu = menus.value.find((item) => item.path === path);
    }
    if (!rootMenu) {
      // 当前路由不在菜单树里（例如用户下拉进入的 /profile）：保留上一次的侧边菜单，
      // 否则混合布局的侧边栏会整体消失。
      return false;
    }
    const result = findRootMenuByPath(rootMenu.children || [], path, 1);
    mixedRootMenuPath.value = result.rootMenuPath ?? '';
    mixExtraMenus.value = result.rootMenu?.children ?? [];
    rootMenuPath.value = rootMenu.path;
    splitSideMenus.value = rootMenu.children ?? [];
    return true;
  }

  watch(
    () => route.path,
    (path) => {
      const currentPath = route?.meta?.activePath ?? route?.meta?.link ?? path;
      if (willOpenedByWindow(currentPath)) {
        return;
      }
      // 未命中菜单的路径不能记进 defaultSubMap，否则 autoActivateChild 会把菜单外的页面当成默认子页。
      if (calcSideMenus(currentPath) && rootMenuPath.value) {
        defaultSubMap.set(rootMenuPath.value, currentPath);
      }
    },
    { immediate: true },
  );

  // 初始化计算侧边菜单
  onBeforeMount(() => {
    calcSideMenus(route.meta?.activePath || route.path);
  });

  return {
    handleMenuSelect,
    handleMenuOpen,
    headerActive,
    headerMenus,
    sidebarActive,
    sidebarMenus,
    mixHeaderMenus,
    mixExtraMenus,
    headerToggleSidebar,
    hideSidebar,
    sidebarVisible,
  };
}

export { useMixedMenu };
