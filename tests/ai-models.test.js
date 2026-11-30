import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { handleAiModels } from '../server/aiModels.js';
import { buildChatRequest } from '../server/llmProxy.js';

class Result extends EventEmitter {
  writeHead(status, headers) { this.status = status; this.headers = headers; }
  end(data) { this.data = JSON.parse(data); }
}

test('known provider ignores supplied endpoints and lists unique model IDs without credentials', async () => {
  const res = new Result();
  await handleAiModels(res, { provider: 'openai-api', baseUrl: 'http://wrong.example/v1', apiKey: 'fixture-key' }, false, async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/models');
    assert.equal(request.headers.authorization, 'Bearer fixture-key');
    assert.equal(request.redirect, 'error');
    return Response.json({ data: [{ id: 'chat-2' }, { id: 'chat-1' }, { id: 'chat-1' }, { id: 'fixture-key' }] });
  });
  assert.deepEqual(res.data, { models: ['chat-1', 'chat-2'], partial: false });
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('native providers page, use provider headers, and discover only Gemini text-generation models', async () => {
  for (const provider of ['anthropic', 'gemini']) {
    const res = new Result();
    let pages = 0;
    await handleAiModels(res, { provider, apiKey: 'fixture-key' }, false, async (url, request) => {
      const endpoint = new URL(url);
      assert.equal(++pages, endpoint.searchParams.has(provider === 'anthropic' ? 'after_id' : 'pageToken') ? 2 : 1);
      assert.equal(endpoint.searchParams.get('key'), null);
      if (provider === 'anthropic') {
        assert.equal(request.headers['x-api-key'], 'fixture-key');
        assert.equal(endpoint.pathname, '/v1/models');
        return Response.json({ data: [{ id: 'model-' + pages }], has_more: pages === 1, last_id: 'next' });
      }
      assert.equal(request.headers['x-goog-api-key'], 'fixture-key');
      assert.equal(endpoint.pathname, '/v1beta/models');
      return Response.json({ models: [{ name: 'models/model-' + pages, supportedGenerationMethods: ['generateContent'] },
        { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] }], nextPageToken: pages === 1 ? 'next' : undefined });
    });
    assert.deepEqual(res.data.models, ['model-1', 'model-2']);
    const chat = buildChatRequest({ baseUrl: provider === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://generativelanguage.googleapis.com/v1beta',
      apiProvider: provider, model: res.data.models[0], apiKey: 'fixture-key', messages: [{ role: 'user', content: 'Hi' }] });
    assert.equal(chat.provider, provider);
    assert.equal(chat.headers[provider === 'anthropic' ? 'x-api-key' : 'x-goog-api-key'], 'fixture-key');
  }
});

test('local custom endpoints keep the configured path and bearer protocol, and remote sessions are denied', async () => {
  const body = { provider: 'custom', baseUrl: 'http://127.0.0.1:9999/v1/chat/completions?version=1', apiKey: 'sk-ant-fixture' };
  const denied = new Result();
  await handleAiModels(denied, body, false, () => assert.fail('Unexpected upstream request'));
  assert.equal(denied.status, 403);
  const res = new Result();
  await handleAiModels(res, body, true, async (url, request) => {
    assert.equal(url, 'http://127.0.0.1:9999/v1/models?version=1');
    assert.equal(request.headers.authorization, 'Bearer sk-ant-fixture');
    return Response.json({ data: [{ id: 'custom-model' }] });
  });
  assert.deepEqual(res.data.models, ['custom-model']);
  const request = buildChatRequest({ ...body, apiProvider: 'custom', model: 'custom-model', messages: [] });
  assert.equal(request.provider, 'openai');
  assert.equal(request.url, body.baseUrl);
});

test('catalog errors withhold upstream diagnostics', async () => {
  const res = new Result();
  await handleAiModels(res, { provider: 'openai-api', apiKey: 'fixture-key' }, false,
    async () => Response.json({ message: 'private fixture-key' }, { status: 401 }));
  assert.equal(res.status, 502);
  assert.match(res.data.error, /rejected/);
  assert.ok(!JSON.stringify(res.data).includes('fixture-key'));
});
