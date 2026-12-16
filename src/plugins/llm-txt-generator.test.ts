import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { generateLlmsIndex } from './llm-txt-generator.ts';

test('uses source filenames for navigation and translated directory pages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dory-index-'));
  try {
    writeFileSync(join(dir, 'dory.json'), JSON.stringify({
      url: 'https://example.test', basePath: '/manual',
      navigation: { tabs: [{ tab: 'Guide', groups: [{ pages: ['index', 'guide'] }] }] },
    }));
    mkdirSync(join(dir, 'fr'));
    for (const key of ['index', 'guide', 'fr/index']) writeFileSync(join(dir, key + '.mdx'), '# Guide');
    const index = generateLlmsIndex(dir);
    expect([...index.matchAll(/\]\(([^)]+\.mdx)\)/g)].map(match => match[1])).toEqual([
      'https://example.test/manual/index.mdx',
      'https://example.test/manual/guide.mdx',
      'https://example.test/manual/fr/index.mdx',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
