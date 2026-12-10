import path from 'node:path';
import prefresh from '@prefresh/vite';
import { normalizePath, type Plugin, type PluginOption, type ResolvedConfig } from 'vite';

/**
 * Preact for Vite: JSX through the automatic runtime, React imports resolved
 * to preact/compat, hot reload, and preact/debug in the dev server.
 *
 * It does what Dory used from @preact/preset-vite. That preset also bundles a
 * prerender plugin Dory never enabled, and with it an HTML parser and CSS
 * selector libraries that every Dory install had to download.
 */
export async function preact(): Promise<PluginOption[]> {
  // @prefresh/vite 4 resolves its plugin asynchronously and, on Vite 8, uses
  // Oxc. Passing parserPlugins would switch it to Babel, which isn't installed.
  return [preactConfig(), preactDebug(), await prefresh()];
}

function preactConfig(): Plugin {
  return {
    name: 'dory-preact-config',
    enforce: 'pre',
    config() {
      return {
        resolve: {
          alias: {
            'react-dom/test-utils': 'preact/test-utils',
            'react-dom': 'preact/compat',
            'react/jsx-runtime': 'preact/jsx-runtime',
            react: 'preact/compat',
          },
        },
        oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
        optimizeDeps: {
          include: ['preact', 'preact/jsx-runtime', 'preact/jsx-dev-runtime', 'preact/debug', 'preact/devtools'],
          rolldownOptions: { transform: { jsx: { runtime: 'automatic' } } },
        },
        build: {
          rollupOptions: {
            onwarn(warning, warn) {
              // "use client" directives come from node_modules and are not actionable.
              if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('use client')) return;
              warn(warning);
            },
          },
        },
      };
    },
  };
}

/** Loads preact/debug with the first module index.html imports, in the dev server only. */
function preactDebug(): Plugin {
  let config: ResolvedConfig;
  let entry = '';
  return {
    name: 'dory-preact-debug',
    enforce: 'pre',
    apply: 'serve',
    configResolved(resolved) {
      config = resolved;
    },
    resolveId(url, importer = '') {
      const id = url.split('?', 1)[0];
      if (!entry && importer.endsWith('.html') && /\.[cm]?[tj]sx?$/.test(id) && !id.includes('node_modules')) {
        entry = normalizePath(path.join(config.root, id));
      }
      return undefined;
    },
    transform(code, url) {
      if (entry && url.split('?', 1)[0] === entry) return `import "preact/debug";\n${code}`;
      return undefined;
    },
  };
}
