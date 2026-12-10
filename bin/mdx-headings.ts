import { createProcessor } from '@mdx-js/mdx';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { visit } from 'unist-util-visit';

export const remarkSafeVars = () => (tree: any) => {
  visit(tree, 'mdxTextExpression', (node: any, index: number | undefined, parent: any) => {
    if (parent && typeof index === 'number') {
      parent.children[index] = { type: 'inlineCode', value: node.value };
    }
  });
};

/** The page frame renders the frontmatter title, so its matching H1 has no anchor. */
export function stripMdxPageTitle(content: string): string {
  const frontmatter = content.match(/^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m);
  if (!frontmatter || frontmatter.index !== 0) return content;

  const body = content.slice(frontmatter[0].length);
  const rawTitle = frontmatter[1].match(/^title:\s*(.+?)\s*$/m)?.[1];
  let title = rawTitle;
  if (rawTitle?.startsWith('"')) {
    try { title = JSON.parse(rawTitle) as string; } catch { /* Keep unfamiliar YAML unchanged. */ }
  } else if (rawTitle?.startsWith("'") && rawTitle.endsWith("'")) {
    title = rawTitle.slice(1, -1).replace(/''/g, "'");
  }
  if (!title) return body;

  let fence = '';
  let removed = false;
  return body.split('\n').filter(line => {
    const delimiter = line.trim().match(/^(`{3,}|~{3,})/);
    if (delimiter) {
      if (!fence) fence = delimiter[1];
      else if (delimiter[1][0] === fence[0] && delimiter[1].length >= fence.length) fence = '';
      return true;
    }
    if (fence || removed) return true;
    const heading = line.match(/^#\s+(.+?)\s*#*\s*$/);
    if (heading?.[1] !== title) return true;
    removed = true;
    return false;
  }).join('\n');
}

export function readMdxHeadingIds(body: string): Map<number, string> {
  const ids = new Map<number, string>();
  const collectHeadingIds = () => (tree: Parameters<ReturnType<typeof rehypeSlug>>[0]) => {
    visit(tree, 'element', node => {
      if (/^h[1-6]$/.test(node.tagName) && node.position && typeof node.properties.id === 'string') {
        ids.set(node.position.start.line, node.properties.id);
      }
    });
  };
  const processor = createProcessor({ remarkPlugins: [remarkGfm, remarkSafeVars], rehypePlugins: [rehypeSlug, collectHeadingIds] });
  try {
    processor.runSync(processor.parse(body));
  } catch {
    // A page link is still usable if the source cannot be parsed for anchors.
    ids.clear();
  }
  return ids;
}
