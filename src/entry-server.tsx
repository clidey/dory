import type { ComponentType } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { Router } from 'wouter-preact';
import { MDXProvider } from '@mdx-js/preact';
import { ThemeProvider, Toaster } from '@clidey/ux';
import * as mdxComponents from './mdx/mdx';
import docsConfig from '../docs/dory.json' with { type: 'json' };
import type { DoryConfig } from './types/config';
import { PageMeta } from './ui/page-meta';
import { Header } from './ui/header';
import { Navigation } from './components/navigation';
import { Breadcrumb } from './ui/breadcrumb';
import { PageFeedback } from './ui/page-feedback';
import { PageFooter } from './ui/page-footer';
import { PrevNextLinks } from './ui/prev-next-link';
import { TableOfContents } from './ui/table-of-content';
import { DocsPageFrame } from './ui/docs-page-frame';
import { getDashboardPath, getNavigationForPath } from './components/store';
import { BASE_PATH, withBase } from './utils/base-path';

const config = docsConfig as DoryConfig;

if (!config.navigation?.tabs) {
  console.warn('dory.json has no navigation.tabs — SSR navigation will be empty.');
}

function pathFromFilename(filename: string): string {
  const path = filename
    .replace(/^.*?docs/, '')
    .replace(/\/?index\.mdx$/, '/')
    .replace(/\.mdx$/, '')
    .toLowerCase();
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

const pages = import.meta.glob('../docs/**/*.mdx');
const allPages = Object.fromEntries(
  Object.entries(pages).map(([path, loader]) => [pathFromFilename(path), loader])
);

export async function render(routePath: string, frontmatter?: Record<string, any>[]): Promise<string> {
  const loader = allPages[routePath];
  if (!loader) return '';

  try {
    const module = await loader() as { default: ComponentType };
    const Content = module.default;

    const navigation = getNavigationForPath(routePath);
    const titles = new Map(frontmatter?.map(page => [page.path, page.title]));
    for (const tab of navigation) {
      for (const group of tab.groups) {
        for (const page of group.pages) page.title = titles.get(page.href) ?? page.title;
      }
    }
    const pageFm = frontmatter?.find(fm => fm.path === routePath);

    // Find group/page titles (Layout uses swapped names: "title: group, group: title")
    let groupTitle = '';
    const currentTab = navigation.find(tab =>
      tab.groups.some(group =>
        group.pages.some(page => page.href === routePath)
      )
    );
    if (currentTab) {
      for (const group of currentTab.groups) {
        if (group.pages.some(p => p.href === routePath)) {
          groupTitle = group.title;
        }
      }
    }

    const isOpenAPIPage = Boolean(pageFm?.openapi);
    const isDashboard = routePath === getDashboardPath(routePath);

    return renderToString(
      <ThemeProvider>
        <Toaster />
        <Router base={BASE_PATH} ssrPath={withBase(routePath)}>
          <MDXProvider components={mdxComponents}>
            <DocsPageFrame
              header={<Header ssr />}
              sidebar={!isDashboard && <Navigation frontmatter={frontmatter} />}
              breadcrumb={<Breadcrumb group={groupTitle} title={pageFm?.title} />}
              title={pageFm?.title}
              lead={pageFm?.lead}
              meta={<PageMeta meta={pageFm?.meta} />}
              content={<div class="h-full antialiased"><div class="flex min-h-full"><Content /></div></div>}
              afterContent={<><PageFeedback pathname={routePath} /><PrevNextLinks navigation={navigation} /><PageFooter /></>}
              toc={!isOpenAPIPage && !isDashboard && <TableOfContents />}
              wide={isOpenAPIPage || isDashboard}
            />
          </MDXProvider>
        </Router>
      </ThemeProvider>
    );
  } catch (error) {
    console.warn(`SSR render failed for ${routePath}:`, error);
    return '';
  }
}
