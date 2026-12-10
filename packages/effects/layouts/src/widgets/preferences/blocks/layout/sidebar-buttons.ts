/**
 * “显示按钮”复选框的取值与持久化偏好（sidebar.collapsedButton / sidebar.fixedButton）
 * 之间的转换。此前复选框把选中项存在组件内部的 `sidebarButtons` 里，默认空数组，
 * 而偏好默认是 true，导致按钮已显示但复选框不亮（#8549）。
 */

export interface SidebarButtonVisibility {
  collapsedButton?: boolean;
  fixedButton?: boolean;
}

/**
 * 依据持久化的按钮可见性偏好，计算“显示按钮”复选框应选中哪些项。
 */
export function resolveSidebarButtons(
  visibility: SidebarButtonVisibility,
): string[] {
  const buttons: string[] = [];
  if (visibility.collapsedButton) {
    buttons.push('collapsed');
  }
  if (visibility.fixedButton) {
    buttons.push('fixed');
  }
  return buttons;
}

/**
 * 把“显示按钮”复选框的选中项写回持久化的按钮可见性偏好。
 */
export function resolveSidebarButtonVisibility(
  buttons?: string[],
): Required<SidebarButtonVisibility> {
  return {
    collapsedButton: buttons?.includes('collapsed') ?? false,
    fixedButton: buttons?.includes('fixed') ?? false,
  };
}
