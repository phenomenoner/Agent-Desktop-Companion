'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough, Writable } = require('node:stream');
const { execFileSync } = require('node:child_process');
const { Voice } = require('../host/voice.cjs');

test(
  'Windows recognizer returns the actual phrase with a matching language voice',
  { skip: process.platform !== 'win32' },
  async () => {
    const voice = new Voice();
    voice._script = require('node:path').join(__dirname, 'voice-pipe.ps1');
    const text = await voice.listen(() => {});
    assert.ok(['測試語音', 'local test'].includes(text));
  }
);

function fakeSpawn() {
  const calls = [];
  function spawn(exe, args, options) {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.input = '';
    child.stdin = new Writable({
      write(chunk, encoding, cb) {
        child.input += chunk.toString();
        cb();
      },
    });
    child.killed = false;
    child.kill = () => {
      child.killed = true;
      child.emit('close', null);
    };
    calls.push({ exe, args, options, child });
    return child;
  }
  return { spawn, calls };
}

test('sends speech as UTF-8 stdin, never as a shell argument', async () => {
  const fake = fakeSpawn();
  const voice = new Voice({ spawn: fake.spawn });
  const text = '你好; $(unsafe)';
  const pending = voice.speak(text);
  const call = fake.calls[0];
  assert.equal(call.options.shell, false);
  assert.equal(call.args.includes(text), false);
  assert.deepEqual(JSON.parse(call.child.input), { text });
  call.child.stdout.end('{"ok":true}');
  call.child.emit('close', 0);
  await pending;
});

test('release before ready never leaves a listening child', async () => {
  const fake = fakeSpawn(),
    voice = new Voice({ spawn: fake.spawn });
  const pending = voice.listen();
  voice.release();
  await assert.rejects(pending, { code: 'VOICE_CANCELLED' });
  assert(fake.calls[0].child.killed);
});

test('ready signal may split; release finishes only that capture', async () => {
  const fake = fakeSpawn(),
    voice = new Voice({ spawn: fake.spawn });
  let ready = 0;
  const pending = voice.listen(() => ready++);
  const { child } = fake.calls[0];
  child.stdout.write('rea');
  assert.equal(ready, 0);
  child.stdout.write('dy\r\n');
  assert.equal(ready, 1);
  assert(!child.stdin.writableEnded);
  voice.release();
  voice.release();
  assert(child.stdin.writableEnded && !child.killed);
  child.stdout.end('{"ok":true,"text":"草稿"}');
  child.emit('close', 0);
  assert.equal(await pending, '草稿');
});

test(
  'Windows recognition loop reads synthetic wave with release pipe',
  { skip: process.platform !== 'win32' },
  async () => {
    const voice = new Voice();
    voice._script = require('node:path').join(__dirname, 'voice-pipe.ps1');
    let ready = false;
    const text = await voice.listen(() => {
      ready = true;
      voice.release();
    });
    assert(ready);
    assert.equal(typeof text, 'string');
  }
);

test('cancel terminates listening and rejects without leaking transcript', async () => {
  const fake = fakeSpawn();
  const voice = new Voice({ spawn: fake.spawn });
  const pending = voice.listen();
  voice.cancel();
  await assert.rejects(pending, { code: 'VOICE_CANCELLED' });
  assert.equal(fake.calls[0].child.killed, true);
});

test('new operation cancels prior operation and returns recognized text', async () => {
  const fake = fakeSpawn();
  const voice = new Voice({ spawn: fake.spawn });
  const previous = voice.speak('hello');
  const next = voice.listen();
  await assert.rejects(previous, { code: 'VOICE_CANCELLED' });
  fake.calls[1].child.stdout.end(JSON.stringify({ ok: true, text: '測試' }));
  fake.calls[1].child.emit('close', 0);
  assert.equal(await next, '測試');
});

test('process failures and malformed output fail closed', async () => {
  const fake = fakeSpawn();
  const voice = new Voice({ spawn: fake.spawn });
  const failed = voice.listen();
  fake.calls[0].child.emit('error', new Error('private input'));
  await assert.rejects(failed, (error) => !error.message.includes('private'));
  const availability = voice.availability();
  fake.calls[1].child.stdout.end('bad output');
  fake.calls[1].child.emit('close', 0);
  assert.deepEqual(await availability, { speak: false, listen: false });
});

test(
  'real System.Speech synthesizes a memory WAV and loads a local grammar',
  { skip: process.platform !== 'win32' },
  () => {
    const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech; $s=[System.Speech.Synthesis.SpeechSynthesizer]::new(); $m=[System.IO.MemoryStream]::new(); try { $s.SetOutputToWaveStream($m); $s.Speak('local test'); $s.SetOutputToNull(); if ($m.Length -le 44) { throw 'empty wave' }; $r=[System.Speech.Recognition.SpeechRecognitionEngine]::new(); try { $b=[System.Speech.Recognition.GrammarBuilder]::new(); $b.Culture=$r.RecognizerInfo.Culture; $b.Append('local test'); $g=[System.Speech.Recognition.Grammar]::new($b); $r.LoadGrammar($g); $r.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new()) } finally { $r.Dispose() } } finally { $s.Dispose(); $m.Dispose() }; 'ok'`;
    const result = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', timeout: 30000 }
    );
    assert.match(result, /ok/);
  }
);
