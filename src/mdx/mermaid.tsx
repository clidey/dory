import { CatalogIcon } from '@clidey/ux'

import classNames from 'classnames'
import { useEffect, useId, useMemo, useRef, useState } from 'preact/compat'

function fixNodeLabelsWithSpecialChars(content: string): string {
    // Pattern to match node definitions with brackets containing special characters
    // Matches: NodeId[text content] where text content has special chars and isn't already quoted
    const nodePattern = /(\w+)\[([^\]"]*[(),\s][^\]"]*)\]/g;
    
    return content.replace(nodePattern, (match, nodeId, labelContent) => {
        // Only wrap in quotes if not already quoted and contains special characters
        if (!labelContent.startsWith('"') || !labelContent.endsWith('"')) {
            return `${nodeId}["${labelContent}"]`;
        }
        return match;
    });
}

// Deterministic djb2 hash — btoa throws on non-Latin-1 content (e.g. "→", CJK, emoji)
function hashContent(content: string): string {
    let hash = 5381;
    for (let i = 0; i < content.length; i++) {
        hash = ((hash << 5) + hash + content.charCodeAt(i)) >>> 0;
    }
    return hash.toString(16);
}

/** Reads the site palette so diagrams follow dory.json colors in both themes. */
function paletteThemeVariables() {
    const css = getComputedStyle(document.documentElement)
    const v = (name: string) => css.getPropertyValue(name).trim()
    return {
        fontFamily: v('--font-body') || 'inherit',
        fontSize: '14px',
        background: v('--card'),
        mainBkg: v('--accent'),
        primaryColor: v('--accent'),
        primaryTextColor: v('--foreground'),
        primaryBorderColor: v('--primary'),
        secondaryColor: v('--muted'),
        secondaryTextColor: v('--foreground'),
        secondaryBorderColor: v('--border'),
        tertiaryColor: v('--card'),
        tertiaryTextColor: v('--foreground'),
        tertiaryBorderColor: v('--border'),
        lineColor: v('--muted-foreground'),
        textColor: v('--foreground'),
        titleColor: v('--foreground'),
        nodeBorder: v('--primary'),
        nodeTextColor: v('--foreground'),
        clusterBkg: v('--muted'),
        clusterBorder: v('--border'),
        edgeLabelBackground: v('--card'),
        actorBkg: v('--accent'),
        actorBorder: v('--primary'),
        actorTextColor: v('--foreground'),
        actorLineColor: v('--border'),
        signalColor: v('--foreground'),
        signalTextColor: v('--foreground'),
        labelBoxBkgColor: v('--muted'),
        labelBoxBorderColor: v('--border'),
        noteBkgColor: v('--muted'),
        noteBorderColor: v('--border'),
        noteTextColor: v('--foreground'),
        attributeBackgroundColorOdd: v('--card'),
        attributeBackgroundColorEven: v('--muted'),
        pie1: v('--primary'),
        pie2: v('--highlight'),
        pie3: v('--success-muted'),
        pie4: v('--accent'),
        pie5: v('--muted'),
        pieStrokeColor: v('--card'),
        pieTitleTextColor: v('--foreground'),
        pieLegendTextColor: v('--foreground'),
        pieSectionTextColor: v('--foreground'),
        git0: v('--primary'),
        git1: v('--brand-readable'),
        git2: v('--highlight'),
        git3: v('--muted-foreground'),
        gitBranchLabel0: v('--card'),
        gitBranchLabel1: v('--card'),
        commitLabelColor: v('--foreground'),
        commitLabelBackground: v('--muted'),
        tagLabelBackground: v('--accent'),
        tagLabelBorder: v('--primary'),
        tagLabelColor: v('--foreground'),
        nodePadding: 16,
        nodeBorderRadius: 6,
    }
}

/** Bumps whenever the html class list changes, so diagrams re-render on theme switch. */
function useThemeVersion() {
    const [version, setVersion] = useState(0)
    useEffect(() => {
        const observer = new MutationObserver(() => setVersion((n) => n + 1))
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
        return () => observer.disconnect()
    }, [])
    return version
}

export function MermaidRenderer({ content, untrusted = false }: { content: string; untrusted?: boolean }) {
    const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
    const themeVersion = useThemeVersion()
    const mermaidRef = useRef<HTMLDivElement>(null)
    const [isFullscreen, setIsFullscreen] = useState(false)
    const [isLoaded, setIsLoaded] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [isValid, setIsValid] = useState<boolean | null>(null)

    const diagramId = useMemo(() => `mermaid-${instanceId}-${hashContent(content)}-${themeVersion}`, [content, instanceId, themeVersion])

    useEffect(() => {
        let mounted = true

        const renderMermaid = async () => {
            setError(null)
            setIsValid(null)
            setIsLoaded(false)
            try {
                if (untrusted && (content.length > 12_000 || /%%\{|^\s*---|^\s*(?:click|link|links)\s/im.test(content))) {
                    throw new Error('This diagram contains unsupported configuration or interactive content.')
                }
                const mermaid = (await import('mermaid')).default
                
                if (!mounted || !mermaidRef.current) return

                mermaid.initialize({
                    startOnLoad: false,
                    securityLevel: 'strict',
                    maxTextSize: untrusted ? 12_000 : 50_000,
                    suppressErrorRendering: true,
                    theme: 'base',
                    look: 'classic',
                    themeVariables: paletteThemeVariables(),
                    // Mermaid 13 draws labels as SVG text unless the html-labels plugin is
                    // registered; this component never registers it and refuses any
                    // rendered <foreignObject> below.
                    flowchart: {
                        nodeSpacing: 50,
                        rankSpacing: 80,
                        padding: 20,
                        useMaxWidth: true,
                    },
                })

                if (mermaidRef.current) {
                    mermaidRef.current.innerHTML = ''
                }

                const contentWithoutStyle = content
                    .replace(/^\s*style .*$/gm, '')
                    .replace(/^\s*classDef .*$/gm, '')
                    .replace(/^\s*class .*$/gm, '');

                // Fix node labels with special characters by wrapping them in quotes
                const processedContent = fixNodeLabelsWithSpecialChars(contentWithoutStyle);

                // Validate the mermaid syntax first
                try {
                    await mermaid.parse(processedContent)
                    setIsValid(true)
                } catch (parseError) {
                    setIsValid(false)
                    if (mounted) {
                        setError(parseError instanceof Error ? parseError.message : 'Invalid diagram syntax')
                    }
                    return
                }
              
                const { svg } = await mermaid.render(diagramId, processedContent);
                // HTML labels arrive as <foreignObject>; only SVG text labels are shown.
                if (/<foreignObject/i.test(svg)) {
                    throw new Error('This diagram contains unsupported HTML labels.')
                }

                if (mounted && mermaidRef.current) {
                    mermaidRef.current.innerHTML = svg
                    setIsLoaded(true)
                }
            } catch (err) {
                console.error('Mermaid rendering error:', err)
                if (mounted) {
                    setError(err instanceof Error ? err.message : 'Failed to render diagram')
                }
            }
        }

        renderMermaid()

        return () => {
            mounted = false
        }
    }, [content, diagramId, themeVersion, untrusted])

    const toggleFullscreen = () => {
        setIsFullscreen(!isFullscreen)
    }

    if (error || isValid === false) {
        return (
            <div className="mermaid-wrapper my-8">
                <div className="flex flex-col items-center justify-center py-12 px-6 text-center bg-gradient-to-br from-red-50 to-red-100 dark:from-red-900/20 dark:to-red-800/20 border-2 border-dashed border-red-300 dark:border-red-700 rounded-lg">
                    <div className="w-16 h-16 mb-4 flex items-center justify-center bg-red-100 dark:bg-red-900/30 rounded-full">
                        <CatalogIcon name="warning" className="w-8 h-8 text-red-500" />
                    </div>
                    <h3 className="text-lg font-semibold text-red-700 dark:text-red-300 mb-2">
                        {isValid === false ? 'Diagram Syntax Error' : 'Diagram Load Error'}
                    </h3>
                    <p className="text-red-600 dark:text-red-400 mb-4 max-w-md">
                        {isValid === false
                            ? 'The Mermaid diagram contains invalid syntax and cannot be rendered.'
                            : 'The diagram could not be loaded. Please reload the page.'}
                    </p>
                    <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-md p-3 max-w-md">
                        <p className="text-sm text-red-700 dark:text-red-300 font-mono break-all">
                            {error}
                        </p>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="mermaid-wrapper my-8">
            {!isLoaded && (
                <div className="flex items-center justify-center py-8 text-muted-foreground">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                    <span className="ml-2">Loading diagram...</span>
                </div>
            )}
            <div
                ref={mermaidRef}
                className={classNames('mermaid cursor-pointer transition-all duration-300 rounded-lg p-4 bg-card', {
                    'fixed inset-0 z-50 bg-black/90 flex items-center justify-center backdrop-blur-sm': isFullscreen,
                    'opacity-0': !isLoaded,
                    'opacity-100': isLoaded,
                })}
                onClick={toggleFullscreen}
            />
        </div>
    )
}
