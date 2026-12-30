import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Navigation } from '../components/navigation';
import { ALL_NAVIGATION, ALL_PAGES, ALL_OPENAPI, completeFrontMatter, loadMDXFrontMatterForPath, loadAllMDXFrontMatter, preloadFrontmatter, ALL_ASYNCAPI, isFrontmatterReady, getDashboardPath, getNavigationForPath } from '../components/store';
import docsConfig from '../../docs/dory.json' with { type: 'json' };
import type { DoryConfig } from '../types/config';
import { usePathname } from '../components/hooks';
import { OpenAPI } from '../mdx/open-api';
import { AsyncAPI } from '../mdx/async-api';
import { Header } from './header';
import { PrevNextLinks } from './prev-next-link';
import { PageMeta } from './page-meta';
import { Breadcrumb } from './breadcrumb';
import { PageActions } from './page-actions';
import { PageFeedback } from './page-feedback';
import { PageFooter } from './page-footer';
import { TableOfContents } from './table-of-content';
import { DocsPageFrame } from './docs-page-frame';
import { Loading } from '../components/loading';
import { useIsEmbedded } from '../components/hooks';
import { ErrorBoundary } from '../components/error-boundary';
import { contentScope } from '../utils/content-scope';
import { buildPageMetadata, notFoundSocialImage, type SeoPage } from '../utils/seo';
import { applyPageMetadata } from '../utils/seo-client';

const config = docsConfig as DoryConfig;

function embedParentOrigin(): string | null {
  try {
    const value = new URLSearchParams(window.location.search).get('parentOrigin');
    if (!value) return null;
    const origin = new URL(value);
    if (origin.origin !== value || !['http:', 'https:'].includes(origin.protocol)) return null;
    return origin.origin === window.location.origin || config.embed?.security?.allowedOrigins?.includes(origin.origin)
      ? origin.origin : null;
  } catch { return null; }
}

interface LayoutProps {
  children: ComponentChildren;
}

/**
 * Main documentation layout: header, sidebar navigation, breadcrumb and page
 * actions, article content, feedback, prev/next cards, footer, and the
 * "On this page" rail.
 *
 * src/entry-server.tsx also uses DocsPageFrame for prerendering.
 */
export default function Layout({ children }: LayoutProps) {
  const [loading, setLoading] = useState(!isFrontmatterReady());
  const rawPathname = usePathname();
  const pathname = rawPathname === '/' && !ALL_PAGES['/'] ? ALL_NAVIGATION[0]?.groups[0]?.pages[0]?.href ?? '/' : rawPathname;
  const isEmbedded = useIsEmbedded();
  const parentOrigin = useRef<string | null>(typeof window === 'undefined' ? null : embedParentOrigin());
  const embeddedReady = useRef(false);
  const lastEmbeddedPath = useRef<string | null>(null);

  useEffect(() => {
    if (!isEmbedded || loading || !parentOrigin.current || window.parent === window) return;
    if (!embeddedReady.current) {
      window.parent.postMessage({ source: 'dory', type: 'dory:ready' }, parentOrigin.current);
      embeddedReady.current = true;
    }
    if (lastEmbeddedPath.current !== pathname) {
      window.parent.postMessage({ source: 'dory', type: 'dory:navigate', path: pathname }, parentOrigin.current);
      lastEmbeddedPath.current = pathname;
    }
  }, [isEmbedded, loading, pathname]);

  // Client-side navigation keeps the previous scroll position, so start each new
  // page at the top. The initial load keeps the browser's own position, and a
  // hash means an in-page anchor is the target.
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (!window.location.hash) {
      window.scrollTo(0, 0);
    }
  }, [pathname]);

  useEffect(() => {
    // Try to preload frontmatter first (optimized approach).
    // If inline data was available from SSR, preloadFrontmatter() resolves immediately.
    preloadFrontmatter().then(() => {
      setLoading(false);
    }).catch(() => {
      // Fallback to the original approach
      loadMDXFrontMatterForPath(pathname).then(() => {
        loadAllMDXFrontMatter(pathname).then(() => {
          setLoading(false);
        }).catch(() => {
          setLoading(false);
        });
      }).catch(() => {
        setLoading(false);
      });
    });
  }, [pathname]);


  const { title: group, group: title, page } = useMemo(() => {
    const group = getNavigationForPath(pathname)
      .flatMap((tab) => tab.groups)
      .find((group) => group.pages.some((page) => page.href === pathname));
    const page = completeFrontMatter.find((page) => page.path === pathname);

    return { group: group?.title, title: page?.title, page };
  }, [pathname, loading]);

  useEffect(() => {
    if (loading) return;
    const current = (page as SeoPage | undefined) || { path: pathname, title: 'Page not found', description: 'The page you are looking for does not exist.', robots: 'noindex, nofollow' };
    const image = !page && config.seo?.generateSocialImages !== false ? notFoundSocialImage : current._dorySocialImage;
    const metadata = buildPageMetadata(config, current, completeFrontMatter as SeoPage[], image);
    if (!page) {
      metadata.canonical = '';
      delete metadata.meta['og:url'];
      metadata.schema = { '@context': 'https://schema.org', '@type': 'WebPage', name: metadata.title };
    }
    applyPageMetadata(metadata);
  }, [page, pathname, loading]);

  const dashboardPath = getDashboardPath(pathname);
  const isDashboard = pathname === dashboardPath;
  const isLandingPage = useMemo(() => {
    if (dashboardPath || contentScope(config, pathname).page === '/') return false;
    const firstTab = getNavigationForPath(pathname)[0];
    if (!firstTab) return false;
    return (
      firstTab.groups.length === 1 &&
      firstTab.groups[0].pages.length === 1 &&
      pathname === firstTab.groups[0].pages[0].href
    );
  }, [pathname, dashboardPath]);

  const tab = useMemo(() => {
    return completeFrontMatter.find((page) => page.path === pathname);
  }, [pathname, loading]);

  const openAPIJSON = useMemo(() => {
    if (tab == null || tab.openapi == null) {
      return null;
    }
    const scope = contentScope(config, tab.path);
    const firstDirectory = `/${scope.page.split('/')[1]}`;
    return (ALL_OPENAPI[`${scope.prefix}${firstDirectory}/openapi.json`] ?? ALL_OPENAPI[`${firstDirectory}/openapi.json`])?.default ?? null;
  }, [tab, loading]);

  const { method, path } = useMemo(() => {
    if (tab == null || tab.openapi == null) {
      return { method: '', path: '' };
    }
    return { method: tab.openapi.split(' ')[0], path: tab.openapi.split(' ')[1] };
  }, [tab, loading]);

  const asyncAPIJSON = useMemo(() => {
    if (tab == null || tab.asyncapi == null) {
      return null;
    }
    const scope = contentScope(config, tab.path);
    const firstDirectory = `/${scope.page.split('/')[1]}`;
    return (ALL_ASYNCAPI[`${scope.prefix}${firstDirectory}/asyncapi.json`] ?? ALL_ASYNCAPI[`${firstDirectory}/asyncapi.json`])?.default ?? null;
  }, [tab, loading]);
  
  const { operation, channel } = useMemo(() => {
    if (tab == null || tab.asyncapi == null) {
      return { operation: '', channel: '' };
    }
    return { operation: tab.asyncapi.split(' ')[0].toLowerCase(), channel: tab.asyncapi.split(' ')[1] };
  }, [tab, loading]);

  if (loading) return <div className="h-[25vh] flex grow"><Loading /></div>;

  const errorFallback = (error: Error) => (
    <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
      <p className="text-lg font-semibold text-red-700 dark:text-red-300 mb-2">
        This page failed to render
      </p>
      <pre className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-md p-3 max-w-md overflow-auto">
        {error.message}
      </pre>
    </div>
  );

  const content = openAPIJSON && tab && "openapi" in tab && method && path
    ? <OpenAPI openAPIJson={JSON.parse(openAPIJSON)} method={method} path={path} />
    : asyncAPIJSON && tab && "asyncapi" in tab && operation && channel
      ? <AsyncAPI asyncAPIJson={JSON.parse(asyncAPIJSON)} operation={operation} channel={channel} />
      : children;

  const scope = contentScope(config, pathname);
  const isScopeRoot = Boolean(scope.prefix) && pathname === scope.prefix;
  const isNotFound = !ALL_PAGES[pathname] && !isScopeRoot;
  // OpenAPI pages lay out their own two columns, so they skip the TOC and take its width.
  const isOpenAPIPage = openAPIJSON != null;

  if (isNotFound) {
    return (
      <main className="dory-main flex min-h-dvh w-full items-center justify-center bg-background px-6 py-12 text-foreground">
        <div className="w-full">
          <ErrorBoundary key={pathname} fallback={errorFallback}>{children}</ErrorBoundary>
        </div>
      </main>
    );
  }

  return (
    isLandingPage ? <div className="dory-shell flex min-h-screen w-full flex-col bg-[var(--sidebar)]">
      <Header />
      <div className="flex flex-1">
        <main className="dory-main min-w-0 flex-1 bg-background px-6 py-10 text-foreground sm:px-10">
          <ErrorBoundary key={pathname} fallback={errorFallback}>{children}</ErrorBoundary>
          <PageFooter configuredOnly />
        </main>
      </div>
    </div> : <DocsPageFrame
      header={<Header />}
      sidebar={!isEmbedded && !isDashboard ? <Navigation /> : undefined}
      breadcrumb={<Breadcrumb group={title} title={group} />}
      actions={<PageActions pathname={pathname} />}
      title={group}
      lead={page?.lead}
      meta={<PageMeta meta={page?.meta} />}
      content={<ErrorBoundary key={pathname} fallback={errorFallback}>{content}</ErrorBoundary>}
      afterContent={<><PageFeedback pathname={pathname} /><PrevNextLinks /><PageFooter /></>}
      toc={!isOpenAPIPage && !isDashboard && <TableOfContents />}
      embedded={isEmbedded}
      wide={isOpenAPIPage || isDashboard}
    />
  );
}
