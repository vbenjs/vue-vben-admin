import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadAndConvertEnv } from './env';

let projectDir: string;
let previousCwd: string;

async function useEnvFile(content: string) {
  await writeFile(join(projectDir, '.env'), content, 'utf8');
}

beforeEach(async () => {
  projectDir = await mkdtemp(join(tmpdir(), 'vben-env-'));
  previousCwd = process.cwd();
  process.chdir(projectDir);
});

afterEach(async () => {
  process.chdir(previousCwd);
  await rm(projectDir, { force: true, recursive: true });
});

describe('loadAndConvertEnv', () => {
  it('binds the dev server to the loopback interface by default', async () => {
    await useEnvFile('VITE_PORT=5666\n');

    const { devHost, port } = await loadAndConvertEnv('VITE_', ['.env']);

    expect(devHost).toBe('127.0.0.1');
    expect(port).toBe(5666);
  });

  it('lets VITE_DEV_HOST expose the dev server on purpose', async () => {
    await useEnvFile('VITE_DEV_HOST=0.0.0.0\n');

    const { devHost } = await loadAndConvertEnv('VITE_', ['.env']);

    expect(devHost).toBe('0.0.0.0');
  });
});
