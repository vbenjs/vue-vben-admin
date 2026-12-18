import { describe, expect, it } from 'vitest';

import { tailwindcss } from './tailwindcss';

describe('tailwindcss oxlint config', () => {
  it('keeps collapse off for enforce-canonical-classes', () => {
    expect(
      tailwindcss.rules?.['better-tailwindcss/enforce-canonical-classes'],
    ).toEqual(['warn', { collapse: false }]);
  });
});
