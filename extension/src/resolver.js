// Разбор курса Прометея (dot.mpei.ac.ru) в список материалов.
// Работает и в браузере (content script), и в тесте через browser.evaluate.
// ES-модули в content script нельзя, поэтому отдаём всё через globalThis.DOT.
(function (global) {
  'use strict';

  var DEC = new TextDecoder('windows-1251'); // страницы портала в cp1251
  var ASSET = /\.(js|json|css|xml|png|jpe?g|gif|svg|ico|woff2?|ttf|eot|mp3|mp4|webm|ogg|wav|html?)$/i;
  var FILE = /\.(pdf|zip|7z|rar|docx?|xlsx?|pptx?|odt|ods|odp|mp4|mpeg|mpg|avi|mkv|mov|webm|mp3|wav|ogg|html?|txt|csv|djvu)$/i;

  function text(buf) { return DEC.decode(buf); }
  function clean(s) { return (s || '').replace(/\s+/g, ' ').trim(); }
  function parse(html) { return new DOMParser().parseFromString(html, 'text/html'); }
  function ents(s) { return (s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"); }

  function safeName(s, max) {
    max = max || 90;
    var out = String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out.split('.')[0])) out = '_' + out;
    if (out.length > max) {
      // Расширение не должно отваливаться: иначе файл скачивается без типа.
      var ext = (out.match(/\.[A-Za-z0-9]{1,6}$/) || [''])[0];
      out = out.slice(0, max - ext.length).trim() + ext;
    }
    return out || 'без названия';
  }

  // windows: 260 символов на весь путь, из них ~30 уходит на «Загрузки».
  // Поэтому имя режем только если «курс/раздел/имя» перевалит за 225.
  function limitFor(dir) { return Math.max(60, 225 - dir.length); }

  async function get(f, url) {
    // Нормализуем ровно один раз: new URL кодирует кириллицу и {} в пути, но не трогает готовые %XX.
    url = new URL(url, global.location && global.location.href).href;
    var r;
    try { r = await f(url, { credentials: 'include' }); }
    catch (e) { r = await f(url); }
    if (!r.ok) throw new Error(r.status + ' ' + url);
    return { type: r.headers.get('content-type') || '', bytes: new Uint8Array(await r.arrayBuffer()) };
  }
  async function getText(f, url) { return text((await get(f, url)).bytes); }
  async function tryGet(f, url) { try { return await get(f, url); } catch (e) { return null; } }

  function b64(bytes) {
    var s = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    return btoa(s);
  }
  function ub64(s) {
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function dataUrl(mime, bytes) { return 'data:' + mime + ';base64,' + b64(bytes); }
  // Firefox не даёт сохранить .url (ярлык Windows): такой файл уезжает в корень «Загрузок»
  // с именем *.url.download. Поэтому внешняя ссылка — короткая html-страница с переходом.
  function urlFile(target) {
    var a = String(target).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    return textHtml('<!doctype html><meta charset="utf-8"><title>' + a + '</title>' +
      '<meta http-equiv="refresh" content="0; url=' + a + '"><p><a href="' + a + '">' + a + '</a></p>');
  }
  function textHtml(html) { return dataUrl('text/html;charset=utf-8', new TextEncoder().encode(html)); }

  // Элементы курса: .module-name задаёт раздел, .element — материал.
  function readElements(doc) {
    var out = [], module = '';
    Array.prototype.forEach.call(doc.querySelectorAll('#elements .module-name, #elements .element'), function (node) {
      if (node.classList.contains('module-name')) { module = clean(node.textContent); return; }
      var type = node.getAttribute('type'), subtype = node.getAttribute('subtype') || node.getAttribute('subType') || '';
      // Экзамены (subtype="t") и письменные работы не трогаем; самопроверки — subtype="s".
      if (type === 'test' && subtype !== 's') return;
      if (type !== 'book' && type !== 'cmp' && type !== 'test') return;
      var link = node.querySelector('.name a');
      out.push({
        type: type,
        elid: node.getAttribute('elId'),
        subtype: subtype,
        // SCORM-самопроверки портал помечает как книгу с isScorm; экзамены — type="test".
        scorm: node.getAttribute('isScorm') === '1',
        name: clean(link ? link.textContent : ''),
        module: module
      });
    });
    return out;
  }

  // Пути из манифеста/HTML бывают с %20 и «?»: чистим каждую часть, иначе файл не сохранить.
  function relPath(p) {
    p = String(p || '').split(/[?#]/)[0];
    try { p = decodeURIComponent(p); } catch (e) {}
    return p.replace(/\\/g, '/').split('/').filter(Boolean)
      .map(function (s) { return safeName(s, 90); }).join('/');
  }
  function cleanFiles(list) { return list.map(relPath).filter(Boolean).filter(uniq); }

  // iSpring-пакет или SCORM: папка в /close/store/books/<id>/
  async function readPackage(f, folder, stop) {
    var man = await tryGet(f, folder + 'imsmanifest.xml');
    if (man) {
      var xml = parse(text(man.bytes));
      var files = cleanFiles(Array.prototype.map.call(xml.querySelectorAll('file[href]'), function (n) { return n.getAttribute('href'); }));
      if (files.length) return { files: files };
    }
    var idx = await tryGet(f, folder + 'index.html');
    if (!idx) return null;
    var list = await crawl(f, folder, ['index.html'], stop);
    var ispring = /iSpring/i.test(text(idx.bytes));
    // iSpring грузит часть файлов по номерам (data/slideN.js) и по хешам (data/images/img-<hash>):
    // номера перебираем, а что запросил плеер — смотрим в отдельной вкладке (см. background.js).
    if (ispring) list = list.concat(await probe(f, folder, stop));
    return { files: cleanFiles(list), ispring: ispring };
  }
  function uniq(v, i, a) { return a.indexOf(v) === i; }
  async function exists(f, url) {
    try { var r = await f(new URL(url, global.location && global.location.href).href, { credentials: 'include', headers: { Range: 'bytes=0-0' } }); return r.ok; } catch (e) { return false; }
  }
  function probe(f, folder, stop) {
    var groups = [
      ['data/slide', 'css', 300], ['data/slide', 'js', 300],
      ['data/img', 'png', 400], ['data/img', 'jpg', 400],
      ['data/fnt', 'woff', 40], ['data/fnt', 'woff2', 40],
      ['data/audio', 'mp3', 100], ['data/video', 'mp4', 30]
    ];
    return Promise.all(groups.map(async function (g) {
      var out = [], miss = 0;
      for (var i = 0; i < g[2] && miss < 4; i++) {
        if (stop && stop()) break;
        var rel = g[0] + i + '.' + g[1];
        if (await exists(f, folder + rel)) { out.push(rel); miss = 0; } else miss++;
      }
      return out;
    })).then(function (all) { return all.flat(); });
  }

  // SCORM-самопроверка: плеер отдаёт путь к пакету в iframe, а сам тест лежит
  // в res/index.html как base64-JSON вместе с флагами правильных ответов.
  async function scormFolder(f, elid, orderId) {
    var p = await tryGet(f, '/close/modules/scorm/player.asp?id=' + encodeURIComponent(elid) + '&orderId=' + encodeURIComponent(orderId));
    if (!p) return null;
    var m = text(p.bytes).match(/<iframe[^>]+src="([^"]*)\/res\/index\.html"/i);
    return m ? new URL(m[1] + '/', global.location && global.location.href).href : null;
  }

  function quizText(html) {
    return clean(parse('<div>' + String(html || '') + '</div>').body.textContent);
  }

  // Вопросы лежат в JSON пакета. У вариантов ответа флаг c, у «Hotspot» — области
  // с метками A–E (метки нарисованы на картинке, поэтому в docx хватает буквы).
  async function readQuiz(f, folder) {
    var idx = await tryGet(f, folder + 'res/index.html');
    if (!idx) return null;
    var m = text(idx.bytes).match(/var data\s*=\s*"([^"]+)"/);
    if (!m) return null;
    var json;
    try { json = JSON.parse(new TextDecoder('utf-8').decode(ub64(m[1]))); } catch (e) { return null; }

    var groups = (json.d && json.d.sl && json.d.sl.g) || [], questions = [];
    for (var gi = 0; gi < groups.length; gi++) {
      var slides = groups[gi].S || [];
      for (var si = 0; si < slides.length; si++) {
        var s = slides[si], C = s.C || {};
        var zones = C.a || [], choices = C.chs || [];
        if (!zones.length && !choices.length) continue;
        var q = { text: quizText(s.D && s.D.a), options: [], right: [] };
        for (var ci = 0; ci < choices.length; ci++) {
          q.options.push({ text: quizText(choices[ci].t && choices[ci].t.a), right: !!choices[ci].c });
        }
        for (var zi = 0; zi < zones.length; zi++) if (zones[zi].c) q.right.push(zones[zi].l);
        if (zones.length && C.i) q.image = await findImage(f, folder, C.i);
        questions.push(q);
      }
    }
    return questions.length ? { questions: questions } : null;
  }

  // Картинка вопроса объявлена как storage://images/x.png, а в пакете может лежать x.jpg.
  var IMG = {};
  async function findImage(f, folder, storage) {
    var rel = String(storage).replace(/^storage:\/\//, '');
    var key = folder + rel;
    if (key in IMG) return IMG[key];
    var dot = rel.lastIndexOf('.'), stem = dot > 0 ? rel.slice(0, dot) : rel;
    var cands = [rel, stem + '.jpg', stem + '.jpeg', stem + '.png', stem + '.gif'];
    var out = null;
    for (var i = 0; i < cands.length; i++) {
      if (await exists(f, folder + 'res/data/' + cands[i])) { out = folder + 'res/data/' + cands[i]; break; }
    }
    IMG[key] = out;
    return out;
  }

  // Обход пакета: тянем ссылки из HTML/CSS/JS, пока не кончатся (максимум 300 файлов).
  async function crawl(f, folder, entries, stop) {
    var seen = {}, queue = entries.slice(), files = [];
    while (queue.length && files.length < 300) {
      if (stop && stop()) break;
      var rel = queue.shift();
      if (seen[rel]) continue;
      seen[rel] = 1;
      var res = await tryGet(f, folder + rel);
      if (!res) continue;
      files.push(rel);
      if (!/\.(html?|css|js)$/i.test(rel)) continue;
      refs(text(res.bytes), rel).forEach(function (r) { if (!seen[r]) queue.push(r); });
    }
    return files;
  }

  function refs(src, from) {
    var dir = from.replace(/[^/]*$/, ''), out = [];
    function push(raw) {
      if (!raw) return;
      var s = raw.trim();
      if (!s || /^(data:|blob:|https?:|\/\/|#|mailto:|javascript:)/i.test(s)) return;
      if (s.charAt(0) === '/') return; // только файлы внутри пакета
      s = s.split(/[?#]/)[0].replace(/^(\.\/)+/, '');
      if (/\.\.\//.test(s) || !ASSET.test(s)) return;
      out.push(dir + s);
    }
    Array.from(src.matchAll(/(?:src|href|data-src|data-url)\s*=\s*["']([^"']+)/gi)).forEach(function (m) { push(m[1]); });
    Array.from(src.matchAll(/url\(\s*["']?([^"')]+)/gi)).forEach(function (m) { push(m[1]); });
    Array.from(src.matchAll(/["'`]([A-Za-z0-9_\-./\u0400-\u04FF]+\.(?:js|json|css|xml|png|jpe?g|gif|svg|ico|woff2?|ttf|mp3|mp4|webm))["'`]/gi)).forEach(function (m) { push(m[1]); });
    return out;
  }

  // Веб-страница (cmp): берём содержимое и вшиваем картинки, чтобы файл открывался без портала.
  async function readPage(f, elid, orderId, title) {
    var viewer = new URL('/close/modules/cmp/viewer.asp?id=' + elid + '&orderId=' + orderId,
      global.location && global.location.href).href;
    var html = await getText(f, viewer);
    var doc = parse(html);
    var content = doc.querySelector('table.texttable') || doc.body;
    var images = content.querySelectorAll('img[src]');
    for (var i = 0; i < images.length; i++) {
      var img = images[i];
      var abs = new URL(img.getAttribute('src'), viewer).href;
      try {
        var res = await tryGet(f, abs);
        if (res && res.bytes.length < 4e6) img.setAttribute('src', dataUrl(res.type || 'image/png', res.bytes));
        else img.setAttribute('src', abs);
      } catch (e) {
        img.setAttribute('src', abs); // не вшилось — пусть останется ссылка
      }
    }
    var links = content.querySelectorAll('a[href]');
    for (var j = 0; j < links.length; j++) {
      var a = links[j];
      var href = a.getAttribute('href');
      if (href && !/^(#|javascript:|mailto:)/i.test(href)) a.setAttribute('href', new URL(href, viewer).href);
    }
    return '<!doctype html><meta charset="utf-8"><title>' + esc(title) + '</title>' +
      '<style>body{font:16px/1.5 Georgia,serif;max-width:52em;margin:2em auto;padding:0 1em}' +
      'img{max-width:100%;height:auto}table{width:100%}td{vertical-align:top}</style>' + content.innerHTML;
  }

  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // --- Самопроверка обычного теста (type=test, subtype=s) ---
  // Ответы сервер клиенту не отдаёт: они появляются только на итоговой странице после
  // прохождения. Поэтому расширение проходит тест нажатием «Пропустить» (на оценку
  // самопроверка не влияет) и разбирает его результат.
  async function postForm(f, url, params) {
    url = new URL(url, global.location && global.location.href).href;
    var body = Object.keys(params).map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    }).join('&');
    var opts = { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body };
    var r;
    try { r = await f(url, Object.assign({ credentials: 'include' }, opts)); }
    catch (e) { r = await f(url, opts); }
    if (!r.ok) throw new Error(r.status + ' ' + url);
    return text(new Uint8Array(await r.arrayBuffer()));
  }

  function formFields(html) {
    var form = parse(html).querySelector('[name="t-form"]'), out = {};
    if (!form) return out;
    Array.prototype.forEach.call(form.querySelectorAll('input[name]'), function (n) {
      out[n.getAttribute('name')] = n.getAttribute('value') || '';
    });
    return out;
  }

  async function readTest(f, elid, orderId, stop) {
    if (stop && stop()) return null;
    var id = encodeURIComponent(elid), order = encodeURIComponent(orderId);
    var entry = await tryGet(f, '/close/students/exam/default.asp?testId=' + id + '&orderId=' + order);
    // У экзамена вход ведёт на внешнюю систему (examus), у самопроверки — на selfAccess.
    if (!entry || !/selfAccess\.asp/i.test(text(entry.bytes))) return null;

    var page = await getText(f, '/close/students/exam/selfAccess.asp?testId=' + id + '&orderId=' + order);
    var access = '';
    for (var i = 0; i < 200; i++) {
      if (stop && stop()) return null;
      var fields = formFields(page);
      if (!fields.idQuestion) break;
      access = fields.idAccess;
      page = await postForm(f, '/close/students/exam/answer.asp', {
        idQuestion: fields.idQuestion, idType: fields.idType, idAccess: fields.idAccess,
        qnumber: fields.qnumber, QCount: fields.QCount, returl: fields.returl,
        answ: fields.answ, var: '', skip: 'Пропустить'
      });
    }
    if (!access) return null;
    var result = await postForm(f, '/close/students/exam/viewLast.asp',
      { action: 'frm', idAccess: access, finish: 'Закончить тест' });
    return readTestAnswers(result);
  }

  // Итоговая страница: в каждой строке верная часть стоит до значка-иконки,
  // а у вопросов с вариантами значок «ok» отмечает правильный вариант.
  function readTestAnswers(html) {
    var doc = parse(html), out = [];
    Array.prototype.forEach.call(doc.querySelectorAll('.question'), function (block) {
      var q = block.querySelector('.q-text');
      var item = { text: clean(q ? q.textContent : ''), options: [], right: [] };
      Array.prototype.forEach.call(block.querySelectorAll('tbody tr'), function (row) {
        var cells = Array.prototype.slice.call(row.querySelectorAll('td'));
        var icon = -1;
        for (var i = 0; i < cells.length; i++) if (/(^|\s)icon(\s|$)/.test(cells[i].className)) { icon = i; break; }
        if (icon === 0) {
          if (/(^|\s)ok(\s|$)/.test(cells[0].className)) {
            item.right.push(clean(cells.slice(1).filter(function (c) {
              return !/(^|\s)icon(\s|$)/.test(c.className);
            }).map(function (c) { return c.textContent; }).join(' ')));
          }
          return;
        }
        var parts = (icon < 0 ? cells : cells.slice(0, icon)).map(function (c) { return clean(c.textContent); })
          .filter(Boolean);
        if (parts.length) {
          // «1. — d» читается хуже, чем «1. d».
          item.right.push(/^\d+[.)]?$/.test(parts[0]) ? parts.join(' ') : parts.join(' — '));
        }
      });
      if (item.text) out.push(item);
    });
    return out.length ? { questions: out } : null;
  }

  // Быстрый список элементов курса — для окна выбора (без загрузки пакетов и тестов).
  async function listCourse(f, courseUrl) {
    var url = new URL(courseUrl, global.location && global.location.href).href;
    var html = await getText(f, url);
    var doc = parse(html);
    var h1 = doc.querySelector('h1');
    return {
      name: clean(h1 ? h1.textContent : '').replace(/^Курс\s+/, '') || 'Курс',
      elements: readElements(doc)
    };
  }

  async function resolveCourse(f, courseUrl, only, cache, opts) {
    opts = opts || {};
    var stop = opts.stop, allowTests = !!opts.selfTests, saveQuiz = opts.saveQuiz, findDone = opts.findDone;
    function stopped() { return !!(stop && stop()); }
    var url = new URL(courseUrl, global.location && global.location.href).href;
    var html = await getText(f, url);
    var doc = parse(html);
    var orderId = (html.match(/orderId=(\{[A-F0-9-]{36}\})/i) || [])[1] || '';
    var h1 = doc.querySelector('h1');
    var course = clean(h1 ? h1.textContent : '').replace(/^Курс\s+/, '') || 'Курс';
    var items = [];

    var els = readElements(doc);
    // Кнопка живёт во всех фреймах портала; на рамке-обёртке списка материалов нет.
    if (!els.length) throw new Error('на странице нет списка материалов — нажмите на самой странице курса');
    for (var i = 0; i < els.length; i++) {
      if (stopped()) break;
      var el = els[i];
      if (only && !only[el.elid]) continue; // в окне выбора галочку сняли — не трогаем вовсе
      var base = { elid: el.elid, num: i + 1, name: el.name, module: el.module, fname: '' };
      var done;

      if (el.type === 'cmp') {
        base.kind = 'page';
        try { base.html = await readPage(f, el.elid, orderId, el.name); }
        catch (e) { base.kind = 'broken'; base.note = 'страница: ' + e.message; }
        items.push(base);
        continue;
      }

      // Обычная самопроверка (не SCORM): проходим её и берём ответы с итоговой страницы.
      // Существующий docx и кэш ответов проверяем до прохождения, чтобы не создавать попытку.
      if (el.type === 'test') {
        done = findDone ? await findDone(base, course, true) : '';
        if (stopped()) break;
        if (done) { items.push(Object.assign(base, { kind: 'quiz', donePath: done })); continue; }
        if (cache && cache[el.elid]) {
          items.push(Object.assign(base, { kind: 'quiz', cached: cache[el.elid] }));
          continue;
        }
        if (!allowTests) {
          items.push(Object.assign(base, { kind: 'broken', note: 'самопроверка-тест выключена в настройках' }));
          continue;
        }
        var test;
        try { test = await readTest(f, el.elid, orderId, stop); }
        catch (e) {
          if (stopped()) break;
          items.push(Object.assign(base, { kind: 'broken', note: 'самопроверка: ' + e.message }));
          continue;
        }
        if (test) {
          // Ответы сохраняем сразу: даже если пользователь нажал «Стоп» или закрыл вкладку,
          // попытка не пропадёт и тест не придётся проходить заново.
          if (saveQuiz) { try { await saveQuiz(el.elid, test); } catch (e) {} }
          items.push(Object.assign(base, { kind: 'quiz', quiz: test }));
          if (stopped()) break;
          continue;
        }
        if (stopped()) break;
        items.push(Object.assign(base, { kind: 'broken', note: 'самопроверка не распознана' }));
        continue;
      }

      // Самопроверка SCORM: один docx с вопросами и отмеченными ответами.
      if (el.scorm) {
        done = findDone ? await findDone(base, course, true) : '';
        if (stopped()) break;
        if (done) { items.push(Object.assign(base, { kind: 'quiz', donePath: done })); continue; }
        try {
          var folder = await scormFolder(f, el.elid, orderId);
          var quiz = folder && await readQuiz(f, folder);
          if (stopped()) break;
          if (quiz) { items.push(Object.assign(base, { kind: 'quiz', quiz: quiz })); continue; }
        } catch (e) { /* не тест — пойдёт обычным путём */ }
      }

      var viewer;
      try { viewer = await getText(f, '/close/modules/PDFViewer/indexnp.asp?id=' + el.elid); }
      catch (e) { items.push(Object.assign(base, { kind: 'broken', note: 'не открывается' })); continue; }
      if (stopped()) break;

      var m = viewer.match(/DEFAULT_URL="([^"]*)"/);
      var fname = ents((viewer.match(/DEFAULT_FNAME="([^"]*)"/) || [])[1] || '');
      var target = m ? ents(m[1]) : '';

      if (!target) { items.push(Object.assign(base, { kind: 'broken', note: 'нет файла' })); continue; }

      // Ссылка на внешний сайт: в URL она записана после пути к хранилищу.
      var ext = target.match(/https?:\/\/.+$/);
      if (ext) { items.push(Object.assign(base, { kind: 'link', url: ext[0] })); continue; }

      base.fname = fname || target.split('/').pop();
      var folder = target.replace(/[^/]*$/, '');
      var isFile = FILE.test(base.fname);

      if (!isFile) {
        done = findDone ? await findDone(base, course, false) : '';
        if (stopped()) break;
        if (done) { items.push(Object.assign(base, { kind: 'package', donePath: done })); continue; }
        // .zip в базе Прометея — это опубликованный iSpring-пакет: zip на сервере нет, есть папка.
        try {
          var pkg = await readPackage(f, new URL(folder, url).href, stop);
          if (stopped()) break;
          if (pkg) items.push(Object.assign(base, { kind: 'package', folder: new URL(folder, url).href, files: pkg.files, ispring: pkg.ispring }));
          else items.push(Object.assign(base, { kind: 'broken', note: 'файл отсутствует на сервере' }));
        } catch (e) { items.push(Object.assign(base, { kind: 'broken', note: 'пакет: ' + e.message })); }
        continue;
      }

      if (/\.zip$/i.test(base.fname)) {
        var full = new URL(target, url).href;
        var check = await tryGet(f, full);
        if (stopped()) break;
        if (check) { base.kind = 'file'; base.url = full; }
        else {
          done = findDone ? await findDone(base, course, false) : '';
          if (stopped()) break;
          if (done) { items.push(Object.assign(base, { kind: 'package', donePath: done })); continue; }
          try {
            var pack = await readPackage(f, new URL(folder, url).href, stop);
            if (stopped()) break;
            if (pack) items.push(Object.assign(base, { kind: 'package', folder: new URL(folder, url).href, files: pack.files, ispring: pack.ispring }));
            else items.push(Object.assign(base, { kind: 'broken', note: 'файл отсутствует на сервере' }));
          } catch (e) { items.push(Object.assign(base, { kind: 'broken', note: 'пакет: ' + e.message })); }
          continue;
        }
        items.push(base);
        continue;
      }

      base.kind = 'file';
      base.url = new URL(target, url).href;
      items.push(base);
    }
    return { course: course, orderId: orderId, items: items };
  }

  // На странице курса — один курс, на "Моих курсах" — все.
  function findCourses(doc, href) {
    var here = new URL(href);
    if (/\/courses\.asp/i.test(here.pathname)) {
      var seen = {};
      return Array.prototype.map.call(doc.querySelectorAll('a[href*="course.asp?id="]'), function (a) {
        var u = new URL(a.getAttribute('href'), here).href;
        if (seen[u]) return null;
        seen[u] = 1;
        return { name: clean(a.textContent) || 'Курс', url: u };
      }).filter(Boolean);
    }
    var h1 = doc.querySelector('h1');
    return [{ name: clean(h1 ? h1.textContent : '').replace(/^Курс\s+/, '') || 'Курс', url: here.href }];
  }

  global.DOT = {
    resolveCourse: resolveCourse,
    listCourse: listCourse,
    findCourses: findCourses,
    safeName: safeName,
    limitFor: limitFor,
    urlFile: urlFile,
    dataUrl: dataUrl,
    textHtml: textHtml
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
