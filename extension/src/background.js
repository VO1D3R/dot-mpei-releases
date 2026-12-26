// Загрузки, подсмотр за iSpring-пакетом и docx из публикаций iSpring Space.
var api = globalThis.browser || globalThis.chrome;
var DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function b64(bytes) {
  var s = '', step = 0x8000;
  for (var i = 0; i < bytes.length; i += step) s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  return btoa(s);
}

function unb64(s) {
  var raw = atob(s), out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function capture(folder) {
  var tab = await api.tabs.create({ url: folder + 'index.html', active: false });
  try {
    for (var i = 0; i < 40; i++) {
      var t = await api.tabs.get(tab.id);
      if (t.status === 'complete') break;
      await sleep(250);
    }
    await sleep(3000);
    var out = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: function () { return performance.getEntriesByType('resource').map(function (e) { return e.name; }); }
    });
    var urls = (out && out[0] && out[0].result) || [];
    var key = decodeURI(folder);
    return urls.map(decodeURI)
      .filter(function (u) { return u.indexOf(key) === 0; })
      .map(function (u) { return u.slice(key.length).split(/[?#]/)[0]; });
  } catch (e) {
    console.warn('[DOT] подсмотр не удался:', folder, e);
    return [];
  } finally {
    try { await api.tabs.remove(tab.id); } catch (e) {}
  }
}

async function downloadUrl(url, filename, overwrite) {
  var conflict = overwrite ? 'overwrite' : 'uniquify';
  // Firefox сохраняет data:-файлы в корень «Загрузок» и теряет папку курса,
  // поэтому в фоновой странице (там есть DOM) отдаём blob:-URL.
  if (/^data:/i.test(url) && typeof document !== 'undefined') {
    try {
      var cut = url.indexOf(','), head = url.slice(5, cut), body = url.slice(cut + 1);
      var raw = /;base64$/i.test(head) ? atob(body) : decodeURIComponent(body);
      var bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      var obj = URL.createObjectURL(new Blob([bytes], { type: head.split(';')[0] || 'application/octet-stream' }));
      setTimeout(function () { URL.revokeObjectURL(obj); }, 15000);
      return await api.downloads.download({ url: obj, filename: filename, conflictAction: conflict, saveAs: false });
    } catch (e) { console.warn('[DOT] blob не удался, качаю data: напрямую', e); }
  }
  return await api.downloads.download({ url: url, filename: filename, conflictAction: conflict, saveAs: false });
}

async function waitDownload(id) {
  return new Promise(function (resolve) {
    var done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      try { api.downloads.onChanged.removeListener(onChanged); } catch (e) {}
      resolve(ok);
    }
    function onChanged(delta) {
      if (!delta || delta.id !== id || !delta.state) return;
      if (delta.state.current === 'complete') finish(true);
      else if (delta.state.current === 'interrupted') finish(false);
    }
    api.downloads.onChanged.addListener(onChanged);
    // Маленький файл мог завершиться до подписки на onChanged.
    var tries = 0;
    (function check() {
      try {
        Promise.resolve(api.downloads.search({ id: id })).then(function (items) {
          if (done) return;
          var it = items && items[0];
          var state = it && it.state;
          if (state === 'complete') return finish(true);
          if (state === 'interrupted') return finish(false);
          if (!state && ++tries < 4) setTimeout(check, 250);
        }, function () {});
      } catch (e) {}
    })();
  });
}

async function saveBytes(mime, bytes, filename) {
  var id;
  if (typeof document !== 'undefined') {
    var obj = URL.createObjectURL(new Blob([bytes], { type: mime }));
    setTimeout(function () { URL.revokeObjectURL(obj); }, 15000);
    id = await api.downloads.download({ url: obj, filename: filename, conflictAction: 'uniquify', saveAs: false });
  } else {
    id = await api.downloads.download({ url: 'data:' + mime + ';base64,' + b64(bytes), filename: filename, conflictAction: 'uniquify', saveAs: false });
  }
  if (!await waitDownload(id)) throw new Error('загрузка прервана');
  return id;
}

// Уже лежит в «Загрузках»? Путь в downloads API абсолютный, поэтому сравниваем хвост.
async function already(filename) {
  var tail = filename.replace(/\\/g, '/').replace(/^\/+/, '');
  try {
    var hits = await api.downloads.search({ query: [tail.split('/').pop()], limit: 50 });
    return hits.some(function (h) {
      return h.state === 'complete' && h.exists !== false && String(h.filename || '').replace(/\\/g, '/').endsWith('/' + tail);
    });
  } catch (e) { return false; }
}

// iSpring Space: публикацию разбирает сама её страница (space.js) — там есть cookies
// и все картинки того же происхождения. Здесь только открыть вкладку, внедрить сборщик
// и сохранить docx.
async function longread(url, filename, skip) {
  if (skip && await already(filename + '.docx')) return { skipped: true };
  var u = new URL(url);
  var id = (u.pathname.match(/\/app\/preview\/([0-9a-f-]{36})/i) || [])[1];
  if (!id) throw new Error('не ссылка предпросмотра');
  var tab = await api.tabs.create({ url: u.origin + '/app/preview/' + id, active: false });
  try {
    if (!await onPreview(tab.id)) throw new Error('вкладка публикации не открылась');
    // Внедряем руками, а не через manifest.content_scripts: Firefox кэширует манифест
    // и после «Перезагрузить» старый список скриптов может остаться.
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/docx.js', 'src/space.js'] });
    var res = await ask(tab.id, { type: 'longread-build' });
    if (!res || !res.ok) throw new Error((res && res.error) || 'страница публикации не ответила');
    await saveBytes(DOCX_MIME, unb64(res.data), filename + '.docx');
    return { lost: res.lost || 0 };
  } finally {
    try { await api.tabs.remove(tab.id); } catch (e) {}
  }
}

// Пока вкладка на about:blank, scripting отвечает «нет доступа», а URL вкладки без
// разрешения tabs не виден. Поэтому просто пробуем спросить путь у самого документа.
async function onPreview(tabId) {
  for (var i = 0; i < 60; i++) {
    try {
      var out = await api.scripting.executeScript({
        target: { tabId: tabId },
        func: function () { return location.pathname + ' ' + document.readyState; }
      });
      if (/^\/app\/preview\//.test(out[0].result || '')) return true;
    } catch (e) {}
    await sleep(250);
  }
  return false;
}

// Content script появляется не сразу после tabs.create — стучимся, пока не ответит.
async function ask(tabId, msg) {
  for (var i = 0; i < 60; i++) {
    try { return await api.tabs.sendMessage(tabId, msg); } catch (e) {}
    await sleep(250);
  }
  return null;
}

async function dl(msg) {
  if (!msg.overwrite && msg.skip && await already(msg.filename)) return { ok: true, skipped: true };
  var id = await downloadUrl(msg.url, msg.filename, msg.overwrite);
  if (!id) return { ok: false, error: 'загрузка не началась' };
  if (!await waitDownload(id)) return { ok: false, interrupted: true, error: 'загрузка прервана' };
  return { ok: true, id: id };
}

api.runtime.onMessage.addListener(function (msg, sender, respond) {
  if (!msg) return;
  if (msg.type === 'capture') {
    capture(msg.folder).then(function (files) { respond({ ok: true, files: files }); });
    return true;
  }
  if (msg.type === 'longread') {
    longread(msg.url, msg.filename, msg.skip).then(
      function (r) { respond({ ok: true, skipped: !!(r && r.skipped), lost: (r && r.lost) || 0 }); },
      function (e) { respond({ ok: false, error: String(e && e.message || e) }); }
    );
    return true;
  }
  if (msg.type === 'have') {
    already(msg.filename).then(
      function (yes) { respond({ ok: true, exists: yes }); },
      function () { respond({ ok: false, exists: false }); }
    );
    return true;
  }
  if (msg.type !== 'dl') return;
  dl(msg).then(
    function (r) { respond(r); },
    function (e) { respond({ ok: false, error: String(e && e.message || e) }); }
  );
  return true;
});
