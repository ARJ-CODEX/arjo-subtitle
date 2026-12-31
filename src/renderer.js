'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
let toastTimer = null;
function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3600);
}
function confirmDialog(title, message, confirmLabel) {
  return new Promise((resolve) => {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3></h3><p></p>' +
      '<div class="row"><button class="btn btn-ghost" data-a="cancel">Cancel</button>' +
      '<button class="btn" data-a="ok"></button></div></div>';
    back.querySelector('h3').textContent = title;
    back.querySelector('p').textContent = message;
    back.querySelector('[data-a="ok"]').textContent = confirmLabel || 'Confirm';
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => {
      if (e.target === back) done(false);
      const a = e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === 'ok') done(true); if (a === 'cancel') done(false);
    });
    document.body.appendChild(back);
    back.querySelector('[data-a="cancel"]').focus();
  });
}

function promptDialog(title, label, initial) {
  return new Promise((resolve) => {
    const back = document.createElement('div'); back.className = 'modal-back';
    back.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3></h3>' +
      '<label><span></span><input></label>' +
      '<div class="row"><button class="btn btn-ghost" data-a="cancel">Cancel</button>' +
      '<button class="btn" data-a="ok">OK</button></div></div>';
    back.querySelector('h3').textContent = title;
    back.querySelector('label span').textContent = label;
    const input = back.querySelector('input');
    input.value = initial || '';
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(null); if (e.key === 'Enter') done(input.value); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => {
      if (e.target === back) done(null);
      const a = e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === 'ok') done(input.value); if (a === 'cancel') done(null);
    });
    document.body.appendChild(back);
    input.focus(); input.select();
  });
}
function showView(name) {
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === 'view-' + name));
  $$('.nav-item').forEach((n) => n.classList.toggle('is-active', n.dataset.view === name));
  closeDrawer();
  $('#main').scrollTop = 0;
}
function closeDrawer() {
  $('#drawer').classList.remove('is-open'); $('#backdrop').hidden = true;
  $('#menuBtn').setAttribute('aria-expanded', 'false');
}
document.addEventListener('DOMContentLoaded', () => {
  $('#menuBtn').addEventListener('click', () => {
    const open = $('#drawer').classList.toggle('is-open');
    $('#backdrop').hidden = !open;
    $('#menuBtn').setAttribute('aria-expanded', String(open));
  });
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#backdrop').addEventListener('click', closeDrawer);
  $$('.nav-item').forEach((n) => n.addEventListener('click', () => showView(n.dataset.view)));
  $$('.arj-links a').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault();
    try {
      const r = await window.appApi.openExternal(a.href);
      if (r && !r.ok) toast(r.error || 'Could not open the link.');
    } catch (err) { toast('Could not open the link: ' + err.message); }
  }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
  if (typeof initApp === 'function') initApp();
});


const Core = window.SubtitleCore;
let cues = [];
let dirty = false;
let tableEdited = false;
let invalidEdit = false;
let fileName = 'subtitles';
let lastParsedRaw = '';
const SAMPLE = '1\n00:00:01,000 --> 00:00:03,500\nWelcome to ARJO Subtitle.\n\n' +
  '2\n00:00:04,000 --> 00:00:06,200\nShift, sync and clean subtitles offline.\n\n' +
  '3\n00:00:07,000 --> 00:00:09,000\nExport as SRT or WebVTT when ready.\n';
function setCues(next, note, fromParse) {
  cues = next; dirty = true; tableEdited = !fromParse; render();
  if (note) toast(note);
}
function fieldDiffers(el) {
  const i = Number(el.dataset.i), f = el.dataset.f;
  if (!cues[i]) return false;
  return f === 'text' ? el.value !== cues[i].text
                      : el.value !== Core.formatTime(cues[i][f]);
}
// Commit every pending table edit before any action that re-renders,
// exports or replaces the cues, so typed work is never silently
// discarded. An invalid typed time is kept in its field and blocks the
// action until it is fixed or reverted with Escape.
function commitPendingEdits() {
  let ok = true;
  $$('#cueBody [data-f]').forEach((el) => {
    const i = Number(el.dataset.i), f = el.dataset.f;
    if (!cues[i]) return;
    if (f === 'text') {
      if (el.value !== cues[i].text) { cues[i].text = el.value; dirty = true; tableEdited = true; }
      return;
    }
    const t = Core.parseTime(el.value);
    if (t == null) { ok = false; el.setAttribute('aria-invalid', 'true'); return; }
    el.removeAttribute('aria-invalid');
    if (t !== cues[i][f]) { cues[i][f] = t; dirty = true; tableEdited = true; }
    el.value = Core.formatTime(cues[i][f]);
  });
  if (!ok) {
    invalidEdit = true;
    toast('Fix the invalid cue time first (HH:MM:SS,mmm), or press Escape in that field to revert it. Nothing was discarded.');
    return false;
  }
  invalidEdit = false;
  cues.forEach((c) => { if (c.end < c.start) c.end = c.start; });
  renderStats(); renderPreviewOnly();
  return true;
}
function hasUnsavedWork() {
  if (invalidEdit) return true;
  if (dirty && cues.length) return true;
  const raw = $('#rawText');
  if (raw && raw.value !== lastParsedRaw) return true;
  return $$('#cueBody [data-f]').some(fieldDiffers);
}
window.__arjoHasUnsaved = hasUnsavedWork;
function renderStats() {
  const a = Core.analyze(cues);
  $('#stats').textContent = cues.length
    ? a.count + ' cue(s)' + (cues.length > 400 ? ' (first 400 shown in table; export includes all)' : '') +
      ' \u00b7 ' + Core.formatTime(a.firstStart) + ' \u2192 ' + Core.formatTime(a.lastEnd) +
      ' \u00b7 overlaps ' + a.overlaps + ' \u00b7 lines over 42 chars ' + a.longLines +
      ' \u00b7 faster than 21 chars/s ' + a.fastCps + ' \u00b7 empty ' + a.empty
    : 'No cues parsed yet.';
  $('#cueCount').textContent = cues.length ? '(' + cues.length + ')' : '';
}
function render() {
  invalidEdit = false;
  renderStats();
  const shown = cues.slice(0, 400);
  $('#cueBody').innerHTML = shown.map((c, i) =>
    '<tr><td>' + (i + 1) + '</td>' +
    '<td><input class="mono" data-f="start" data-i="' + i + '" value="' + Core.formatTime(c.start) + '" aria-label="Start"></td>' +
    '<td><input class="mono" data-f="end" data-i="' + i + '" value="' + Core.formatTime(c.end) + '" aria-label="End"></td>' +
    '<td><textarea rows="2" data-f="text" data-i="' + i + '" aria-label="Cue text">' + esc(c.text) + '</textarea></td>' +
    '<td><button class="btn btn-ghost" data-del="' + i + '" aria-label="Delete cue">\u2715</button></td></tr>'
  ).join('');
  $$('#cueBody [data-f]').forEach((el) => {
    const i = Number(el.dataset.i), f = el.dataset.f;
    el.addEventListener('focus', () => { el.dataset.original = el.value; });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || el.dataset.original == null) return;
      el.value = el.dataset.original;
      el.removeAttribute('aria-invalid');
      if (f === 'text' && cues[i]) { cues[i].text = el.value; renderStats(); renderPreviewOnly(); }
      invalidEdit = $$('#cueBody [data-f]').some((x) => x.dataset.f !== 'text' &&
        fieldDiffers(x) && Core.parseTime(x.value) == null);
      toast('Edit reverted.');
    });
    // Text commits as it is typed, so no later re-render, export or
    // other action can silently discard it.
    el.addEventListener('input', () => {
      if (!cues[i]) return;
      if (fieldDiffers(el)) { dirty = true; tableEdited = true; }
      if (f === 'text') { cues[i].text = el.value; renderStats(); renderPreviewOnly(); }
    });
    el.addEventListener('change', () => {
      if (!cues[i]) return;
      if (f === 'text') {
        cues[i].text = el.value; dirty = true; tableEdited = true;
        renderStats(); renderPreviewOnly(); return;
      }
      const t = Core.parseTime(el.value);
      if (t == null) {
        // Keep the typed value; never revert it silently.
        invalidEdit = true; dirty = true; tableEdited = true;
        el.setAttribute('aria-invalid', 'true');
        toast('Invalid time \u2014 use HH:MM:SS,mmm. Your typed value is kept; fix it or press Escape to revert.');
        return;
      }
      el.removeAttribute('aria-invalid');
      cues[i][f] = t; dirty = true; tableEdited = true;
      el.value = Core.formatTime(t);
      if (cues[i].end < cues[i].start) {
        cues[i].end = cues[i].start;
        const endEl = $('#cueBody [data-f="end"][data-i="' + i + '"]');
        if (endEl) endEl.value = Core.formatTime(cues[i].end);
        toast('End was before start, so end was moved to the start time.');
      }
      invalidEdit = $$('#cueBody [data-f]').some((x) => x.dataset.f !== 'text' &&
        fieldDiffers(x) && Core.parseTime(x.value) == null);
      renderStats(); renderPreviewOnly();
    });
  });
  $$('#cueBody [data-del]').forEach((b) => b.addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    cues.splice(Number(b.dataset.del), 1); dirty = true; tableEdited = true; render();
  }));
  renderPreviewOnly();
}
function renderPreviewOnly() {
  $('#preview').value = cues.length ? Core.formatSubtitles(cues.slice(0, 60), 'srt') +
    (cues.length > 60 ? '\n… (' + (cues.length - 60) + ' more cues in export)\n' : '') : '';
}
async function guardDirty(action) {
  if (!hasUnsavedWork()) return true;
  return confirmDialog('Discard current subtitles?',
    'You have unsaved changes. ' + action + ' will replace them.', 'Discard');
}
function parseRaw() {
  const r = Core.parseSubtitles($('#rawText').value);
  if (!r.cues.length) {
    // Previous cues and lastParsedRaw stay untouched, so an export still
    // warns that the text on screen was not parsed.
    toast('No valid cues found. Check the timing lines (HH:MM:SS,mmm --> HH:MM:SS,mmm). Previous cues were kept.');
    return false;
  }
  lastParsedRaw = $('#rawText').value;
  setCues(r.cues, 'Parsed ' + r.cues.length + ' cue(s) from ' + r.format.toUpperCase() +
    (r.skipped ? '; skipped ' + r.skipped + ' unrecognized line(s)/block(s)' : '') +
    (r.truncated ? '; WARNING: input had more than ' + Core.MAX_CUES +
      ' cues \u2014 only the first ' + Core.MAX_CUES + ' were kept.' : '.'), true);
  return true;
}
function initApp() {
  $('#parseBtn').addEventListener('click', async () => {
    // Re-parsing replaces the table, so unsaved table edits (including a
    // kept invalid time) ask first even if the raw text was also edited.
    if ((tableEdited || invalidEdit) && cues.length &&
        !await confirmDialog('Discard table edits?',
          'You have unsaved edits in the cue table. Parsing will replace them.', 'Discard')) return;
    parseRaw();
  });
  $('#sampleBtn').addEventListener('click', async () => {
    if (!await guardDirty('Loading the sample')) return;
    $('#rawText').value = SAMPLE; fileName = 'sample';
    if (parseRaw()) dirty = false;
  });
  $('#openBtn').addEventListener('click', async () => {
    if (!await guardDirty('Opening a file')) return;
    let r;
    try {
      r = await window.appApi.openText({ filters: [
        { name: 'Subtitles', extensions: ['srt', 'vtt', 'txt'] }] });
    } catch (err) { toast('Open failed: ' + err.message); return; }
    if (r.canceled) return;
    if (!r.ok) { toast(r.error || 'Open failed.'); return; }
    $('#rawText').value = r.text;
    fileName = r.name.replace(/\.[^.]+$/, '') || 'subtitles';
    if (parseRaw()) { dirty = false; $('#fileInfo').textContent = 'Loaded ' + r.name; }
    else $('#fileInfo').textContent = 'Loaded ' + r.name + ' \u2014 no valid cues found; previous cues kept.';
  });
  const doShift = (sign) => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Parse some subtitles first.'); return; }
    const ms = Math.abs(Number($('#shiftMs').value) || 0) * sign;
    const r = Core.shiftCues(cues, ms);
    setCues(r.cues, 'Shifted by ' + ms + ' ms' +
      (r.clamped ? '; ' + r.clamped + ' cue(s) clamped at 00:00:00.' : '.'));
  };
  $('#shiftBtn').addEventListener('click', () => doShift(1));
  $('#shiftBackBtn').addEventListener('click', () => doShift(-1));
  $('#fpsBtn').addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Parse some subtitles first.'); return; }
    const f = Core.framerateFactor($('#fpsFrom').value, $('#fpsTo').value);
    if (f == null) { toast('Invalid framerate.'); return; }
    setCues(Core.scaleCues(cues, f, 0).cues,
      'Converted ' + $('#fpsFrom').value + ' → ' + $('#fpsTo').value + ' fps (factor ' + f.toFixed(5) + ').');
  });
  $('#fixOverlapBtn').addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Parse some subtitles first.'); return; }
    const r = Core.fixOverlaps(cues, 40);
    setCues(r.cues, r.fixed ? 'Fixed ' + r.fixed + ' overlap(s).' : 'No overlaps found.');
  });
  $('#removeEmptyBtn').addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Parse some subtitles first.'); return; }
    const r = Core.removeEmpty(cues);
    setCues(r.cues, r.removed ? 'Removed ' + r.removed + ' empty cue(s).' : 'No empty cues.');
  });
  $('#stripBtn').addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Parse some subtitles first.'); return; }
    setCues(cues.map((c) => ({ ...c, text: Core.stripTags(c.text) })), 'Formatting tags stripped.');
  });
  $('#syncBtn').addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Parse some subtitles first.'); return; }
    const v = (id) => Math.round((Number($(id).value) || 0) * 1000);
    const r = Core.twoPointSync(cues, v('#srcA'), v('#dstA'), v('#srcB'), v('#dstB'));
    if (r.error) { toast(r.error); return; }
    setCues(r.cues, 'Two-point sync applied (factor ' + r.factor.toFixed(5) + ').');
  });
  $('#replaceBtn').addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    const r = Core.replaceInCues(cues, $('#findText').value, $('#replaceText').value,
      $('#useRegex').checked, $('#ignoreCase').checked);
    if (r.error) { toast(r.error); return; }
    setCues(r.cues, r.count + ' replacement(s) made.');
  });
  $('#addCueBtn').addEventListener('click', () => {
    if (!commitPendingEdits()) return;
    if (cues.length >= Core.MAX_CUES) {
      toast('Cue limit reached (' + Core.MAX_CUES + '); export or remove cues first.'); return;
    }
    const last = cues.length ? cues[cues.length - 1].end : 0;
    cues.push({ start: last + 500, end: last + 2500, text: 'New cue' });
    dirty = true; tableEdited = true; render();
  });
  const blankLineNote = () => cues.some((c) => /\n[ \t]*\n/.test(c.text))
    ? ' Blank lines inside cue text were collapsed to single lines (SRT/WebVTT cannot represent them).' : '';
  const exportAs = async (format) => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Nothing to export yet.'); return; }
    if ($('#rawText').value !== lastParsedRaw &&
        !await confirmDialog('Text not parsed',
          'The subtitle text was edited after the last Parse. Export the parsed cues instead?',
          'Export parsed cues')) return;
    let r;
    try {
      r = await window.appApi.saveText({
        name: fileName + '.' + format, text: Core.formatSubtitles(cues, format) });
    } catch (err) { toast('Export failed: ' + err.message); return; }
    if (r.canceled) { toast('Export canceled.'); return; }
    if (!r.ok) { toast(r.error || 'Export failed.'); return; }
    dirty = $('#rawText').value !== lastParsedRaw;
    if (!dirty) tableEdited = false;
    toast('Saved ' + cues.length + ' cue(s) to ' + r.path + '.' + blankLineNote());
  };
  $('#exportSrt').addEventListener('click', () => exportAs('srt'));
  $('#exportVtt').addEventListener('click', () => exportAs('vtt'));
  $('#copyBtn').addEventListener('click', async () => {
    if (!commitPendingEdits()) return;
    if (!cues.length) { toast('Nothing to copy yet.'); return; }
    try {
      const r = await window.appApi.copy(Core.formatSubtitles(cues, 'srt'));
      toast(r.ok ? 'SRT copied to clipboard.' + blankLineNote() : (r.error || 'Copy failed.'));
    } catch (err) { toast('Copy failed: ' + err.message); }
  });
  $('#rawText').value = SAMPLE;
  parseRaw(); dirty = false;
}
