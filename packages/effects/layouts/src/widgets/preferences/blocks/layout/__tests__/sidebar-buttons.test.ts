import { describe, expect, it } from 'vitest';

import {
  resolveSidebarButtons,
  resolveSidebarButtonVisibility,
} from '../sidebar-buttons';

describe('resolveSidebarButtons', () => {
  it('reflects the persisted visibility preferences', () => {
    expect(
      resolveSidebarButtons({ collapsedButton: true, fixedButton: true }),
    ).toEqual(['collapsed', 'fixed']);
    expect(
      resolveSidebarButtons({ collapsedButton: false, fixedButton: true }),
    ).toEqual(['fixed']);
    expect(resolveSidebarButtons({})).toEqual([]);
  });
});

describe('resolveSidebarButtonVisibility', () => {
  it('maps the checkbox selection back to the preferences', () => {
    expect(resolveSidebarButtonVisibility(['collapsed', 'fixed'])).toEqual({
      collapsedButton: true,
      fixedButton: true,
    });
    expect(resolveSidebarButtonVisibility(['fixed'])).toEqual({
      collapsedButton: false,
      fixedButton: true,
    });
    expect(resolveSidebarButtonVisibility([])).toEqual({
      collapsedButton: false,
      fixedButton: false,
    });
  });

  it('treats a missing selection as hidden', () => {
    expect(resolveSidebarButtonVisibility(undefined)).toEqual({
      collapsedButton: false,
      fixedButton: false,
    });
  });

  it('round-trips with resolveSidebarButtons', () => {
    for (const visibility of [
      { collapsedButton: true, fixedButton: true },
      { collapsedButton: true, fixedButton: false },
      { collapsedButton: false, fixedButton: true },
      { collapsedButton: false, fixedButton: false },
    ]) {
      expect(
        resolveSidebarButtonVisibility(resolveSidebarButtons(visibility)),
      ).toEqual(visibility);
    }
  });
});
