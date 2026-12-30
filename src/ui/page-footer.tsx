import { CatalogIcon } from '@clidey/ux'
import docsConfig from '../../docs/dory.json' with { type: 'json' }
import type { DoryConfig } from '../types/config'
import { usePathname } from '../components/hooks'
import { ALL_PAGES, getDashboardPath, getNavigationForPath } from '../components/store'
import { withBase } from '../utils/base-path'
import { contentScope, scopedPath } from '../utils/content-scope'
import { PageFooterView } from './page-footer-view'

const config = docsConfig as DoryConfig

/** Article footer configured for the current built Dory site. */
export function PageFooter({ configuredOnly = false }: { configuredOnly?: boolean }) {
  const pathname = usePathname()
  const locales = config.i18n?.locales ?? []
  const { locale: currentLocale, version } = contentScope(config, pathname)
  const current = locales.find(locale => locale.code === currentLocale)
  const footer = current?.footer ?? config.footer
  if (configuredOnly && !footer) return null
  if (locales.length < 2 || getDashboardPath(pathname) !== pathname) {
    return <PageFooterView copyright={config.copyright} name={config.name} footer={footer} />
  }

  const currentLabel = current?.label ?? currentLocale
  const languages = (
    <details className="relative z-10 text-sm normal-case tracking-normal text-foreground">
      <summary aria-label={`Language: ${currentLabel}`} className="flex cursor-pointer list-none items-center gap-2 rounded-md border border-border px-3 py-1.5 hover:bg-accent [&::-webkit-details-marker]:hidden">
        <span lang={currentLocale}>{currentLabel}</span>
        <CatalogIcon name="chevron-up" className="size-3.5" aria-hidden="true" />
      </summary>
      <ul aria-label="Languages" className="absolute bottom-full right-0 mb-2 max-h-64 w-52 max-w-[calc(100vw-3rem)] overflow-y-auto overscroll-contain rounded-md border border-border bg-card p-1 shadow-lg">
        {locales.map(({ code, label }) => {
          const home = scopedPath(config, '/', code, version)
          const href = ALL_PAGES[home] ? home : getNavigationForPath(home)[0]?.groups.find(group => group.pages.length)?.pages[0]?.href
          if (!href) return null

          return <li key={code}>
            <a href={withBase(href)} lang={code} hrefLang={code} aria-current={code === currentLocale ? 'page' : undefined}
              className="block rounded px-2 py-1.5 hover:bg-accent aria-[current=page]:bg-accent">
              {label}
            </a>
          </li>
        })}
      </ul>
    </details>
  )

  return <PageFooterView copyright={config.copyright} name={config.name} footer={footer} languages={languages} />
}
