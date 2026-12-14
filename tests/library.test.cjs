'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, normalize } = require('../host/library.cjs');
const { plan, generate } = require('../host/illustrate.cjs');
test('appearance follows a stable connection, never a rotating run or credential', () => {
  const base = {
    mode: 'remote',
    origin: 'https://example.org',
    profile: 'default',
    task: 'example',
    readToken: 'mock',
    runId: 'turn1',
  };
  const key = slot('hermes', base);
  assert.equal(key, slot('hermes', { ...base, runId: 'turn2', readToken: 'new' }));
  assert.notEqual(key, slot('ahc', base));
  for (const field of ['profile', 'task', 'origin'])
    assert.notEqual(key, slot('hermes', { ...base, [field]: 'other' }));
  assert.notEqual(slot('ahc', base), slot('ahc', { ...base, routeDigest: 'a'.repeat(64) }));
  assert.notEqual(slot('ahc', { mode: 'demo' }), slot('hermes', { mode: 'demo' }));
});
test('reject malformed packages before decoding', () => {
  const pack = {
    format: 'companion/1',
    name: 'A',
    frames: [{ src: 'https://example.org', face: [0, 0, 90] }, ...Array(7).fill(null)],
  };
  for (const change of [
    {},
    { format: 'companion/2' },
    { name: '\u202e' },
    { frames: [] },
    { frames: Array(8).fill(null) },
  ])
    assert.throws(() => normalize({ ...pack, ...change }, null, true));
});
test('reject remote plaintext, credentials in URLs, fragments and automatic draft plus batch', () => {
  for (const endpoint of [
    'http://example.org/images/edits',
    'https://u@host/images/edits',
    'https://host/images/edits#key',
    'https://host/images/edits?token=abc',
  ]) {
    assert.throws(() => plan({ endpoint }), /HTTPS/);
  }
  assert.throws(
    () => plan({ endpoint: 'https://example.org/images/edits', model: 'example', key: '', ids: [0, 1] }),
    /角色包/
  );
});
const job = {
  endpoint: 'http://127.0.0.1:8080/v1/images/edits',
  model: 'local',
  key: '',
  refs: [{ src: 'data:image/png;base64,AA==' }],
  ids: [1, 2, 3],
  brief: 'demo',
};
test('refusal and cancellation dispatch no image requests', async () => {
  let sent = 0;
  for (const confirm of [true, false]) {
    const controller = new AbortController();
    const result = await generate(job, {
      signal: controller.signal,
      confirm: async () => {
        if (confirm) controller.abort();
        return confirm;
      },
      send: () => {
        sent++;
      },
    });
    assert.equal(result.cancelled, true);
  }
  assert.equal(sent, 0);
});
test('unexpected response does not trigger retries, redirects or following frames', async () => {
  let calls = 0;
  await assert.rejects(
    generate(job, {
      signal: new AbortController().signal,
      confirm: async () => true,
      send: async (url, o) => {
        calls++;
        assert.equal(o.redirect, 'error');
        assert.equal(o.credentials, 'omit');
        assert.equal(o.body.get('n'), '1');
        return new Response('not an image', { status: 429 });
      },
    }),
    /429/
  );
  assert.equal(calls, 1);
});
test('cancelling mid-batch retains the first frame and never starts the next request', async () => {
  const controller = new AbortController();
  const bytes = Buffer.alloc(40);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(bytes);
  bytes.writeUInt32BE(100, 16);
  bytes.writeUInt32BE(100, 20);
  const calls = [],
    seen = [];
  const result = await generate(job, {
    signal: controller.signal,
    confirm: async (detail) => detail.includes('3 次請求'),
    codec: { createFromBuffer: () => ({ isEmpty: () => false, toDataURL: () => 'frame' }) },
    send: async (_, options) => {
      calls.push(options.body.get('prompt'));
      return Response.json({ data: [{ b64_json: bytes.toString('base64') }] });
    },
    receive: (id, frame) => {
      seen.push([id, frame]);
      controller.abort();
    },
  });
  assert.deepEqual(result, { cancelled: true, completed: 1 });
  assert.deepEqual(seen, [[1, 'frame']]);
  assert.equal(calls.length, 1);
});
test('oversized and invalid image responses stop the batch before decode', async () => {
  for (const body of [
    '{}',
    JSON.stringify({ data: [{ b64_json: Buffer.alloc(40).toString('base64') }] }),
    Buffer.alloc(20 * 1024 * 1024 + 1),
  ]) {
    let requests = 0,
      decoded = false;
    await assert.rejects(
      generate(job, {
        signal: new AbortController().signal,
        confirm: async () => true,
        send: async () => {
          requests++;
          return new Response(body);
        },
        codec: {
          createFromBuffer: () => {
            decoded = true;
          },
        },
      })
    );
    assert.equal(requests, 1);
    assert.equal(decoded, false);
  }
});
