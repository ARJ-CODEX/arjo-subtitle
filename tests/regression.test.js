'use strict';
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const core = require('../src/core.js');
const root = path.join(__dirname, '..'); const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
test('over-cap input is flagged truncated, not silent', () => {
  const many = Array.from({ length: core.MAX_CUES + 5 }, (_, i) =>
    (i + 1) + '\n00:00:01,000 --> 00:00:02,000\ncue ' + i + '\n').join('\n');
  const p = core.parseSubtitles(many);
  assert.strictEqual(p.cues.length, core.MAX_CUES); assert.strictEqual(p.truncated, true);
});
test('vtt id/settings round-trip; blank line in text cannot lose tail', () => {
  const p = core.parseSubtitles('WEBVTT\n\nmyid\n00:00:01.000 --> 00:00:02.000 position:50%\nHi\n');
  const out = core.formatSubtitles(p.cues, 'vtt');
  assert.match(out, /myid/); assert.match(out, /position:50%/);
  const rt = core.parseSubtitles(core.formatSubtitles(
    [{ start: 0, end: 1000, text: 'line1\n\nline2' }], 'srt'));
  assert.strictEqual(rt.cues[0].text, 'line1\nline2');
});
test('ReDoS pattern rejected fast; normal regex still works', () => {
  const t = Date.now();
  const r = core.replaceInCues([{ start: 0, end: 1, text: 'a'.repeat(40) + '!' }], '(a+)+$', 'x', true, false);
  assert.ok(r.error); assert.ok(Date.now() - t < 1000);
  assert.strictEqual(core.replaceInCues([{ start: 0, end: 1, text: 'a1 b2' }], '\\d', '#', true, false).count, 2);
});
test('analyze/fixOverlaps are order-independent', () => {
  const cues = [{ start: 5000, end: 9000, text: 'b' }, { start: 0, end: 6000, text: 'a' }];
  assert.strictEqual(core.analyze(cues).overlaps, 1);
  assert.strictEqual(core.analyze(cues).lastEnd, 9000);
  const fixed = core.fixOverlaps(cues, 40).cues;
  assert.ok(fixed[0].end <= fixed[1].start - 40);
});
test('packaging/license/nav/copy-truncation guards', () => {
  assert.strictEqual(JSON.parse(read('package.json')).build.afterPack, 'scripts/after-pack.js');
  assert.ok(!/Pro license/.test(read('LICENSE')));
  assert.match(read('main.js'), /url !== INDEX_URL/);
  assert.ok(!/slice\(0, 100000\)/.test(read('main.js')));
});

test('B1: $-patterns in replacement and cue text are literal, byte-exact', () => {
  for (const rep of ['Costs $$5 and $&', "$'", '$`', '$$', '$1', '$&$1$$']) {
    assert.strictEqual(
      core.replaceInCues([{ start: 0, end: 1, text: 'Price X end' }], 'X', rep, false, false).cues[0].text,
      'Price ' + rep + ' end', 'literal ' + rep);
    assert.strictEqual(
      core.replaceInCues([{ start: 0, end: 1, text: 'Price X end' }], '(X)', rep, true, false).cues[0].text,
      'Price ' + rep + ' end', 'regex ' + rep);
  }
  const srt = "1\n00:00:01,000 --> 00:00:02,000\nCosts $$5 and $& $' $` $1\n";
  assert.strictEqual(core.formatSubtitles(core.parseSubtitles(srt).cues, 'srt'), srt);
});

test('#2: numeric / arrow / timing-like cue text parses as text', () => {
  const num = core.parseSubtitles(
    '1\n00:00:01,000 --> 00:00:02,000\n42\n\n2\n00:00:03,000 --> 00:00:04,000\nHello\n');
  assert.deepStrictEqual(num.cues.map((c) => c.text), ['42', 'Hello']);
  const arrow = core.parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\nGo --> there\n');
  assert.strictEqual(arrow.cues[0].text, 'Go --> there');
  const timingLike = core.parseSubtitles(
    '1\n00:00:01,000 --> 00:00:02,000\n00:00:05,000 --> 00:00:06,000\n');
  assert.strictEqual(timingLike.cues.length, 1);
  assert.strictEqual(timingLike.cues[0].text, '00:00:05,000 --> 00:00:06,000');
  // Identifier containing --> is an identifier, not a broken timing line.
  const idArrow = core.parseSubtitles(
    'WEBVTT\n\nintro --> part\n00:00:01.000 --> 00:00:02.000\nHi\n');
  assert.strictEqual(idArrow.cues.length, 1);
  assert.strictEqual(idArrow.cues[0].id, 'intro --> part');
});

test('#2: numeric WebVTT id preserved; missing blank separator still splits', () => {
  const vtt = core.parseSubtitles('WEBVTT\n\n42\n00:00:01.000 --> 00:00:02.000\nHello\n');
  assert.strictEqual(vtt.cues[0].id, '42');
  assert.match(core.formatSubtitles(vtt.cues, 'vtt'), /\n42\n00:00:01\.000/);
  const noBlank = core.parseSubtitles(
    '1\n00:00:01,000 --> 00:00:02,000\n42\n2\n00:00:03,000 --> 00:00:04,000\nHello\n');
  assert.deepStrictEqual(noBlank.cues.map((c) => c.text), ['42', 'Hello']);
  // Garbage lines resync instead of swallowing the next valid cue.
  const resync = core.parseSubtitles('garbage\nmore garbage\n1\n00:00:01,000 --> 00:00:02,000\nHi\n');
  assert.strictEqual(resync.cues.length, 1);
  assert.strictEqual(resync.cues[0].text, 'Hi');
  assert.ok(resync.skipped >= 2);
  // WebVTT header metadata does not become a cue or swallow one.
  const meta = core.parseSubtitles(
    'WEBVTT\nKind: captions\nLanguage: en\n\n00:00:01.000 --> 00:00:02.000\nHi\n');
  assert.strictEqual(meta.cues.length, 1);
  assert.strictEqual(meta.cues[0].text, 'Hi');
});

test('B2/#3 static: commit-on-input, invalid kept, guards, error surfacing', () => {
  const r = read('src/renderer.js');
  assert.match(r, /addEventListener\('input'/, 'text commits on input');
  assert.match(r, /function commitPendingEdits\(\)/);
  assert.ok((r.match(/commitPendingEdits\(\)/g) || []).length >= 10,
    'pending edits committed before re-render/export/actions');
  assert.match(r, /Your typed value is kept/, 'invalid time not reverted silently');
  assert.match(r, /e\.key !== 'Escape'/, 'Escape reverts a kept invalid edit');
  assert.match(r, /function hasUnsavedWork\(\)/);
  assert.match(r, /window\.__arjoHasUnsaved = hasUnsavedWork/);
  assert.match(r, /tableEdited \|\| invalidEdit/, 'parse guards table edits');
  assert.ok(r.indexOf("lastParsedRaw = $('#rawText').value") >
            r.indexOf('if (!r.cues.length)'), 'failed parse keeps lastParsedRaw');
  assert.match(r, /Export failed: /, 'save failure surfaced');
  assert.match(r, /Copy failed: /, 'copy failure surfaced');
  assert.match(r, /Open failed: /, 'open failure surfaced');
  assert.match(r, /Could not open the link/, 'external-link failure surfaced');
  const m = read('main.js');
  assert.match(m, /win\.on\('close'/, 'window close guard');
  assert.match(m, /__arjoHasUnsaved/, 'close guard asks renderer');
  assert.match(m, /Discard and close/);
  assert.match(m, /Copy failed: /, 'main copy failure returned, not thrown');
});
