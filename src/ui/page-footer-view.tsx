import type { ComponentChildren } from 'preact'
import type { DoryFooter, DoryFooterLink } from '../types/config'
import { withBase } from '../utils/base-path'
import { DORY_REPO_URL, DoryMark } from './dory-mark'

function footerLinks(links: DoryFooterLink[] | undefined): DoryFooterLink[] {
  if (!Array.isArray(links)) return []

  return links.flatMap(link => {
    if (typeof link?.label !== 'string' || typeof link.href !== 'string') return []
    const label = link.label.trim()
    const href = link.href.trim()
    if (!label || /[\\\x00-\x1f\x7f]/.test(href)) return []
    const local = href.startsWith('/') && !href.startsWith('//')
    if (!local && !/^(?:https?:\/\/|mailto:)[^\s]+$/i.test(href)) return []
    return [{ label, href: local ? withBase(href) : href }]
  })
}

/** Article footer with optional language navigation. */
export function PageFooterView({ copyright, name, languages, footer }: { copyright?: string; name: string; languages?: ComponentChildren; footer?: DoryFooter }) {
  const description = typeof footer?.description === 'string' ? footer.description.trim() : ''
  const groups = Array.isArray(footer?.groups) ? footer.groups.flatMap(group => {
    const title = typeof group?.title === 'string' ? group.title.trim() : ''
    const links = footerLinks(group?.links)
    return title && links.length ? [{ title, links }] : []
  }) : []
  const socialLinks = footerLinks(footer?.socialLinks)
  const hasIntro = Boolean(description || socialLinks.length)
  const hasContent = hasIntro || groups.length > 0

  return (
    <footer className="dory-page-footer mt-12 pb-4">
      {hasContent && <div className="flex flex-col gap-8 border-b border-border pb-8 font-sans text-sm normal-case tracking-normal sm:flex-row">
        {hasIntro && <div className="min-w-0 flex-1 sm:min-w-36">
          <p className="font-heading text-base font-semibold text-foreground">{name}</p>
          {description && <p className="mt-2 max-w-xs leading-relaxed">{description}</p>}
          {socialLinks.length > 0 && <nav aria-label="Social links" className="mt-3">
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
              {socialLinks.map(({ href, label }) => <li key={href}><a href={href} className="underline decoration-border underline-offset-4">{label}</a></li>)}
            </ul>
          </nav>}
        </div>}
        {groups.length > 0 && <nav aria-label="Footer links" className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-x-6 gap-y-6">
          {groups.map(({ title, links }) => <div key={title}>
            <p className="mb-2 font-semibold text-foreground">{title}</p>
            <ul className="space-y-1.5">
              {links.map(({ href, label }) => <li key={href}><a href={href} className="break-words hover:underline">{label}</a></li>)}
            </ul>
          </div>)}
        </nav>}
      </div>}
      <div className={`flex flex-wrap items-center justify-between gap-3${hasContent ? ' pt-5' : ''}`}>
        <a href={DORY_REPO_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2">
          <DoryMark className="h-3.5 w-3.5" />
          Powered by Dory
        </a>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-5 gap-y-3">
          {languages}
          <span>© {new Date().getFullYear()} {copyright ?? name}</span>
        </div>
      </div>
    </footer>
  )
}
