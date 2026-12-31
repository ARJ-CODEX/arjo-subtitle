'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SubtitleCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_CUES = 20000;
  function parseTime(str) {
    const m = String(str || '').trim().match(/^(?:(\d+):)?([0-5]?\d):([0-5]?\d)[.,](\d{1,3})$/);
    if (!m) return null;
    const ms = Number((m[4] + '00').slice(0, 3));
    return ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + ms;
  }
  function formatTime(ms, vtt) {
    ms = Math.max(0, Math.round(Number(ms) || 0));
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60;
    const s = Math.floor(ms / 1000) % 60, milli = ms % 1000;
    const pad = (n, l) => String(n).padStart(l, '0');
    return pad(h, 2) + ':' + pad(m, 2) + ':' + pad(s, 2) + (vtt ? '.' : ',') + pad(milli, 3);
  }
  function timingParts(line) {
    if (!String(line).includes('-->')) return null;
    const parts = String(line).split('-->');
    const start = parseTime(parts[0]);
    const endParts = (parts[1] || '').trim().split(/\s+/).filter(Boolean);
    const end = parseTime(endParts[0]);
    if (start == null || end == null) return null;
    return { start, end, settings: endParts.slice(1).join(' ') };
  }
  function parseSubtitles(text) {
    const src = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    const isVtt = /^\s*WEBVTT/.test(src);
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    const cues = []; let skipped = 0; let truncated = false;
    let i = 0;
    const isBlank = (l) => l == null || l.trim() === '';
    while (i < lines.length) {
      if (isBlank(lines[i])) { i++; continue; }
      // WebVTT header (only before any cue): skip it and any header
      // metadata lines up to the blank line / first cue.
      if (!cues.length && /^\s*WEBVTT/.test(lines[i])) {
        i++;
        while (i < lines.length && !isBlank(lines[i]) && !timingParts(lines[i]) &&
               !timingParts(lines[i + 1] || '')) i++;
        continue;
      }
      if (/^\s*(NOTE|STYLE|REGION)\b/.test(lines[i])) {
        skipped++;
        while (i < lines.length && !isBlank(lines[i])) i++;
        continue;
      }
      // Optional index / cue identifier line directly before the timing
      // line. An identifier may itself contain "-->" or be purely numeric
      // (WebVTT); only a line that is a *valid* timing line is timing.
      let id = '';
      if (!timingParts(lines[i]) && timingParts(lines[i + 1] || '')) {
        id = lines[i].trim(); i++;
      }
      const timing = timingParts(lines[i] || '');
      if (!timing) { skipped++; i++; continue; } // resync on the next line
      i++;
      const expectedNext = /^\d+$/.test(id) ? Number(id) + 1 : null;
      const body = [];
      while (i < lines.length && !isBlank(lines[i])) {
        // Missing blank-line separator: a following sequential index line
        // plus a valid timing line starts the next cue instead of merging
        // the rest of the file into this cue's text. A numeric or
        // "-->"-containing dialogue line that does not match that exact
        // shape stays cue text.
        const nextTiming = timingParts(lines[i + 1] || '');
        if (/^\d+$/.test(lines[i].trim()) && nextTiming &&
            nextTiming.start >= timing.start &&
            (expectedNext == null ? body.length > 0 : Number(lines[i].trim()) === expectedNext)) break;
        body.push(lines[i]); i++;
      }
      cues.push({ start: timing.start, end: Math.max(timing.end, timing.start),
                  text: body.join('\n').trim(),
                  // SRT indices are renumbered on export; a numeric WebVTT
                  // cue identifier is real data and is preserved.
                  id: /^\d+$/.test(id) && !isVtt ? '' : id,
                  settings: timing.settings });
      if (cues.length >= MAX_CUES) {
        truncated = lines.slice(i).some((l) => l.trim() !== '');
        break;
      }
    }
    cues.sort((a, b) => a.start - b.start || a.end - b.end);
    return { cues, skipped, truncated, format: isVtt ? 'vtt' : 'srt' };
  }
  function formatSubtitles(cues, format) {
    const vtt = format === 'vtt';
    const sorted = (cues || []).slice().sort((a, b) => a.start - b.start || a.end - b.end);
    const blocks = sorted.map((c, i) => {
      const timing = formatTime(c.start, vtt) + ' --> ' + formatTime(Math.max(c.end, c.start), vtt) +
        (c.settings ? ' ' + String(c.settings).replace(/[\r\n]+/g, ' ') : '');
      // A blank line inside cue text would split the block on re-import and
      // silently lose the rest; collapse blank lines instead.
      const text = String(c.text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]*\n+/g, '\n');
      const idLine = vtt && c.id ? String(c.id).replace(/[\r\n]+/g, ' ') + '\n' : '';
      return idLine + (vtt ? '' : (i + 1) + '\n') + timing + '\n' + text;
    });
    return (vtt ? 'WEBVTT\n\n' : '') + blocks.join('\n\n') + (blocks.length ? '\n' : '');
  }
  function shiftCues(cues, deltaMs) {
    const d = Math.round(Number(deltaMs) || 0);
    let clamped = 0;
    const out = (cues || []).map((c) => {
      let start = c.start + d, end = c.end + d;
      if (start < 0) { clamped++; end = Math.max(0, end); start = 0; }
      return { ...c, start, end: Math.max(end, start) };
    });
    return { cues: out, clamped };
  }
  function scaleCues(cues, factor, anchorMs) {
    const f = Number(factor);
    if (!Number.isFinite(f) || f <= 0) return { cues: (cues || []).slice(), error: 'Invalid factor.' };
    const a = Number(anchorMs) || 0;
    return { cues: (cues || []).map((c) => ({ ...c,
      start: Math.max(0, Math.round(a + (c.start - a) * f)),
      end: Math.max(0, Math.round(a + (c.end - a) * f)),
    })) };
  }
  function framerateFactor(fromFps, toFps) {
    const a = Number(fromFps), b = Number(toFps);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
    return a / b;
  }
  function twoPointSync(cues, srcA, dstA, srcB, dstB) {
    if (srcB === srcA) return { cues: (cues || []).slice(), error: 'Anchor points must differ.' };
    const f = (dstB - dstA) / (srcB - srcA);
    if (!Number.isFinite(f) || f <= 0) return { cues: (cues || []).slice(), error: 'Invalid anchor mapping.' };
    const map = (t) => Math.max(0, Math.round(dstA + (t - srcA) * f));
    return { cues: (cues || []).map((c) => ({ ...c, start: map(c.start), end: Math.max(map(c.end), map(c.start)) })),
             factor: f };
  }
  function stripTags(text) {
    return String(text || '').replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '');
  }
  function replaceInCues(cues, find, replacement, useRegex, ignoreCase) {
    if (!find) return { cues, count: 0 };
    if (useRegex && String(find).length > 500)
      return { cues, count: 0, error: 'Pattern is too long (500 characters max).' };
    // Reject classic catastrophic-backtracking shapes (nested quantifiers,
    // backreferences) instead of hanging the editor on long cue text.
    if (useRegex && (/\((?:\?[:=!]|\?<[=!])?[^()]*[+*][^()]*\)\s*(?:[+*]|\{\d)/.test(find) ||
                     /\\[1-9]/.test(find)))
      return { cues, count: 0, error: 'Pattern rejected: nested quantifiers/backreferences can hang on long text.' };
    let re;
    try {
      re = useRegex ? new RegExp(find, ignoreCase ? 'gi' : 'g')
                    : new RegExp(String(find).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ignoreCase ? 'gi' : 'g');
    } catch (err) { return { cues, count: 0, error: 'Invalid pattern: ' + err.message }; }
    let count = 0;
    const out = (cues || []).map((c) => ({
      ...c, text: String(c.text || '').replace(re, () => { count++; return replacement; }),
    }));
    return { cues: out, count };
  }
  function analyze(cues) {
    const list = (cues || []).slice().sort((a, b) => a.start - b.start || a.end - b.end);
    let overlaps = 0, longLines = 0, fastCps = 0, empty = 0, totalChars = 0;
    list.forEach((c, i) => {
      const plain = stripTags(c.text).replace(/\n/g, ' ').trim();
      totalChars += plain.length;
      if (!plain) empty++;
      if (String(c.text || '').split('\n').some((l) => stripTags(l).length > 42)) longLines++;
      const dur = Math.max(1, c.end - c.start) / 1000;
      if (plain.length / dur > 21) fastCps++;
      if (i > 0 && c.start < list[i - 1].end) overlaps++;
    });
    return { count: list.length, overlaps, longLines, fastCps, empty, totalChars,
             firstStart: list.length ? list[0].start : 0,
             lastEnd: list.length ? Math.max(...list.map((c) => c.end)) : 0 };
  }
  function fixOverlaps(cues, minGapMs) {
    const gap = Math.max(0, Math.round(Number(minGapMs) || 0));
    const out = (cues || []).map((c) => ({ ...c }))
      .sort((a, b) => a.start - b.start || a.end - b.end);
    let fixed = 0;
    for (let i = 1; i < out.length; i++) {
      if (out[i].start < out[i - 1].end + gap) {
        out[i - 1].end = Math.max(out[i - 1].start, out[i].start - gap);
        fixed++;
      }
    }
    return { cues: out, fixed };
  }
  function removeEmpty(cues) {
    const out = (cues || []).filter((c) => stripTags(c.text).trim() !== '');
    return { cues: out, removed: (cues || []).length - out.length };
  }
  return { MAX_CUES, parseTime, formatTime, parseSubtitles, formatSubtitles, shiftCues,
           scaleCues, framerateFactor, twoPointSync, stripTags, replaceInCues, analyze,
           fixOverlaps, removeEmpty };
});
