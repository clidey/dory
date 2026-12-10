import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Plugin, ResolvedConfig, UserConfig } from 'vite';
import { preact } from './preact';

const plugins = ((await preact()) as unknown[]).flat(3) as Plugin[];
const named = (name: string) => plugins.find(plugin => plugin?.name === name)!;

describe('preact plugin', () => {
  it('compiles JSX for Preact and resolves React imports to preact/compat', () => {
    const config = (named('dory-preact-config').config as () => UserConfig)();
    expect(config.oxc).toEqual({ jsx: { runtime: 'automatic', importSource: 'preact' } });
    expect(config.resolve?.alias).toMatchObject({
      react: 'preact/compat',
      'react-dom': 'preact/compat',
      'react/jsx-runtime': 'preact/jsx-runtime',
    });
  });

  it('loads preact/debug with the entry module index.html imports, in the dev server only', () => {
    const debug = named('dory-preact-debug');
    expect(debug.apply).toBe('serve');
    (debug.configResolved as (config: ResolvedConfig) => void)({ root: '/site' } as ResolvedConfig);
    const resolveId = debug.resolveId as (id: string, importer?: string) => undefined;
    const transform = debug.transform as (code: string, id: string) => string | undefined;

    resolveId('/src/other.tsx', '/site/src/main.tsx');
    expect(transform('code', '/site/src/other.tsx')).toBeUndefined();

    resolveId('/src/main.tsx?v=1', '/site/index.html');
    expect(transform('code', '/site/src/main.tsx?v=1')).toBe('import "preact/debug";\ncode');
    // Only the first module the page imports is the entry.
    resolveId('/src/second.tsx', '/site/index.html');
    expect(transform('code', '/site/src/second.tsx')).toBeUndefined();
  });

  it('keeps the unused prerender chain out of the package', () => {
    const manifest = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
    expect(manifest).not.toContain('@preact/preset-vite');
  });
});
