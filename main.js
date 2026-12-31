'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SMOKE = process.env.ARJO_SUBTITLE_SMOKE === '1';
const ALLOWED_EXTERNAL = new Set([
  'https://github.com/ARJ-CODEX',
  'https://arj-apps.pages.dev', 'https://arj-apps.pages.dev/',
  'https://arj-donate.pages.dev', 'https://arj-donate.pages.dev/',
]);
let win = null;
let closeConfirmed = false;
let closeCheckPending = false;
const INDEX_URL = require('url').pathToFileURL(path.join(__dirname, 'src', 'index.html')).href;
function fromMainWindow(e) { return win && !win.isDestroyed() && e.sender === win.webContents; }
function atomicWrite(file, data, mode) {
  // Follow a symlinked destination (e.g. dotfiles-managed config) instead of
  // replacing the link itself with a regular file.
  try { if (fs.lstatSync(file).isSymbolicLink()) file = fs.realpathSync(file); } catch (_) {}
  const tmp = file + '.tmp-' + crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(tmp, data, mode ? { mode } : undefined);
    fs.renameSync(tmp, file);
  } catch (err) { try { fs.unlinkSync(tmp); } catch (_) {} throw err; }
  if (mode) { try { fs.chmodSync(file, mode); } catch (_) {} }
}
function safeBaseName(name) {
  const base = path.basename(String(name || 'output'));
  return base.replace(/[\\/:*?"<>|\0-\x1f]/g, '_').slice(0, 180) || 'output';
}
function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 460, minHeight: 520,
    title: 'ARJO Subtitle', backgroundColor: '#14100d',
    icon: path.join(__dirname, 'assets', 'icon-256.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (ALLOWED_EXTERNAL.has(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== INDEX_URL) { e.preventDefault(); if (ALLOWED_EXTERNAL.has(url)) shell.openExternal(url); }
  });
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // Never silently discard unsaved subtitle work on window close.
  win.on('close', async (e) => {
    if (closeConfirmed || SMOKE) return;
    e.preventDefault();
    if (closeCheckPending) return;
    closeCheckPending = true;
    let unsaved = false;
    try {
      unsaved = await win.webContents.executeJavaScript(
        'typeof window.__arjoHasUnsaved === "function" && window.__arjoHasUnsaved()');
    } catch (_) { unsaved = false; }
    closeCheckPending = false;
    if (!unsaved) { closeConfirmed = true; win.close(); return; }
    const r = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Cancel', 'Discard and close'],
      defaultId: 0, cancelId: 0, title: 'Unsaved changes',
      message: 'You have unsaved subtitle changes. Close anyway?',
    });
    if (r.response === 1) { closeConfirmed = true; win.close(); }
  });
  win.on('closed', () => { win = null; });
}
function registerIpc() {
  ipcMain.handle('app:open-external', (e, url) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    if (ALLOWED_EXTERNAL.has(url)) { shell.openExternal(url); return { ok: true }; }
    return { ok: false, error: 'Link not allowed.' };
  });
  ipcMain.handle('app:copy', (e, text) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const s = String(text == null ? '' : text);
    if (s.length > 10000000) return { ok: false, error: 'Text is too large to copy.' };
    try { clipboard.writeText(s); }
    catch (err) { return { ok: false, error: 'Copy failed: ' + err.message }; }
    return { ok: true };
  });
  ipcMain.handle('app:save-text', async (e, payload) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const p = payload || {};
    const r = await dialog.showSaveDialog(win, { defaultPath: safeBaseName(p.name || 'output.txt') });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const text = String(p.text == null ? '' : p.text);
    if (text.length > 20 * 1024 * 1024) return { ok: false, error: 'Text is larger than 20 MB.' };
    try { atomicWrite(r.filePath, text); return { ok: true, path: r.filePath }; }
    catch (err) { return { ok: false, error: 'Save failed: ' + err.message }; }
  });
  ipcMain.handle('app:open-text', async (e, payload) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const p = payload || {};
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: Array.isArray(p.filters) ? p.filters : [{ name: 'Text', extensions: ['txt'] }],
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    try {
      const st = fs.statSync(r.filePaths[0]);
      if (st.size > 20 * 1024 * 1024) return { ok: false, error: 'File is larger than 20 MB.' };
      return { ok: true, path: r.filePaths[0], name: path.basename(r.filePaths[0]),
               text: fs.readFileSync(r.filePaths[0], 'utf8') };
    } catch (err) { return { ok: false, error: 'Open failed: ' + err.message }; }
  });

}
async function runSmoke() {
  const out = { ok: false, checks: [] };
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('load timeout')), 20000);
      win.webContents.once('did-finish-load', () => { clearTimeout(t); resolve(); });
    });
    await new Promise((r) => setTimeout(r, 700));
    out.app = await win.webContents.executeJavaScript(`(async () => {
   await new Promise((r) => setTimeout(r, 300));
   const rows = document.querySelectorAll('#cueBody tr').length;
   document.querySelector('#shiftMs').value = '1500';
   document.querySelector('#shiftBtn').click();
   await new Promise((r) => setTimeout(r, 250));
   const first = document.querySelector('#cueBody input[data-f="start"]').value;
   const parsed = window.SubtitleCore.parseSubtitles(
     ['WEBVTT', '', '00:00:01.000 --> 00:00:02.000', 'x'.repeat(200), ''].join(String.fromCharCode(10)));
   // Typed cue text commits on input and survives a re-render (shift).
   const ta = document.querySelector('#cueBody textarea[data-f="text"]');
   ta.focus(); ta.value = 'Costs $$5 and $&';
   ta.dispatchEvent(new Event('input', { bubbles: true }));
   document.querySelector('#shiftBtn').click();
   await new Promise((r) => setTimeout(r, 250));
   const textKept = document.querySelector('#cueBody textarea[data-f="text"]').value === 'Costs $$5 and $&';
   // An invalid typed time is kept, blocks the next action, and Escape reverts it.
   const startEl = document.querySelector('#cueBody input[data-f="start"]');
   const before = startEl.value;
   startEl.focus(); startEl.value = 'not-a-time';
   startEl.dispatchEvent(new Event('change', { bubbles: true }));
   document.querySelector('#shiftBtn').click();
   await new Promise((r) => setTimeout(r, 250));
   const invalidKept = document.querySelector('#cueBody input[data-f="start"]').value === 'not-a-time';
   startEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
   const reverted = startEl.value === before;
   // $-patterns in the replacement are literal, never substitution syntax.
   document.querySelector('#findText').value = 'Costs';
   document.querySelector('#replaceText').value = "$' $$ $1";
   document.querySelector('#useRegex').checked = false;
   document.querySelector('#replaceBtn').click();
   await new Promise((r) => setTimeout(r, 250));
   const dollarLiteral = document.querySelector('#preview').value.includes("$' $$ $1 $$5 and $&");
   const unsaved = window.__arjoHasUnsaved();
   return { ok: rows === 3 && first === '00:00:02,500' && parsed.cues.length === 1 &&
              textKept && invalidKept && reverted && dollarLiteral && unsaved === true,
            rows, first, textKept, invalidKept, reverted, dollarLiteral, unsaved,
            stats: document.querySelector('#stats').textContent };
 })()`);
    const drawer = await win.webContents.executeJavaScript(`(() => {
      document.querySelector('#menuBtn').click();
      const d = document.querySelector('#drawer');
      const r = d.querySelector('.arj-menu-foot').getBoundingClientRect();
      return { open: d.classList.contains('is-open'),
               footInView: r.bottom <= window.innerHeight + 1 && r.top >= 0,
               menuLinks: d.querySelectorAll('.arj-links a').length };
    })()`);
    await new Promise((r) => setTimeout(r, 350));
    out.drawer = drawer;
    await win.webContents.executeJavaScript(`document.querySelector('#drawerClose').click()`);
    if (process.env.ARJO_SUBTITLE_SHOT) {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(process.env.ARJO_SUBTITLE_SHOT, image.toPNG());
    }
    for (const [w, h] of [[1120, 760], [820, 620], [520, 700], [480, 560]]) {
      win.setSize(w, h);
      await new Promise((r) => setTimeout(r, 320));
      const report = await win.webContents.executeJavaScript(`(() => {
        const de = document.documentElement;
        const footer = document.querySelector('.arj-footer');
        const main = document.querySelector('main');
        const fr = footer.getBoundingClientRect(); const mr = main.getBoundingClientRect();
        let worst = 0;
        document.querySelectorAll('.card,.panel,.toolbar,.banner').forEach((el) => {
          worst = Math.max(worst, el.scrollWidth - el.clientWidth);
        });
        return { innerW: window.innerWidth, scrollW: de.scrollWidth, clientW: de.clientWidth,
          hOverflow: de.scrollWidth > de.clientWidth + 1, cardOverflow: worst,
          footerOverlapsMain: fr.top < mr.bottom - 1,
          links: document.querySelectorAll('.arj-links a').length,
          copyText: (document.querySelector('.arj-footer .arj-copy') || {}).textContent || '',
          hasGuide: !!document.querySelector('#view-guide'),
          bridge: typeof window.appApi, core: typeof window.SubtitleCore };
      })()`);
      out.checks.push({ size: w + 'x' + h, ...report });
    }
    out.ok = drawer.open && drawer.footInView && drawer.menuLinks === 3 &&
      (!out.app || out.app.ok !== false) &&
      out.checks.every((c) => !c.hOverflow && c.cardOverflow <= 1 && !c.footerOverlapsMain &&
        c.links === 6 && c.copyText.trim() === '© A.R.J' && c.hasGuide &&
        c.bridge === 'object' && c.core === 'object');
  } catch (err) { out.error = err.message; }
  console.log('ARJO_SUBTITLE_SMOKE ' + JSON.stringify(out));
  app.exit(out.ok ? 0 : 1);
}
const gotLock = app.requestSingleInstanceLock();
if (!gotLock && !SMOKE) { app.quit(); } else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    if (SMOKE) {
      const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'arjo-subtitle-smoke-'));
      app.setPath('userData', dir);
    }
    
    registerIpc();
    createWindow();
    if (SMOKE) runSmoke();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  
}
