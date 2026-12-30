/**
 * TypeScript interfaces for dory.json configuration
 */

export interface DoryColors {
  primary: string;
  light: string;
  dark: string;
  background?: string;
  surface?: string;
  surfaceElevated?: string;
  foreground?: string;
  mutedForeground?: string;
  border?: string;
  accent?: string;
}

export interface DoryFontDefinition {
  family: string;
  source?: string;
  format?: string;
  weight?: string;
}

export interface DoryFonts {
  family: string;
  source?: string;
  format?: string;
  stylesheet?: string;
  heading?: DoryFontDefinition;
  mono?: DoryFontDefinition;
}

export interface DoryLogo {
  light: string;
  dark: string;
}

export interface DoryNavigationPage {
  [key: string]: string;
}

/** Page entry with extras, e.g. { "page": "components/overview", "badge": "New" }. */
export interface DoryNavigationPageEntry {
  page: string;
  badge?: string;
}

export interface DoryNavigationGroup {
  group: string;
  pages: Array<string | DoryNavigationPageEntry>;
}

export interface DoryNavigationTab {
  tab: string;
  groups: DoryNavigationGroup[];
}

export interface DoryNavigation {
  tabs: DoryNavigationTab[];
}

export interface DoryEmbedConfig {
  enabled?: boolean;
  version?: string;
  defaults?: {
    position?: 'left' | 'right' | 'bottom';
    width?: number;
    height?: string;
    theme?: 'light' | 'dark' | 'inherit';
    showOverlay?: boolean;
    closeOnEscape?: boolean;
    closeOnOverlayClick?: boolean;
  };
  branding?: {
    showLogo?: boolean;
    showName?: boolean;
    customCSS?: string;
  };
  features?: {
    search?: boolean;
    toc?: boolean;
    codeBlocks?: boolean;
    mermaid?: boolean;
    katex?: boolean;
    apiPlayground?: boolean;
    darkMode?: boolean;
  };
  analytics?: {
    enabled?: boolean;
    trackEvents?: string[];
  };
  security?: {
    allowedOrigins?: string[];
    corsEnabled?: boolean;
  };
  performance?: {
    lazyLoadImages?: boolean;
    prefetchPages?: boolean;
    cacheStrategy?: 'cache-first' | 'network-first';
  };
}

export interface DoryAnalytics {
  posthog?: {
    token: string;
    apiHost?: string;
  };
}

export interface DorySeo {
  /** Public identity shared across sites published by the same organization. */
  publisher?: { id: string; name: string; url: string; logo?: string; legalName?: string; sameAs?: string[] };
  /** Stable product IDs for the manual and optional first-level sections. */
  subject?: { id: string; sections?: Record<string, string> };
  /** Applied to page titles; %s is the page title. Default: "%s — <site name>". */
  titleTemplate?: string;
  keywords?: string[];
  author?: string;
  /** Absolute URL or path resolved against config.url. */
  ogImage?: string;
  /** Generate a branded PNG for each page at build time. Default: true. */
  generateSocialImages?: boolean;
  /** Preview palette. Defaults to the site's theme mode, or light for system. */
  socialImageTheme?: 'light' | 'dark';
  twitterCard?: 'summary' | 'summary_large_image';
  /** e.g. "en_US" */
  locale?: string;
  /** Extra lines appended to robots.txt. */
  robotsTxt?: string[];
  /** Site-wide meta robots noindex (for staging environments). */
  noindex?: boolean;
}

export interface DoryTheme {
  mode?: 'light' | 'dark' | 'system';
  radius?: string;
}

export interface DoryFooterLink {
  label: string;
  href: string;
}

export interface DoryFooter {
  description?: string;
  groups?: { title: string; links: DoryFooterLink[] }[];
  socialLinks?: DoryFooterLink[];
}

/** One entry in the sidebar version picker. */
export interface DoryVersion {
  label: string;
  /** Local docs folder and URL prefix, e.g. "v1" for docs/v1/*.mdx. */
  id?: string;
  /** External published site; retained for existing configurations. */
  url?: string;
  navigation?: DoryNavigation;
}

export interface DoryLocale {
  code: string;
  label: string;
  /** Optional footer content for this locale. */
  footer?: DoryFooter;
  /** Localized chat response when the documentation cannot answer a question. */
  chat?: { noAnswer?: string };
  /** Optional translated tab and group labels; page keys remain the same. */
  navigation?: DoryNavigation;
  /** Navigation for translated older versions, keyed by version ID. */
  versions?: Record<string, DoryNavigation>;
}

export interface DoryI18n {
  defaultLocale: string;
  locales: DoryLocale[];
}

/** Source repository for "Edit this page" and "Report an issue" links. GitHub-style URLs. */
export interface DoryRepository {
  /** Repository URL, e.g. "https://github.com/clidey/dory". */
  url: string;
  /** Branch the edit link opens. Default: "main". */
  branch?: string;
  /** Folder holding the docs inside the repository, e.g. "docs". Default: the repository root. */
  path?: string;
}

export interface DoryConfig {
  name: string;
  title?: string;
  description?: string;
  image?: string;
  /** Origin the site is published at, e.g. "https://example.com" (no base path). */
  url?: string;
  /** Path prefix the site is served under, e.g. "/docs". Default: served at the root. */
  basePath?: string;
  /** Shown in the sidebar version card, e.g. "1.0.8 · Latest". */
  version?: string;
  /** Other published versions; when set, the version card becomes a picker that opens the chosen URL. */
  versions?: DoryVersion[];
  /** Place translations in docs/<locale>/ with the same page keys. */
  i18n?: DoryI18n;
  /** Name in the footer copyright line. Default: `name`. */
  copyright?: string;
  footer?: DoryFooter;
  repository?: DoryRepository;
  twitter?: string;
  favicon: string;
  colors?: DoryColors;
  fonts?: DoryFonts;
  /** Ordered CSS paths relative to the documentation content directory. */
  styles?: string[];
  theme?: DoryTheme;
  navigation: DoryNavigation;
  logo: DoryLogo;
  embed?: DoryEmbedConfig;
  analytics?: DoryAnalytics;
  chat?: { suggestedQuestions?: string[] };
  seo?: DorySeo;
}
