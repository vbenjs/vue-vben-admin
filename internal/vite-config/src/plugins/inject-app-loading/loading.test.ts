/// <reference lib="dom" />

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, expect, it } from 'vitest';

const theme = readFileSync(
  join(
    import.meta.dirname,
    '../../../../../packages/@core/base/design/src/design-tokens/default.css',
  ),
  'utf8',
);

afterEach(() => {
  document.body.replaceChildren();
});

it.each(['default-loading.html', 'default-loading-antd.html'])(
  '%s uses the default app font before the theme loads',
  (file) => {
    document.body.innerHTML = readFileSync(
      join(import.meta.dirname, file),
      'utf8',
    );
    const title = document.querySelector('#__app-loading__ .title');
    expect.assert(title);
    const initialFont = getComputedStyle(title).fontFamily;

    const style = document.createElement('style');
    style.textContent = `${theme} html { font-family: var(--font-family); }`;
    document.body.append(style);

    const appFont = getComputedStyle(document.documentElement).fontFamily;
    expect(appFont).toBeTruthy();
    expect(initialFont).toBe(appFont);
    expect(getComputedStyle(title).fontFamily).toBe(appFont);
  },
);
