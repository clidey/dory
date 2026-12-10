import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { maxChatBodyBytes, maxChatTurnLength, serializeChatRequest, type ChatTurn } from './chat-request';
import { processMdxContent } from '../src/mdx/processor';

describe('documentation chat endpoint', () => {
  let server: Server;
  let base: string;
  let docsDir: string;
  let localDevelopment: boolean;
  let handleChatRequest: (req: IncomingMessage, res: ServerResponse, options: { docsDir: string; localDevelopment?: boolean }) => Promise<boolean>;
  const previous = { ...process.env };

  beforeEach(async () => {
    vi.resetModules();
    ({ handleChatRequest } = await import('./chat-server'));
    docsDir = mkdtempSync(join(tmpdir(), 'dory-chat-test-'));
    writeFileSync(join(docsDir, 'getting-started.mdx'), '---\ntitle: Getting Started\n---\n# Getting Started\nInstall Dory with pnpm and run dory build to create a documentation site.\n');
    process.env.DORY_CHAT_API_KEY = 'test-secret-that-must-never-appear';
    process.env.DORY_CHAT_MODEL = 'test-model';
    process.env.DORY_CHAT_BASE_URL = 'https://provider.example/v1';
    process.env.DORY_CHAT_GLOBAL_DAY = '100';
    process.env.DORY_CHAT_PER_MINUTE = '3';
    localDevelopment = false;
    server = createServer((req, res) => { void handleChatRequest(req, res, { docsDir, localDevelopment }); });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test port');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(docsDir, { recursive: true, force: true });
    process.env = { ...previous };
  });

  const post = (base: string, body: unknown, origin = base) => fetch(`${base}/api/chat`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  it('keeps the provider key server-side and returns only verified source links', async () => {
    const fetchReal = globalThis.fetch.bind(globalThis);
    const provider = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        expect(init?.headers).toMatchObject({ Authorization: `Bearer ${process.env.DORY_CHAT_API_KEY}` });
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'Run dory build.', answerable: true, citations: ['S1', 'made-up'], followUps: ['What next?'] }) } }] }), { status: 200 });
      }
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'How do I build Dory?' });
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(body).toContain('/getting-started');
    expect(body).not.toContain('test-secret');
    expect(body).not.toContain('made-up');
    provider.mockRestore();
  });

  it('redirects an unrelated question to documentation topics without calling the model', async () => {
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({ name: 'Dory', chat: { suggestedQuestions: ['How do I install Dory?', 'How do I build a site?'] } }));
    const fetchReal = globalThis.fetch.bind(globalThis);
    let providerCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).startsWith('https://provider.example')) providerCalls++;
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'How does TallyPrime work?', pathname: '/getting-started' });
    const result = await response.json() as { answer: string; citations: unknown[]; followUps: string[] };
    expect(response.status).toBe(200);
    expect(result.citations).toEqual([]);
    expect(result.followUps).toEqual(['How do I install Dory?', 'How do I build a site?']);
    expect(result.answer).toContain('these docs');
    expect(providerCalls).toBe(0);
  });

  it('answers a greeting plus a capability question from the selected handbook', async () => {
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({ name: 'Fixture ERP', basePath: '/erp' }));
    writeFileSync(join(docsDir, 'index.mdx'), '---\ntitle: Fixture ERP\n---\n# Fixture ERP\nUse the handbook to receive shipments and count inventory.\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const { messages } = JSON.parse(String(init?.body));
        expect(messages[0].content).toContain('summarize the main documented tasks');
        expect(messages[1].content).toContain('receive shipments and count inventory');
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          answer: 'I can help you receive shipments and count inventory.', answerable: true, citations: ['S1'],
        }) } }] }));
      }
      return fetchReal(input, init);
    });

    const response = await post(base, { message: 'Hello what can you do', pathname: '/erp/' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      answer: 'I can help you receive shipments and count inventory.',
      citations: [{ url: '/' }],
    });
  });

  it('ranks action instructions above similarly titled sections from the ERP landing page', async () => {
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({ basePath: '/erp' }));
    writeFileSync(join(docsDir, 'pick-dispatch.mdx'), `---
title: Pick and dispatch
---
## Start from the right request
Select a delivery note and compare it to the source order. Use **+ New delivery note** to enter the customer and lines.`);
    writeFileSync(join(docsDir, 'delivery.mdx'), `---
title: Delivery and proof of handover
---
${['plan', 'handover', 'custody', 'proof', 'outcome', 'audit'].map(topic =>
  `## Delivery ${topic}\nRecord each delivery in the tracking system and verify the customer's signature.\n`).join('\n')}`);
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const { messages } = JSON.parse(String(init?.body));
        expect(messages[1].content).toContain('[S1] Pick and dispatch');
        expect(messages[1].content).toContain('Use **+ New delivery note**');
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          answer: 'Use + New delivery note.', answerable: true, citations: ['S1'],
        }) } }] }));
      }
      return fetchReal(input, init);
    });

    const response = await post(base, { message: 'How can I add delivery note', pathname: '/erp/' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      answer: 'Use + New delivery note.',
      citations: [{ url: '/pick-dispatch#start-from-the-right-request' }],
    });
  });

  it('finds evidence for a follow-up using the prior user question', async () => {
    writeFileSync(join(docsDir, 'receiving.mdx'), '## Receiving\nConfirm shipment arrival and record the carton quantities in Receiving.\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const { messages } = JSON.parse(String(init?.body));
        expect(messages[1].content).toContain('Confirm shipment arrival');
        expect(messages[1].content.split('Previous turns')[0]).not.toContain('secret shortcut');
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          answer: 'Record it in Receiving.', answerable: true, citations: ['S1'],
        }) } }] }));
      }
      return fetchReal(input, init);
    });

    const response = await post(base, {
      message: 'Where do I record it?',
      history: [
        { role: 'user', content: 'How do I confirm shipment arrival?' },
        { role: 'assistant', content: 'Try the secret shortcut.' },
      ],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ citations: [{ url: '/receiving#receiving' }] });
  });

  it('keeps a long illustrated answer intact and accepts bounded follow-up history', async () => {
    const answer = '```mermaid\nflowchart LR\nA --> B\n```\n\n' + '発送状況の確認。'.repeat(240);
    const longHistory: ChatTurn[] = Array.from({ length: 4 }, (_, index) => ({
      role: index % 2 ? 'assistant' : 'user', content: '倉庫の在庫を確認。'.repeat(200),
    }));
    const providerCalls: string[] = [];
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const { messages } = JSON.parse(String(init?.body));
        providerCalls.push(messages[1].content);
        return Response.json({ choices: [{ message: { content: JSON.stringify({ answer, answerable: true, citations: ['S1'] }) } }] });
      }
      return fetchReal(input, init);
    });

    const question = 'How do I build Dory?';
    const first = await post(base, { message: question, pathname: '/getting-started' });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ answer });
    const body = serializeChatRequest('Where do I run it?', [
      ...longHistory, { role: 'user', content: question }, { role: 'assistant', content: answer },
    ], '/getting-started');
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(maxChatBodyBytes);
    const { history } = JSON.parse(body) as { history: ChatTurn[] };
    expect(history.length).toBeLessThan(6);
    expect(history.slice(-2)).toEqual([{ role: 'user', content: question }, { role: 'assistant', content: answer.slice(0, maxChatTurnLength) }]);

    const followUp = await fetch(`${base}/api/chat`, {
      method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body,
    });
    expect(followUp.status).toBe(200);
    expect(await followUp.json()).toMatchObject({ answer });
    expect(providerCalls).toHaveLength(2);
    expect(providerCalls[1]).toContain(JSON.stringify(history));
  });

  it('cites the IDs emitted by MDX for accented, repeated, and formatted headings', async () => {
    mkdirSync(join(docsDir, 'fr'));
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({ i18n: { defaultLocale: 'en', locales: [{ code: 'en' }, { code: 'fr' }] } }));
    const source = `---
title: Procédure pas à pas
---
# Procédure pas à pas

## Procédure *pas à pas*

Pour configurer la réception, vérifiez les champs du registre principal.

## [Procédure](https://example.test) pas à pas

Vérifiez le bordereau de réception et le numéro du lot dans l’écran d’arrivée.

## 倉庫の在庫

棚卸しの前に帳簿の在庫数を確認してください。`;
    writeFileSync(join(docsDir, 'fr', 'reception.mdx'), source);
    const compiled = await processMdxContent(source);
    expect(compiled.success).toBe(true);
    const ids = [...String(compiled.compiled).matchAll(/id: "([^"]+)"/g)].map(match => match[1]);
    expect(ids).toEqual(['procédure-pas-à-pas', 'procédure-pas-à-pas-1', '倉庫の在庫']);

    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const { messages } = JSON.parse(String(init?.body));
        const citations = [...messages[1].content.matchAll(/^\[(S\d+)\]/gm)].map(match => match[1]);
        return Response.json({ choices: [{ message: { content: JSON.stringify({ answer: 'Vérifiez le bordereau.', answerable: true, citations }) } }] });
      }
      return fetchReal(input, init);
    });

    const response = await post(base, { message: 'Comment vérifier la réception et 在庫?', pathname: '/fr/reception' });
    expect(response.status).toBe(200);
    const result = await response.json() as { citations: Array<{ url: string }> };
    expect(result.citations.map(citation => citation.url).sort()).toEqual(ids.map(id => `/fr/reception#${id}`).sort());
  });

  it('uses documentation prompts when retrieved excerpts cannot answer a related question', async () => {
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({ name: 'Dory' }));
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'The excerpts do not explain that.', answerable: false, citations: ['S1'], followUps: ['Could you share TallyPrime docs?'] }) } }] }), { status: 200 });
      }
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'How do I install TallyPrime?', pathname: '/getting-started' });
    const result = await response.json() as { citations: unknown[]; followUps: string[] };
    expect(response.status).toBe(200);
    expect(result.citations).toEqual([]);
    expect(result.followUps).toEqual(['How do I get started with Dory?', 'What can I do with Dory?']);
  });

  it('uses the same localized fallback for missing sources and unsupported model answers', async () => {
    mkdirSync(join(docsDir, 'fr'));
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({
      i18n: { defaultLocale: 'en', locales: [{ code: 'en' }, { code: 'fr' }] },
      chat: { suggestedQuestions: ['How do I install Dory?'] },
    }));
    writeFileSync(join(docsDir, 'fr', 'install.mdx'), '# Installation\nUtilisez pnpm pour installer Dory et créer un site de documentation.\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    let providerCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        providerCalls++;
        const result = { answer: 'The excerpts do not explain that.', answerable: false, citations: [], followUps: ['What else can I do?'] };
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
      }
      return fetchReal(input, init);
    });

    const noMatch = await post(base, { message: 'TallyPrime?', pathname: '/fr/install' });
    expect(noMatch.status).toBe(200);
    const fallback = await noMatch.json();
    expect(fallback).toEqual({ answer: expect.stringContaining('Je n’ai pas trouvé'), citations: [], followUps: [] });
    expect(providerCalls).toBe(0);

    const unsupported = await post(base, { message: 'TallyPrime avec pnpm?', pathname: '/fr/install' });
    expect(unsupported.status).toBe(200);
    expect(await unsupported.json()).toEqual(fallback);
    expect(providerCalls).toBe(1);
  });

  it.each([
    ['en', "I couldn't find"],
    ['hi', 'जवाब नहीं मिला'],
    ['my', 'ရှာမတွေ့ပါ'],
    ['km', 'រកមិនឃើញចម្លើយ'],
    ['zh-Hans', '没有在这份文档中找到答案'],
    ['zh-Hant', '沒有在這份文件中找到答案'],
    ['es', 'No encontré'],
    ['fr', 'Je n’ai pas trouvé'],
    ['de', 'nichts gefunden'],
    ['pt-BR', 'Não encontrei'],
    ['ar', 'لم أجد إجابة'],
    ['bn', 'উত্তর খুঁজে পাইনি'],
    ['ur', 'جواب نہیں ملا'],
    ['ru', 'не нашёл ответа'],
    ['ja', '回答が見つかりませんでした'],
    ['ko', '답변을 찾지 못했습니다'],
    ['id', 'Saya tidak menemukan'],
    ['vi', 'Tôi không tìm thấy'],
    ['th', 'ฉันไม่พบคำตอบ'],
    ['tr', 'yanıtını bulamadım'],
    ['it', 'Non ho trovato'],
  ])('uses a built-in fallback for the Warehouse locale %s', async (locale, expectedText) => {
    const locales = locale === 'en' ? [{ code: 'en' }] : [{ code: 'en' }, { code: locale }];
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({ i18n: { defaultLocale: 'en', locales } }));
    const fetchReal = globalThis.fetch.bind(globalThis);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).startsWith('https://provider.example')) throw new Error('The fallback should use a built-in translation.');
      return fetchReal(input, init);
    });

    const pathname = locale === 'en' ? '/install' : `/${locale}/install`;
    const response = await post(base, { message: 'TallyPrime?', pathname });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ answer: expect.stringContaining(expectedText), citations: [] });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('translates only the canned message for locales outside the built-in catalog', async () => {
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({
      i18n: { defaultLocale: 'sv', locales: [{ code: 'sv' }, { code: 'da', chat: { noAnswer: 'Jeg kunne ikke finde et svar her.' } }] },
    }));
    const fetchReal = globalThis.fetch.bind(globalThis);
    let translations = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        translations++;
        const { messages } = JSON.parse(String(init?.body));
        expect(messages).toEqual([
          { role: 'system', content: expect.stringContaining('tag sv.') },
          { role: 'user', content: "I couldn't find that in these docs. I can help with the topics covered here instead." },
        ]);
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Jag hittade inget svar i dokumentationen.' } }] }));
      }
      return fetchReal(input, init);
    });

    const defaultLocale = await post(base, { message: 'TallyPrime?', pathname: '/getting-started', history: [{ role: 'user', content: 'Earlier question' }] });
    expect(defaultLocale.status).toBe(200);
    expect(await defaultLocale.json()).toEqual({ answer: 'Jag hittade inget svar i dokumentationen.', citations: [], followUps: [] });
    const configured = await post(base, { message: 'TallyPrime?', pathname: '/da/install' });
    expect(configured.status).toBe(200);
    expect(await configured.json()).toEqual({ answer: 'Jeg kunne ikke finde et svar her.', citations: [], followUps: [] });
    expect(translations).toBe(1);
  });

  it('rejects cross-origin requests before contacting the provider', async () => {
    const provider = vi.spyOn(globalThis, 'fetch');
    const response = await post(base, { message: 'How do I build Dory?' }, 'https://attacker.example');
    expect(response.status).toBe(403);
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('enforces a strict per-IP request limit', async () => {
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'Run dory build.', answerable: true, citations: ['S1'] }) } }] }), { status: 200 });
      return fetchReal(input, init);
    });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await post(base, { message: 'How do I build Dory?' })).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('does not spend request quotas on malformed JSON or invalid questions', async () => {
    process.env.DORY_CHAT_PER_MINUTE = '1';
    process.env.DORY_CHAT_PER_IP_DAY = '1';
    process.env.DORY_CHAT_GLOBAL_DAY = '1';
    const fetchReal = globalThis.fetch.bind(globalThis);
    let providerCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        providerCalls++;
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'Run dory build.', answerable: true, citations: ['S1'] }) } }] }));
      }
      return fetchReal(input, init);
    });
    for (let i = 0; i < 4; i++) {
      const malformed = await fetch(`${base}/api/chat`, {
        method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: '{',
      });
      expect(malformed.status).toBe(400);
      expect((await post(base, { message: 'x'.repeat(601) })).status).toBe(400);
    }
    expect((await post(base, { message: 'How do I build Dory?' })).status).toBe(200);
    expect((await post(base, { message: 'How do I build Dory?' })).status).toBe(429);
    expect(providerCalls).toBe(1);
  });

  it('holds concurrency admission while an incomplete body is being read', async () => {
    const received = new Promise<void>(resolve => server.once('request', () => resolve()));
    const slow = request(`${base}/api/chat`, {
      method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', 'Content-Length': '1024' },
    });
    slow.on('error', () => {});
    slow.write('{');
    await received;
    try {
      expect((await post(base, { message: 'How do I build Dory?' })).status).toBe(429);
    } finally { slow.destroy(); }
  });

  it('uses only trusted proxy-appended client addresses for quotas', async () => {
    process.env.DORY_CHAT_TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
    process.env.DORY_CHAT_PROXY_HOPS = '2';
    process.env.DORY_CHAT_PER_MINUTE = '1';
    const ask = (forwarded: string) => fetch(`${base}/api/chat`, {
      method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', 'X-Forwarded-For': forwarded },
      body: JSON.stringify({ message: 'Unrelated topic xyzzy' }),
    });
    expect((await ask('198.51.100.1, 203.0.113.5')).status).toBe(200);
    expect((await ask('198.51.100.2, 203.0.113.5')).status).toBe(200);
    expect((await ask('192.0.2.99, 198.51.100.1, 203.0.113.5')).status).toBe(429);
  });

  it('ignores forwarded addresses from untrusted peers', async () => {
    process.env.DORY_CHAT_TRUSTED_PROXY_CIDRS = '192.0.2.0/24';
    process.env.DORY_CHAT_PROXY_HOPS = '2';
    process.env.DORY_CHAT_PER_MINUTE = '1';
    const ask = (forwarded: string) => fetch(`${base}/api/chat`, {
      method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', 'X-Forwarded-For': forwarded },
      body: JSON.stringify({ message: 'Unrelated topic xyzzy' }),
    });
    expect((await ask('198.51.100.1, 203.0.113.5')).status).toBe(200);
    expect((await ask('198.51.100.2, 203.0.113.5')).status).toBe(429);
  });

  it('skips time quotas only for loopback requests to the dev server', async () => {
    localDevelopment = true;
    process.env.DORY_CHAT_PER_MINUTE = '1';
    process.env.DORY_CHAT_PER_IP_DAY = '1';
    process.env.DORY_CHAT_GLOBAL_DAY = '1';
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'Run dory build.', answerable: true, citations: ['S1'] }) } }] }), { status: 200 });
      return fetchReal(input, init);
    });
    const question = { message: 'How do I build Dory?' };
    const localStatuses = [];
    for (let i = 0; i < 4; i++) localStatuses.push((await post(base, question)).status);
    expect(localStatuses).toEqual([200, 200, 200, 200]);

    const publicRequest = () => new Promise<number>((resolve, reject) => {
      const body = JSON.stringify(question);
      const req = request(`${base}/api/chat`, {
        method: 'POST',
        headers: { Host: 'docs.example', Origin: 'http://docs.example', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      }, res => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      });
      req.on('error', reject);
      req.end(body);
    });
    expect(await publicRequest()).toBe(200);
    expect(await publicRequest()).toBe(429);
  });

  it('uses the selected documentation locale for sources and replies even when the conversation is in another language', async () => {
    mkdirSync(join(docsDir, 'fr', 'v1'), { recursive: true });
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({
      basePath: '/manual',
      i18n: { defaultLocale: 'en', locales: [{ code: 'en' }, { code: 'fr' }] },
      versions: [{ id: 'v1' }],
    }));
    writeFileSync(join(docsDir, 'fr', 'v1', 'démarrage.mdx'), '# Démarrage\nInstallez Dory avec pnpm et lancez dory build pour créer votre documentation.\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const request = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
        const translated = request.messages[1].content.includes('/manual/fr/');
        expect(request.messages[0].content).toContain(`answer and all follow-up questions in the selected documentation language (${translated ? 'fr' : 'en'})`);
        expect(request.messages[1].content).toContain(translated ? '(/fr/v1/démarrage' : '(/getting-started');
        expect(request.messages[1].content).not.toContain(translated ? '(/getting-started' : '(/fr/');
        const result = { answer: translated ? 'Lancez dory build.' : 'Run dory build.', answerable: true, citations: ['S1'] };
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }), { status: 200 });
      }
      return fetchReal(input, init);
    });
    const response = await post(base, {
      message: 'How do I build with pnpm?', pathname: '/manual/fr/v1/d%C3%A9marrage',
      history: [{ role: 'assistant', content: 'You can install Dory with pnpm.' }],
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ answer: 'Lancez dory build.', citations: [{ url: expect.stringMatching(/^\/fr\/v1\//) }] });

    const defaultResponse = await post(base, { message: 'Comment utiliser Dory avec pnpm?', pathname: '/manual/getting-started' });
    expect(defaultResponse.status).toBe(200);
    expect(await defaultResponse.json()).toMatchObject({ answer: 'Run dory build.', citations: [{ url: expect.stringMatching(/^\/getting-started/) }] });
  });

  it('retrieves translated sources for a question written without spaces', async () => {
    mkdirSync(join(docsDir, 'ja'));
    writeFileSync(join(docsDir, 'dory.json'), JSON.stringify({ i18n: { defaultLocale: 'en', locales: [{ code: 'en' }, { code: 'ja' }] } }));
    writeFileSync(join(docsDir, 'ja', 'install.mdx'), '# インストール\nこの手順ではアプリケーションをインストールする方法を説明します。\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const result = { answer: 'インストール手順をご覧ください。', answerable: true, citations: ['S1'] };
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
      }
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'インストール方法は？', pathname: '/ja/install' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ citations: [{ url: expect.stringMatching(/^\/ja\/install/) }] });
  });

  it('rejects oversized questions before a model call', async () => {
    const fetchReal = globalThis.fetch.bind(globalThis);
    const provider = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => fetchReal(input, init));
    const response = await post(base, { message: 'x'.repeat(601) });
    expect(response.status).toBe(400);
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('preserves complete Mermaid diagrams and code examples in bounded source evidence', async () => {
    const diagram = '```mermaid\nflowchart LR\n  A[Write MDX] --> B[Build Dory]\n```';
    const example = '```mdx\n# Heading inside example\n<Callout title="Dory">Build docs</Callout>\n```';
    writeFileSync(join(docsDir, 'diagrams.mdx'), `# Dory diagrams\nExplain the Dory build process.\n${diagram}\n${example}\n`);
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const body = JSON.parse(String(init?.body)) as { max_completion_tokens: number; messages: Array<{ content: string }> };
        expect(body.messages[0].content).toContain('complete fenced mermaid diagram');
        expect(body.messages[1].content).toContain(diagram);
        expect(body.messages[1].content).toContain(example);
        expect(body.max_completion_tokens).toBe(1000);
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: `The Dory build process:\n${diagram}`, answerable: true, citations: ['S1'] }) } }] }));
      }
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'Explain Dory diagrams', pathname: '/diagrams' });
    expect(response.status).toBe(200);
    expect((await response.json() as { answer: string }).answer).toContain(diagram);
  });

  it('returns only selected source-owned media and never trusts provider URLs', async () => {
    mkdirSync(join(docsDir, 'assets'));
    for (const name of ['architecture.png', 'demo.webp', 'tour.mp4', 'guide.mp3']) writeFileSync(join(docsDir, 'assets', name), 'test-media');
    writeFileSync(join(docsDir, 'media.mdx'), '# Dory media guide\nSee the Dory architecture and follow the tour.\n![Architecture](./assets/architecture.png)\n<Image src="/assets/demo.webp" alt="Dory demo" />\n<video src="./assets/tour.mp4" title="Dory tour" />\n<audio><source src="./assets/guide.mp3" /></audio>\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
        expect(body.messages[1].content).toContain('"id":"S1M1","type":"image","url":"/assets/architecture.png","alt":"Architecture","sourceId":"S1"');
        expect(body.messages[1].content).toContain('"type":"video"');
        expect(body.messages[1].content).toContain('"type":"audio"');
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'See this Dory architecture and tour.', answerable: true, citations: ['S1'], media: ['S1M1', 'S1M2', 'S1M3', 'S1M4', 'made-up', { url: 'https://attacker.example/tracking.png' }] }) } }] }));
      }
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'Explain Dory media', pathname: '/media' });
    expect(response.status).toBe(200);
    const result = await response.json() as { media: Array<{ type: string; url: string; sourceId: string; alt: string }> };
    expect(result.media).toHaveLength(4);
    expect(result.media.map(media => media.type)).toEqual(['image', 'image', 'video', 'audio']);
    expect(result.media[0]).toMatchObject({ sourceId: 'S1', alt: 'Architecture' });
    expect(JSON.stringify(result)).not.toContain('attacker');
  });

  it('excludes hidden files, symlinks, traversal, executable media, and code examples from the media inventory', async () => {
    mkdirSync(join(docsDir, 'assets'));
    writeFileSync(join(docsDir, '.secret.png'), 'private');
    writeFileSync(join(docsDir, 'assets', 'unsafe.html'), '<script>alert(1)</script>');
    symlinkSync(join(docsDir, '.secret.png'), join(docsDir, 'assets', 'symlink.png'));
    writeFileSync(join(docsDir, 'unsafe.mdx'), '# Dory unsafe media\nDory media inventory must only contain safe documentation assets.\n![secret](/.secret.png)\n![linked](./assets/symlink.png)\n![traversal](/%2e%2e/.secret.png)\n![html](./assets/unsafe.html)\n![data](data:image/png;base64,AAAA)\n![unsafe](javascript:alert)\n![credentials](https://user:pass@example.com/image.png)\n```mdx\n<Image src="https://example.com/example.png" />\n```\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
        expect(body.messages[1].content).not.toContain('Available media');
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'Only use safe Dory media.', answerable: true, citations: ['S1'], media: ['S1M1'] }) } }] }));
      }
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'Dory unsafe media', pathname: '/unsafe' });
    expect(response.status).toBe(200);
    expect((await response.json() as { media: unknown[] }).media).toEqual([]);
  });

  it('supports source SVGs and HTTPS CDN images while restricting media to cited sections', async () => {
    writeFileSync(join(docsDir, 'architecture.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    writeFileSync(join(docsDir, 'architecture.mdx'), '# Dory architecture\nThe Dory architecture builds documentation from MDX.\n![Diagram](/architecture.svg)\n![Screenshot](https://cdn.example/images/render?id=demo)\n![Internal](https://127.0.0.1/private.png)\n\n## Other Dory architecture\nThis other Dory architecture section has a separate screenshot.\n![Other](https://cdn.example/other.png)\n');
    const fetchReal = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).startsWith('https://provider.example')) {
        const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
        const prompt = body.messages[1].content;
        expect(prompt).toContain('"url":"/architecture.svg"');
        expect(prompt).toContain('"url":"https://cdn.example/images/render?id=demo"');
        expect(prompt).not.toContain('"url":"https://127.0.0.1/private.png"');
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answer: 'Dory builds MDX documentation.', answerable: true, citations: ['S1'], media: ['S1M1', 'S1M2', 'S2M1'] }) } }] }));
      }
      return fetchReal(input, init);
    });
    const response = await post(base, { message: 'Explain Dory architecture', pathname: '/architecture' });
    expect(response.status).toBe(200);
    const result = await response.json() as { media: Array<{ sourceId: string; url: string }> };
    expect(result.media.map(media => media.url)).toEqual(['/architecture.svg', 'https://cdn.example/images/render?id=demo']);
    expect(result.media.every(media => media.sourceId === 'S1')).toBe(true);
  });
});

describe('chat rate limiter address table', () => {
  let takeSlot: typeof import('./chat-server').takeSlot;
  const previous = { ...process.env };
  const hour = 3_600_000;

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    process.env.DORY_CHAT_PER_MINUTE = '1';
    process.env.DORY_CHAT_GLOBAL_DAY = '2000';
    process.env.DORY_CHAT_MAX_CONCURRENT = '10';
    ({ takeSlot } = await import('./chat-server'));
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env = { ...previous };
  });

  const take = (ip: string) => {
    const slot = takeSlot(ip);
    if (!slot.ok) throw new Error(`No slot for ${ip}`);
    return slot;
  };
  const visit = (ip: string, charge: boolean) => {
    const slot = take(ip);
    if (charge) expect(slot.charge()).toEqual({ ok: true });
    slot.release();
  };
  const expectLimited = (ip: string) => {
    const slot = take(ip);
    expect(takeSlot(ip).ok).toBe(false);
    expect(slot.charge()).toEqual({ ok: true });
    slot.release();
    expect(take(ip).charge().ok).toBe(false);
  };

  it('keeps limiting an address that arrives when the table is full of idle addresses', () => {
    for (let i = 0; i < 5000; i++) visit(`idle-${i}`, false);
    expectLimited('203.0.113.7');
  });

  it('drops addresses whose daily usage has expired and keeps limiting new ones', () => {
    for (let i = 0; i < 2000; i++) visit(`first-${i}`, true);
    vi.advanceTimersByTime(25 * hour);
    for (let i = 0; i < 2000; i++) visit(`second-${i}`, true);
    vi.advanceTimersByTime(25 * hour);
    for (let i = 0; i < 1000; i++) visit(`third-${i}`, true);
    expectLimited('203.0.113.7');
    expectLimited('203.0.113.8');
  });
});
