import { createProcessor } from '@mdx-js/mdx';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { visit } from 'unist-util-visit';

const mdx = createProcessor();
const parser = unified().use(remarkParse);

// Edit only destination offsets. Serializing the syntax tree would rewrite MDX,
// frontmatter, examples and formatting in the downloadable source.
export function publishedLinks(source: string, base: string): string {
  if (!base || base === '/') return source;
  const edits = new Set<number>();
  function add(offset: number) {
    const url = source.slice(offset).split(/[\s"'<>)]/, 1)[0];
    if (!url.startsWith('/') || url.startsWith('//') || url.startsWith(base + '/') ||
        url.split(/[?#]/, 1)[0] === base) return;
    edits.add(offset);
  }
  // MDX permits indented Markdown inside JSX. Preserve frontmatter offsets.
  const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, text => ' '.repeat(text.length - 1) + '\n');
  let tree;
  try { tree = mdx.parse(body); }
  catch { tree = parser.parse(body); } // Plain Markdown can include literal braces.
  visit(tree, node => {
    if (!node.position) return;
    const start = node.position.start.offset!;
    const raw = source.slice(start, node.position.end.offset);
    if (node.type === 'link' || node.type === 'image' || node.type === 'definition') {
      const match = (node.type === 'definition' ? /\]:\s*<?(?=\/)/ : /\]\(\s*<?(?=\/)/).exec(raw);
      if (match) add(start + match.index + match[0].length);
    } else if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
      for (const attr of node.attributes) {
        if (attr.type !== 'mdxJsxAttribute' || !attr.position || !['src', 'href'].includes(attr.name)) continue;
        const offset = attr.position.start.offset!;
        const match = /^(?:href|src)\s*=\s*["']/.exec(source.slice(offset));
        if (match) add(offset + match[0].length);
      }
    } else if (node.type === 'html' && !raw.startsWith('<!--')) {
      for (const match of raw.matchAll(/\b(?:href|src)\s*=\s*["'](?=\/)/g)) {
        add(start + match.index + match[0].length);
      }
    }
  });
  for (const offset of [...edits].sort((a, b) => b - a)) {
    source = source.slice(0, offset) + base + source.slice(offset);
  }
  return source;
}
