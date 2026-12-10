import { preprocessMdxTags } from '../plugins/sanitize.ts';
import { stripMdxPageTitle } from '../../bin/mdx-headings.ts';

/** Browser-safe preprocessing shared by the static build and embedded runtime. */
export function preprocessMdxSource(content: string, fileName = 'content.mdx', importedComponents: readonly string[] = []): string {
  let processed = stripMdxPageTitle(content);

  const strayYaml = processed.match(/^```yaml\n([\s\S]*?)\n---\n?/);
  if (strayYaml) processed = processed.slice(strayYaml[0].length);

  const transformed = preprocessMdxTags(importedComponents).transform(processed, fileName);
  processed = typeof transformed === 'string' ? transformed : transformed?.code ?? processed;

  let inCodeBlock = false;
  return processed.split('\n').map(line => {
    if (line.trim().startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      return line;
    }
    if (inCodeBlock) return line;

    let output = '';
    let lastIndex = 0;
    const inlineCode = /`([^`]+)`/g;
    let match: RegExpExecArray | null;
    while ((match = inlineCode.exec(line)) !== null) {
      output += line.slice(lastIndex, match.index).replace(/<(https?:\/\/[^\s>]+)>/g, '[$1]($1)');
      output += match[0];
      lastIndex = match.index + match[0].length;
    }
    return output + line.slice(lastIndex).replace(/<(https?:\/\/[^\s>]+)>/g, '[$1]($1)');
  }).join('\n');
}
