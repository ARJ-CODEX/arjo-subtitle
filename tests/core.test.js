'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../src/core.js');
const SRT = '1\n00:00:01,000 --> 00:00:03,500\nHello <i>world</i>\n\n' +
  '2\n00:01:02,250 --> 00:01:04,000\nSecond line\ncontinued\n';
test('parse SRT with BOM, CRLF and multi-line text', () => {
  const r = core.parseSubtitles('\uFEFF' + SRT.replace(/\n/g, '\r\n'));
  assert.strictEqual(r.cues.length, 2);
  assert.strictEqual(r.cues[0].start, 1000);
  assert.strictEqual(r.cues[1].start, 62250);
  assert.strictEqual(r.cues[1].text, 'Second line\ncontinued');
  assert.strictEqual(r.format, 'srt');
});
test('parse WebVTT: header, NOTE, cue ids, settings, dot times', () => {
  const vtt = 'WEBVTT - title\n\nNOTE this is ignored\n\ncue-1\n' +
    '00:00:01.000 --> 00:00:02.500 align:center\nHi\n\n00:00:03.000 --> 00:00:04.000\nThere\n';
  const r = core.parseSubtitles(vtt);
  assert.strictEqual(r.format, 'vtt');
  assert.strictEqual(r.cues.length, 2);
  assert.strictEqual(r.cues[0].end, 2500);
  assert.ok(r.skipped >= 1);
});
test('malformed blocks are skipped, valid cues survive, sorted', () => {
  const r = core.parseSubtitles('garbage\n\n2\n00:00:05,000 --> 00:00:06,000\nB\n\n' +
    '1\n00:00:01,000 --> 00:00:02,000\nA\n\n3\nnot a time --> nope\nC\n');
  assert.strictEqual(r.cues.length, 2);
  assert.strictEqual(r.cues[0].text, 'A');
  assert.ok(r.skipped >= 2);
});
test('round trip SRT and VTT', () => {
  const cues = core.parseSubtitles(SRT).cues;
  assert.deepStrictEqual(core.parseSubtitles(core.formatSubtitles(cues, 'srt')).cues, cues);
  assert.deepStrictEqual(core.parseSubtitles(core.formatSubtitles(cues, 'vtt')).cues, cues);
  assert.ok(core.formatSubtitles(cues, 'vtt').startsWith('WEBVTT'));
});
test('time parse/format edges', () => {
  assert.strictEqual(core.parseTime('01:02:03,456'), 3723456);
  assert.strictEqual(core.parseTime('02:03.5'), 123500);
  assert.strictEqual(core.parseTime('99:99:99,999'), null);
  assert.strictEqual(core.formatTime(3723456), '01:02:03,456');
  assert.strictEqual(core.formatTime(-50, true), '00:00:00.000');
});
test('shift clamps at zero and reports', () => {
  const r = core.shiftCues([{ start: 1000, end: 3000, text: 'a' }], -2500);
  assert.deepStrictEqual(r.cues[0], { start: 0, end: 500, text: 'a' });
  assert.strictEqual(r.clamped, 1);
});
test('framerate factor and scale', () => {
  const f = core.framerateFactor(23.976, 25);
  assert.ok(Math.abs(f - 0.95904) < 1e-9);
  assert.strictEqual(core.framerateFactor(0, 25), null);
  const r = core.scaleCues([{ start: 100000, end: 102000, text: 'x' }], f, 0);
  assert.strictEqual(r.cues[0].start, 95904);
});
test('two-point sync maps anchors exactly', () => {
  const cues = [{ start: 10000, end: 12000, text: 'a' }, { start: 110000, end: 112000, text: 'b' }];
  const r = core.twoPointSync(cues, 10000, 11000, 110000, 116000);
  assert.strictEqual(r.cues[0].start, 11000);
  assert.strictEqual(r.cues[1].start, 116000);
  assert.ok(core.twoPointSync(cues, 5, 5, 5, 9).error);
});
test('replace literal/regex, bad regex reported', () => {
  const cues = [{ start: 0, end: 1, text: 'a.b A.B' }];
  assert.strictEqual(core.replaceInCues(cues, 'a.b', 'x', false, true).count, 2);
  assert.ok(core.replaceInCues(cues, '(', 'x', true, false).error);
});
test('analyze, fix overlaps, remove empty, strip tags', () => {
  const cues = [
    { start: 0, end: 3000, text: '<b>Hi</b>' },
    { start: 2000, end: 4000, text: 'overlap' },
    { start: 5000, end: 6000, text: '   ' },
  ];
  const a = core.analyze(cues);
  assert.strictEqual(a.overlaps, 1); assert.strictEqual(a.empty, 1);
  const fixed = core.fixOverlaps(cues, 40);
  assert.strictEqual(fixed.cues[0].end, 1960);
  assert.strictEqual(core.removeEmpty(cues).removed, 1);
  assert.strictEqual(core.stripTags('<i>x</i>{\\an8}y'), 'xy');
});
