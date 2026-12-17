import { expect, it } from 'vitest';
import { publishedLinks } from './published-links';

it('scopes published links once and leaves examples and external destinations alone', () => {
  const source = [
    '[Guide](/fr/guide?q=1#part) ![Screen](/images/a.webp)',
    '[PDF](/downloads/file.pdf) [same](/docs/guide) [other](//example.org/a)',
    '[web](https://example.org) [local](#top) [relative](../guide)',
    '`[example](/code)`', '~~~md', '[example](/code)', '~~~', '',
    '[ref]: /guide', '', '<Card href="/start" />',
  ].join('\n');
  const expected = source.replace('/fr/', '/docs/fr/').replace('/images/', '/docs/images/')
    .replace('/downloads/', '/docs/downloads/').replace(': /guide', ': /docs/guide').replace('/start', '/docs/start');
  expect(publishedLinks(source, '/docs')).toBe(expected);
  expect(publishedLinks(expected, '/docs')).toBe(expected);
  expect(publishedLinks(source, '')).toBe(source);
});

it('handles indented Markdown in MDX tabs without changing frontmatter or code', () => {
  const source = '---\ntitle: "[Keep](/title)"\n---\n<Tabs>\n  <Tab title="Ink">\n    ![UI](/image.png)\n\n    [Download](/file.csv)\n  </Tab>\n</Tabs>';
  expect(publishedLinks(source, '/erp')).toBe(source.replace('/image.png', '/erp/image.png').replace('/file.csv', '/erp/file.csv'));
});
