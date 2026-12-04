import { describe, expect, it } from 'vitest';

import { localeDirection } from './i18n';

describe('localeDirection', () => {
  it('uses rtl for right-to-left language ids', () => {
    expect(localeDirection('ar-EG')).toBe('rtl');
    expect(localeDirection('ar')).toBe('rtl');
    expect(localeDirection('he-IL')).toBe('rtl');
    expect(localeDirection('fa')).toBe('rtl');
    expect(localeDirection('ur-PK')).toBe('rtl');
  });

  it('uses ltr for other language ids', () => {
    expect(localeDirection('en-US')).toBe('ltr');
    expect(localeDirection('zh-CN')).toBe('ltr');
    expect(localeDirection('zh-TW')).toBe('ltr');
    expect(localeDirection('arm')).toBe('ltr');
  });
});
