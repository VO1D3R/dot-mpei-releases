// Кнопка «Скачать материалы». Вся работа с порталом — здесь, в контексте страницы:
// fetch идёт с cookies пользователя, а background только ставит файлы в загрузки.
(function () {
  'use strict';
  var DOT = globalThis.DOT, api = globalThis.browser || globalThis.chrome;
  var DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  var DEFAULT = {
    selfTests: false,   // проходить самопроверки-тесты (создаёт попытку в журнале)
    answerCache: true,  // запоминать ответы, чтобы не проходить тест заново
    skipDone: true,     // не скачивать файл, который уже лежит в «Загрузках»
    docxOnly: true,     // не сохранять файлы iSpring-пакета рядом с docx
    mediaLimit: false,  // пропускать тяжёлые видео и аудио
    mediaMB: 25,
    csv: false,         // индекс материалов курса
    remember: true,     // помнить прошлый выбор в окне «Что скачать»
    bySection: true,    // раскладывать файлы по папкам разделов
    folder: ''          // необязательная папка внутри «Загрузок»
  };
  var SET = 'dot-settings', SEL = 'dot-selection', OLD = 'dot-self-tests';
  if (!DOT || !api || document.getElementById('dot-dl')) return;

  var esc = DOCX.esc;
  function read(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || 'null');
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }

  var cfg = (function () {
    var raw = read(SET), out = {};
    for (var k in DEFAULT) {
      var v = k in raw ? raw[k] : DEFAULT[k];
      out[k] = typeof DEFAULT[k] === 'boolean' ? !!v : v;
    }
    // 0.9.0 хранила только один флаг; переносим его при первом запуске новой версии.
    if (!('selfTests' in raw)) out.selfTests = localStorage.getItem(OLD) === '1';
    else localStorage.removeItem(OLD);
    out.mediaMB = Math.min(500, Math.max(1, parseInt(out.mediaMB, 10) || DEFAULT.mediaMB));
    out.folder = String(out.folder || '');
    return out;
  })();
  function saveCfg() {
    try { localStorage.setItem(SET, JSON.stringify(cfg)); } catch (e) {}
  }

  var style = document.createElement('style');
  style.textContent =
    '.dot-ui{--ground:#14171c;--surface:#1c2027;--surface2:#252b34;--ink:#f2f4f6;--soft:#d6dbe2;' +
    '--muted:#98a2b0;--accent:#5eead4;--accent-ink:#04231d;--warn:#f3c969;--warn-bg:#382c10;' +
    'font:13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);text-align:left;' +
    'letter-spacing:normal;word-spacing:normal;color-scheme:dark}' +
    '.dot-ui *{box-sizing:border-box}' +
    '.dot-ui svg{display:block;flex:none}' +
    '#dot-dl{position:fixed;right:20px;bottom:20px;z-index:2147483000;width:326px;padding:12px;' +
    'background:var(--ground);border-radius:3px;box-shadow:0 16px 40px rgba(3,7,14,.5),0 2px 8px rgba(3,7,14,.4)}' +
    '#dot-dl .dot-bar{display:flex;gap:8px}' +
    '#dot-dl .dot-go{flex:1;display:flex;align-items:center;justify-content:center;gap:9px;' +
    'background:var(--accent);color:var(--accent-ink);border:0;border-radius:3px;padding:11px 12px;' +
    'font:inherit;font-weight:650;cursor:pointer}' +
    '#dot-dl .dot-go:hover{background:#7ff0dd}' +
    '#dot-dl .dot-go:disabled{background:#3a424e;color:#9aa3b0;cursor:default}' +
    '#dot-dl .dot-icon{width:40px;padding:0;background:var(--surface);border:0;border-radius:3px;' +
    'display:flex;align-items:center;justify-content:center;color:var(--soft);cursor:pointer}' +
    '#dot-dl .dot-icon:hover{background:var(--surface2);color:var(--ink)}' +
    '#dot-dl .dot-stop{display:none;color:var(--warn)}' +
    '#dot-dl.running .dot-stop{display:flex}' +
    '#dot-dl.running .dot-cfg{display:none}' +
    '#dot-dl .dot-status{margin-top:9px;font-size:12px;color:var(--muted);word-break:break-word}' +
    '#dot-dl .dot-status:empty{display:none}' +
    '.dot-modal{position:fixed;inset:0;z-index:2147483001;background:rgba(6,9,14,.62);display:flex;' +
    'align-items:center;justify-content:center;padding:20px}' +
    '.dot-card{width:min(640px,100%);max-height:min(88vh,820px);display:flex;flex-direction:column;' +
    'background:var(--ground);border-radius:3px;box-shadow:0 24px 64px rgba(2,5,10,.6)}' +
    '.dot-head{display:flex;align-items:flex-start;gap:12px;padding:18px 18px 10px}' +
    '.dot-head h2{margin:0;font-size:17px;line-height:1.3;font-weight:650;letter-spacing:-.01em}' +
    '.dot-sub{margin:3px 0 0;font-size:12px;color:var(--muted)}' +
    '.dot-x{margin:-4px -6px 0 auto;background:none;border:0;padding:4px 6px;color:var(--muted);' +
    'font-size:20px;line-height:1;cursor:pointer}' +
    '.dot-x:hover{color:var(--ink)}' +
    '.dot-body{padding:0 18px;overflow:auto}' +
    '.dot-foot{display:flex;align-items:center;gap:12px;padding:14px 18px 18px}' +
    '.dot-note{flex:1;font-size:12px;color:var(--muted)}' +
    '.dot-note.warn{color:var(--warn)}' +
    '.dot-btns{display:flex;gap:8px;margin-left:auto}' +
    '.dot-btn{border:0;border-radius:3px;padding:9px 15px;background:var(--accent);color:var(--accent-ink);' +
    'font:inherit;font-weight:650;cursor:pointer}' +
    '.dot-btn:hover{background:#7ff0dd}' +
    '.dot-btn.ghost{background:var(--surface2);color:var(--ink)}' +
    '.dot-btn.ghost:hover{background:#303845}' +
    '.dot-btn:disabled{opacity:.45;cursor:default}' +
    '.dot-link{background:none;border:0;padding:0;color:var(--accent);font:inherit;cursor:pointer;' +
    'text-decoration:underline;text-underline-offset:3px}' +
    '.dot-tools{display:flex;align-items:center;gap:14px;padding:0 0 10px;font-size:12px;color:var(--muted)}' +
    '.dot-tools .dot-bulk{margin-left:auto;display:flex;gap:14px}' +
    '.dot-list{padding-bottom:6px}' +
    '.dot-course{background:var(--surface);border-radius:3px;padding:12px;margin-bottom:8px}' +
    '.dot-course:last-child{margin-bottom:0}' +
    '.dot-course-name{font-size:14px;font-weight:650;margin-bottom:6px}' +
    '.dot-sec{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;padding:7px 0 3px}' +
    '.dot-sec .dot-n{margin-left:auto;color:var(--muted);font-weight:400;' +
    'font-variant-numeric:tabular-nums;font-size:12px}' +
    '.dot-items{display:flex;flex-direction:column;padding-left:22px}' +
    '.dot-item{display:flex;align-items:flex-start;gap:8px;padding:4px 6px;border-radius:2px;' +
    'font-size:12.5px;color:var(--soft);cursor:pointer}' +
    '.dot-item:hover{background:var(--surface2)}' +
    '.dot-problem{margin:0;padding:2px 0;font-size:12.5px;color:var(--warn)}' +
    '.dot-item input,.dot-sec input,.dot-check input{accent-color:var(--accent);margin:2px 0 0}' +
    '.dot-hint{color:var(--warn)}' +
    '.dot-check{display:flex;align-items:flex-start;gap:9px;padding:6px 0;font-size:13px;cursor:pointer}' +
    '.dot-check span{flex:1}' +
    '.dot-check em{display:block;margin-top:2px;font-style:normal;font-size:11.5px;color:var(--muted)}' +
    '.dot-warn{background:var(--warn-bg);color:var(--warn);border-radius:3px;padding:10px 12px;' +
    'margin:6px 0 2px;font-size:12px}' +
    '.dot-group{margin:16px 0 2px;font-size:12px;font-weight:600;color:var(--muted)}' +
    '.dot-group:first-child{margin-top:2px}' +
    '.dot-row{display:flex;align-items:center;gap:10px}' +
    '.dot-row .dot-check{flex:1}' +
    '.dot-num{width:62px;background:var(--surface);border:0;border-radius:3px;padding:7px 8px;' +
    'color:var(--ink);font:inherit;text-align:right;font-variant-numeric:tabular-nums}' +
    '.dot-num:disabled{opacity:.4}' +
    '.dot-unit{font-size:12px;color:var(--muted)}' +
    '.dot-field{display:flex;flex-direction:column;gap:5px;padding:8px 0 4px;font-size:13px}' +
    '.dot-field input{background:var(--surface);border:0;border-radius:3px;padding:9px 10px;' +
    'color:var(--ink);font:inherit}' +
    '.dot-field input::placeholder{color:#6c7583}' +
    '.dot-ui :focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
    '@media (max-width:460px){#dot-dl{right:12px;left:12px;bottom:12px;width:auto}' +
    '.dot-modal{padding:10px}.dot-card{max-height:92vh}.dot-head,.dot-body,.dot-foot{padding-left:14px;padding-right:14px}}';
  document.documentElement.appendChild(style);

  var ICON_DL = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
    '<path d="M8 2v7m0 0 3-3m-3 3L5 6M3 12.5h10" stroke="currentColor" stroke-width="1.6" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_CFG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
    '<path d="M2 5h3.2M8.8 5H14M2 11h5.2M10.8 11H14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
    '<circle cx="7" cy="5" r="1.7" fill="currentColor"/><circle cx="9" cy="11" r="1.7" fill="currentColor"/></svg>';
  var ICON_STOP = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">' +
    '<rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor"/></svg>';

  var box = document.createElement('div');
  box.id = 'dot-dl';
  box.className = 'dot-ui';
  box.innerHTML = '<div class="dot-bar">' +
    '<button type="button" class="dot-go">' + ICON_DL + '<span>Скачать материалы</span></button>' +
    '<button type="button" class="dot-icon dot-cfg" aria-label="Настройки" title="Настройки">' + ICON_CFG + '</button>' +
    '<button type="button" class="dot-icon dot-stop" aria-label="Остановить скачивание" title="Остановить">' +
    ICON_STOP + '</button></div><div class="dot-status" role="status"></div>';
  document.body.appendChild(box);
  var btn = box.querySelector('.dot-go'), goLabel = btn.querySelector('span');
  var cfgBtn = box.querySelector('.dot-cfg'), stopBtn = box.querySelector('.dot-stop');
  var st = box.querySelector('.dot-status');

  function status(s) { st.textContent = s || ''; }

  // Окно: затемнение, Esc и клик мимо закрывают. onClose вызывается один раз.
  function dialog(title, sub, body, foot, onClose) {
    var m = document.createElement('div');
    m.className = 'dot-ui dot-modal';
    m.innerHTML = '<div class="dot-card" role="dialog" aria-modal="true" aria-labelledby="dot-dlg-title">' +
      '<div class="dot-head"><div><h2 id="dot-dlg-title">' + esc(title) + '</h2>' +
      (sub ? '<p class="dot-sub">' + esc(sub) + '</p>' : '') + '</div>' +
      '<button type="button" class="dot-x" aria-label="Закрыть">×</button></div>' +
      '<div class="dot-body">' + body + '</div><div class="dot-foot">' + foot + '</div></div>';
    document.body.appendChild(m);

    // Фокус в окно, чтобы Esc и Tab работали сразу, а не с панели под ним.
    var card = m.querySelector('.dot-card');
    card.tabIndex = -1;
    card.style.outline = 'none';
    card.focus({ preventScroll: true });

    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      m.remove();
      if (onClose) onClose();
    }
    function onKey(ev) { if (ev.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    m.addEventListener('mousedown', function (ev) { if (ev.target === m) close(); });
    m.querySelector('.dot-x').addEventListener('click', close);
    m.close = close;
    return m;
  }

  // --- Настройки ---
  var clearCache = async function () {
    var all = await sget(null);
    var keys = Object.keys(all).filter(function (k) { return k.indexOf('ans:') === 0; });
    if (keys.length) await sremove(keys);
    return keys.length;
  };

  cfgBtn.addEventListener('click', function () {
    var m = dialog('Настройки', 'Применяются сразу и запоминаются для этого сайта.', '<div class="dot-set">' +
      '<div class="dot-group">Самопроверки</div>' +
      '<label class="dot-check"><input type="checkbox" class="f-tests"><span>Проходить самопроверки-тесты' +
      '<em>Нужно, чтобы получить ответы: тест проходится кнопкой «Пропустить».</em></span></label>' +
      '<p class="dot-warn" hidden>Правильные ответы сервер отдаёт только после прохождения. Расширение проходит ' +
      'тест кнопкой «Пропустить», и в журнале появляется попытка с низким результатом. На оценку самопроверка ' +
      'не влияет; экзамены, КМ и аттестация не затрагиваются никогда.</p>' +
      '<label class="dot-check"><input type="checkbox" class="f-cache"><span>Кэшировать ответы самопроверок' +
      '<em>Повторное скачивание берёт ответы из кэша и не создаёт новую попытку.</em></span></label>' +
      '<div class="dot-group">Скачивание</div>' +
      '<label class="dot-check"><input type="checkbox" class="f-skip"><span>Не скачивать уже скачанное' +
      '<em>Проверяет «Загрузки» перед каждым файлом.</em></span></label>' +
      '<label class="dot-check"><input type="checkbox" class="f-docx"><span>Только .docx вместо файлов пакета' +
      '<em>Для iSpring-пакетов и публикаций: один файл для NotebookLM, без копии пакета.</em></span></label>' +
      '<div class="dot-row"><label class="dot-check"><input type="checkbox" class="f-media"><span>Пропускать ' +
      'тяжёлые видео и аудио</span></label><input type="number" class="dot-num f-mb" min="1" max="500" step="5">' +
      '<span class="dot-unit">МБ</span></div>' +
      '<label class="dot-check"><input type="checkbox" class="f-csv"><span>CSV-индекс материалов' +
      '<em>Таблица «раздел, номер, название, тип, файл, ссылка» в папке курса.</em></span></label>' +
      '<label class="dot-check"><input type="checkbox" class="f-sections"><span>Раскладывать по папкам разделов' +
      '<em>Выключите, чтобы все файлы лежали прямо в папке курса.</em></span></label>' +
      '<label class="dot-check"><input type="checkbox" class="f-remember"><span>Помнить прошлый выбор' +
      '<em>Окно «Что скачать» открывается с тем, что было отмечено в прошлый раз.</em></span></label>' +
      '<label class="dot-field"><span>Папка в «Загрузках»</span>' +
      '<input type="text" class="f-folder" maxlength="40" placeholder="необязательно, например «ДОТ»"></label>' +
      '</div>',
      '<span class="dot-note"></span><div class="dot-btns">' +
      '<button type="button" class="dot-btn ghost clear">Очистить кэш ответов</button>' +
      '<button type="button" class="dot-btn close">Готово</button></div>', saveFields);

    var q = function (s) { return m.querySelector(s); };
    var warn = q('.dot-warn'), note = q('.dot-note');

    function bind(sel, key, after) {
      var cb = q(sel);
      cb.checked = !!cfg[key];
      cb.addEventListener('change', function () {
        cfg[key] = cb.checked;
        saveCfg();
        if (after) after();
      });
    }
    bind('.f-tests', 'selfTests', function () { warn.hidden = !cfg.selfTests; });
    bind('.f-cache', 'answerCache');
    bind('.f-skip', 'skipDone');
    bind('.f-docx', 'docxOnly');
    bind('.f-media', 'mediaLimit', function () { q('.f-mb').disabled = !cfg.mediaLimit; });
    bind('.f-csv', 'csv');
    bind('.f-sections', 'bySection');
    bind('.f-remember', 'remember');

    var mb = q('.f-mb');
    mb.value = cfg.mediaMB;
    mb.disabled = !cfg.mediaLimit;

    var folder = q('.f-folder');
    folder.value = cfg.folder;

    // Закрытие по Esc/клику мимо удаляет поле до события change — сохраняем и по onClose.
    function saveFields() {
      cfg.mediaMB = Math.min(500, Math.max(1, parseInt(mb.value, 10) || DEFAULT.mediaMB));
      mb.value = cfg.mediaMB;
      cfg.folder = folder.value.trim();
      saveCfg();
    }
    mb.addEventListener('change', saveFields);
    folder.addEventListener('change', saveFields);

    warn.hidden = !cfg.selfTests;
    q('.clear').addEventListener('click', async function () {
      note.textContent = 'Убираю…';
      var n = await clearCache();
      note.textContent = n ? 'Удалено ответов: ' + n : 'Кэш уже пуст';
    });
    q('.close').addEventListener('click', function () { m.close(); });
  });

  // --- Выбор материалов ---
  var remembered = read(SEL);

  function choose(groups, cache) {
    return new Promise(function (resolve) {
      var decided = false;
      var m = dialog('Что скачать', 'Снятые пункты не скачиваются и не открываются на портале.',
        '<div class="dot-tools"><span class="dot-count"></span><span class="dot-bulk">' +
        '<button type="button" class="dot-link" data-all="1">Отметить всё</button>' +
        '<button type="button" class="dot-link" data-all="0">Снять всё</button></span></div>' +
        '<div class="dot-list"></div>',
        '<span class="dot-note"></span><div class="dot-btns">' +
        '<button type="button" class="dot-btn ghost cancel">Отмена</button>' +
        '<button type="button" class="dot-btn go">Скачать</button></div>',
        function () { if (!decided) resolve(null); });

      var list = m.querySelector('.dot-list'), go = m.querySelector('.go');
      var note = m.querySelector('.dot-note'), counter = m.querySelector('.dot-count');

      function prefs(g) {
        if (!cfg.remember) return null;
        var saved = remembered[g.course.url];
        if (!Array.isArray(saved)) return null;
        if (!saved.length) return {}; // прошлый раз сняли всё — так и оставляем
        var map = {};
        saved.forEach(function (id) { map[id] = true; });
        // Курс поменялся и старых пунктов не осталось — лучше показать обычные умолчания.
        return g.els.some(function (e) { return map[e.elid]; }) ? map : null;
      }

      groups.forEach(function (g, gi) {
        var card = document.createElement('div');
        card.className = 'dot-course';
        card.innerHTML = '<div class="dot-course-name">' + esc(g.name) + '</div>';
        if (g.error) {
          card.insertAdjacentHTML('beforeend', '<p class="dot-problem">Не удалось прочитать: ' + esc(g.error) + '</p>');
          list.appendChild(card);
          return;
        }
        var picked = prefs(g);
        var mods = [], index = {};
        g.els.forEach(function (e) {
          if (!(e.module in index)) { index[e.module] = mods.length; mods.push({ name: e.module, els: [] }); }
          mods[index[e.module]].els.push(e);
        });
        mods.forEach(function (mod, mi) {
          var off = /описание курса/i.test(mod.name); // первый раздел по умолчанию не качаем
          var key = gi + '_' + mi;
          var block = document.createElement('div');
          block.innerHTML = '<label class="dot-sec"><input type="checkbox" data-mod="' + key + '">' +
            '<span>' + esc(mod.name || 'Без раздела') + '</span><span class="dot-n">' + mod.els.length + '</span></label>' +
            '<div class="dot-items"></div>';
          var items = block.querySelector('.dot-items');
          mod.els.forEach(function (e) {
            var test = e.type === 'test';
            var cached = test && !!(cache && cache[e.elid]);
            var locked = test && !cfg.selfTests && !cached;
            var on = !locked && (picked ? !!picked[e.elid] : (!off && !(test && !cfg.selfTests)));
            var hint = !test ? '' : cached ? '· из кэша' : locked ? '· тест выключен в настройках' : '· пропусками';
            var label = document.createElement('label');
            label.className = 'dot-item';
            label.innerHTML = '<input type="checkbox" data-mod="' + key + '" data-elid="' + esc(e.elid) + '"' +
              (test && !cached && cfg.selfTests ? ' data-take="1"' : '') +
              (on ? ' checked' : '') + (locked ? ' disabled' : '') + '><span>' + esc(e.name) +
              (hint ? ' <span class="dot-hint">' + hint + '</span>' : '') + '</span>';
            items.appendChild(label);
          });
          card.appendChild(block);
        });
        list.appendChild(card);
      });

      function count() {
        var boxes = list.querySelectorAll('input[data-elid]');
        var n = 0, tests = 0;
        Array.prototype.forEach.call(boxes, function (b) {
          if (!b.checked) return;
          n++;
          if (b.hasAttribute('data-take')) tests++;
        });
        go.textContent = n ? 'Скачать ' + n : 'Скачать';
        go.disabled = !n;
        counter.textContent = n ? 'Выбрано ' + n + ' из ' + boxes.length : 'Ничего не выбрано';
        note.textContent = tests ? 'Самопроверок-тестов в списке: ' + tests + '. Они будут пройдены ' +
          'пропусками — в журнале появятся попытки с низким результатом.' : '';
        note.classList.toggle('warn', tests > 0);
      }

      function syncSections() {
        Array.prototype.forEach.call(list.querySelectorAll('input[data-mod]:not([data-elid])'), function (sec) {
          var kids = list.querySelectorAll('input[data-mod="' + sec.getAttribute('data-mod') + '"][data-elid]');
          var on = 0, total = 0;
          Array.prototype.forEach.call(kids, function (b) {
            if (b.disabled) return;
            total++;
            if (b.checked) on++;
          });
          sec.checked = on > 0;
          sec.indeterminate = on > 0 && on < total;
        });
      }

      list.addEventListener('change', function (ev) {
        var t = ev.target;
        if (!t.matches || !t.matches('input[type=checkbox]')) return;
        if (!t.hasAttribute('data-elid')) {
          // Клик по разделу: неполный набор включается целиком, полный — снимается.
          // Смотрим только на пункты: checked у самого раздела к моменту change уже переключён.
          var kids = list.querySelectorAll('input[data-mod="' + t.getAttribute('data-mod') + '"][data-elid]');
          var all = true;
          Array.prototype.forEach.call(kids, function (b) { if (!b.disabled && !b.checked) all = false; });
          Array.prototype.forEach.call(kids, function (b) { if (!b.disabled) b.checked = !all; });
        }
        syncSections();
        count();
      });

      m.querySelector('.dot-bulk').addEventListener('click', function (ev) {
        var b = ev.target.closest('button[data-all]');
        if (!b) return;
        var on = b.getAttribute('data-all') === '1';
        Array.prototype.forEach.call(list.querySelectorAll('input[data-elid]'), function (x) { if (!x.disabled) x.checked = on; });
        syncSections();
        count();
      });

      syncSections();
      count();

      go.addEventListener('click', function () {
        var map = {};
        Array.prototype.forEach.call(list.querySelectorAll('input[data-elid]'), function (b) {
          if (b.checked) map[b.getAttribute('data-elid')] = true;
        });
        if (cfg.remember) {
          groups.forEach(function (g) {
            if (g.error) return;
            remembered[g.course.url] = Object.keys(map).filter(function (id) {
              return g.els.some(function (e) { return e.elid === id; });
            });
          });
          try { localStorage.setItem(SEL, JSON.stringify(remembered)); } catch (e) {}
        }
        decided = true;
        m.close();
        resolve(map);
      });
      m.querySelector('.cancel').addEventListener('click', function () { m.close(); });
    });
  }

  // --- Служебное ---
  // Колбэк и Promise сразу: в Firefox browser.* отдаёт Promise, в Chromium — колбэк.
  function sget(keys) {
    return new Promise(function (res) {
      try {
        var r = api.storage.local.get(keys, function (v) { res(v || {}); });
        if (r && typeof r.then === 'function') r.then(function (v) { res(v || {}); }, function () { res({}); });
      } catch (e) { res({}); }
    });
  }
  function sset(obj) {
    return new Promise(function (res) {
      try {
        var r = api.storage.local.set(obj, function () { res(!api.runtime.lastError); });
        if (r && typeof r.then === 'function') r.then(function () { res(true); }, function () { res(false); });
      } catch (e) { res(false); }
    });
  }
  function sremove(keys) {
    return new Promise(function (res) {
      try {
        var r = api.storage.local.remove(keys, function () { res(); });
        if (r && typeof r.then === 'function') r.then(function () { res(); }, function () { res(); });
      } catch (e) { res(); }
    });
  }
  function background(msg) {
    return new Promise(function (res) {
      api.runtime.sendMessage(msg, function (r) {
        res(api.runtime.lastError || !r ? {} : r);
      });
    });
  }

  // Уже лежит в «Загрузках»? Проверяем до сборки docx, чтобы не делать её заново.
  async function exists(path) {
    if (!cfg.skipDone) return false;
    var r = await background({ type: 'have', filename: path });
    return !!(r && r.exists);
  }

  function docxTarget(it, courseName) {
    var n = String(it.num || 1).padStart(2, '0') + ' ';
    var root = (cfg.folder ? DOT.safeName(cfg.folder, 40) + '/' : '') + DOT.safeName(courseName, 70);
    var dir = cfg.bySection ? root + '/' + DOT.safeName(it.module || 'без раздела', 100) : root;
    var room = DOT.limitFor(dir + '/' + n);
    return dir + '/' + n + DOT.safeName(it.name, room) + '.docx';
  }

  // Существующий docx проверяем до разбора теста/пакета, чтобы не проходить тест и не обходить пакет заново.
  async function findDone(base, courseName, isQuiz) {
    if (!cfg.skipDone || (!isQuiz && !cfg.docxOnly)) return '';
    var p = docxTarget(base, courseName);
    return await exists(p) ? p : '';
  }

  var send = function (url, filename, skip, overwrite) {
    return new Promise(function (resolve) {
      api.runtime.sendMessage({ type: 'dl', url: url, filename: filename, skip: skip, overwrite: overwrite }, function (res) {
        if (!api.runtime.lastError && res && res.ok) return resolve(res.skipped ? 'skip' : true);
        if (!api.runtime.lastError && res && res.interrupted) return resolve(false);
        console.warn('[DOT] не скачалось через API, пробую ссылкой:', filename, res && res.error);
        // запасной путь для data:-файлов: обычная ссылка (без подпапок в пути)
        try {
          var a = document.createElement('a');
          a.href = url;
          a.download = filename.split('/').pop();
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch (e) {}
        resolve(false);
      });
    });
  };

  var MEDIA = /\.(mp4|m4v|webm|mov|avi|mkv|mp3|m4a|wav|ogg|oga|flac|mpeg|mpg)$/i;

  async function heavy(url) {
    if (!cfg.mediaLimit || !MEDIA.test(url.split(/[?#]/)[0])) return false;
    try {
      var r = await fetch(url, { method: 'HEAD', credentials: 'include' });
      if (!r.ok) return false;
      var n = parseInt(r.headers.get('content-length') || '0', 10);
      return n > cfg.mediaMB * 1048576;
    } catch (e) { return false; }
  }

  var stat = { sent: 0, skipped: 0, heavy: 0, lost: 0, failed: [], cacheNote: '', cacheBlocked: false };

  async function saveFile(url, path, overwrite) {
    var r = await send(url, path, cfg.skipDone, overwrite);
    if (r === 'skip') stat.skipped++;
    else if (r) stat.sent++;
    else stat.failed.push(path);
    return r;
  }

  // В storage.local храним сами вопросы и ответы (несколько КБ), а docx собираем при скачивании.
  async function saveQuiz(elid, quiz) {
    if (!cfg.answerCache || stat.cacheBlocked) return;
    var obj = {};
    obj['ans:' + elid] = quiz;
    if (!await sset(obj)) {
      stat.cacheBlocked = true;
      stat.cacheNote = 'storage.local не принял ответы';
      console.warn('[DOT] кэш ответов не записан:', elid);
    }
  }

  async function quizData(it) {
    if (it.cached && typeof it.cached === 'string') return { url: it.cached, lost: 0 }; // старый кэш с готовым docx
    var data = it.cached || it.quiz;
    var bytes = await DOCX.quiz(fetch, data, it.name);
    if (!bytes) throw new Error('в тесте нет вопросов');
    if (!it.cached) await saveQuiz(it.elid, data);
    return { url: DOT.dataUrl(DOCX_MIME, bytes), lost: bytes.lostImages || 0 };
  }

  function csvText(rows) {
    function cell(v) {
      v = String(v == null ? '' : v);
      return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    return '\ufeff' + [['Раздел', '№', 'Название', 'Тип', 'Файл', 'Ссылка']].concat(rows)
      .map(function (r) { return r.map(cell).join(';'); }).join('\r\n');
  }

  var KINDS = { file: 'файл', link: 'ссылка', page: 'страница', quiz: 'самопроверка', package: 'пакет', broken: 'нет файла' };
  var cancelled = false, busy = false;

  function setRunning(on) {
    box.classList.toggle('running', on);
    stopBtn.disabled = !on;
    btn.disabled = on;
    if (!on) goLabel.textContent = 'Скачать материалы';
  }

  async function download(groups, chosen, cache) {
    var done = 0, plan = 0, problems = [];
    groups.forEach(function (g) {
      if (g.els) plan += g.els.filter(function (e) { return chosen[e.elid]; }).length;
    });

    for (var ci = 0; ci < groups.length && !cancelled; ci++) {
      var g = groups[ci];
      if (g.error) continue;
      status('Разбираю: ' + g.name);
      var data;
      try {
        data = await DOT.resolveCourse(fetch, g.course.url, chosen, cache, {
          selfTests: cfg.selfTests,
          stop: function () { return cancelled; },
          saveQuiz: saveQuiz,
          findDone: findDone
        });
      } catch (e) {
        problems.push(g.name.slice(0, 25) + ' — ' + e.message);
        console.error('[DOT] курс не разобран:', g.course.url, e);
        continue;
      }

      var root = (cfg.folder ? DOT.safeName(cfg.folder, 40) + '/' : '') + DOT.safeName(data.course, 70);
      var rows = [];

      for (var i = 0; i < data.items.length && !cancelled; i++) {
        var it = data.items[i];
        var n = String(it.num || i + 1).padStart(2, '0') + ' ';
        var dir = cfg.bySection ? root + '/' + DOT.safeName(it.module || 'без раздела', 100) : root;
        var room = DOT.limitFor(dir + '/' + n);
        var got = '';
        done++;
        status(done + ' из ' + plan + ' · ' + it.name.slice(0, 42));

        try {
          if (it.donePath) {
            stat.skipped++;
            got = it.donePath;

          } else if (it.kind === 'file') {
            var path = dir + '/' + n + DOT.safeName(it.fname || it.name, room);
            if (await heavy(it.url)) stat.heavy++;
            else { await saveFile(it.url, path); got = path; }

          } else if (it.kind === 'link') {
            var base = dir + '/' + n + DOT.safeName(it.name, room - 5);
            var made = { ok: false };
            // Публикации iSpring Space собираются в docx из их же открытого API.
            if (/^https?:\/\/[^/]*\.ispring\.ru\/app\/preview\//i.test(it.url)) {
              status('Собираю .docx: ' + it.name.slice(0, 42));
              made = await background({ type: 'longread', url: it.url, filename: base, skip: cfg.skipDone });
              if (made.ok) {
                if (made.skipped) stat.skipped++;
                else {
                  stat.sent++;
                  if (made.lost) {
                    stat.lost += made.lost;
                    problems.push(it.name.slice(0, 25) + ' — не вшито картинок: ' + made.lost);
                  }
                }
                got = base + '.docx';
              } else problems.push(it.name.slice(0, 25) + ' — ' + (made.error || 'docx не собрался'));
            }
            if (!made.ok || !cfg.docxOnly) {
              await saveFile(DOT.urlFile(it.url), base + '.html');
              if (!got) got = base + '.html';
            }

          } else if (it.kind === 'page') {
            var page = dir + '/' + n + DOT.safeName(it.name, room - 5) + '.html';
            await saveFile(DOT.textHtml(it.html), page); got = page;

          } else if (it.kind === 'quiz') {
            var qp = docxTarget(it, data.course);
            if (await exists(qp)) { stat.skipped++; got = qp; }
            else {
              status('Собираю тест с ответами: ' + it.name.slice(0, 42));
              var qz = await quizData(it);
              if (qz.lost) {
                stat.lost += qz.lost;
                problems.push(it.name.slice(0, 25) + ' — не вшито картинок: ' + qz.lost);
              }
              await saveFile(qz.url, qp); got = qp;
            }

          } else if (it.kind === 'package') {
            var files = it.files.slice(), doc = null;
            var dp = docxTarget(it, data.course);
            var haveDocx = it.ispring ? await exists(dp) : false;
            if (haveDocx) { stat.skipped++; got = dp; }
            else if (it.ispring) {
              // В режиме «только .docx» обход пакета в отдельной вкладке не нужен:
              // он собирает список файлов для скачивания, а не для docx.
              if (!cfg.docxOnly) {
                status('Смотрю пакет: ' + it.name.slice(0, 42));
                files = files.concat((await background({ type: 'capture', folder: it.folder })).files || [])
                  .filter(function (v, k, a) { return a.indexOf(v) === k; });
              }
              status('Собираю .docx: ' + it.name.slice(0, 42));
              try { doc = await DOCX.slides(fetch, it.folder, files, it.name); }
              catch (e) {
                problems.push(it.name.slice(0, 25) + ' — docx: ' + e.message);
                console.error('[DOT] docx не собрался:', it.name, e);
              }
              if (doc) {
                if (doc.lostImages) {
                  stat.lost += doc.lostImages;
                  problems.push(it.name.slice(0, 25) + ' — не вшито картинок: ' + doc.lostImages);
                }
                var saved = await saveFile(DOT.dataUrl(DOCX_MIME, doc), dp);
                if (saved) got = dp;
                else doc = null; // docx не сохранился — выручает папка пакета
              } else problems.push(it.name.slice(0, 25) + ' — docx не собрался');
            }
            if (!cfg.docxOnly || (!haveDocx && !doc)) {
              var pkgDir = dir + '/' + n + DOT.safeName(it.name, Math.max(40, 225 - dir.length - 34));
              for (var k = 0; k < files.length && !cancelled; k++) {
                if (await heavy(it.folder + files[k])) { stat.heavy++; continue; }
                await saveFile(it.folder + files[k], pkgDir + '/' + files[k]);
                if (!got) got = pkgDir;
              }
            }

          } else {
            problems.push(it.name.slice(0, 25) + ' — ' + (it.note || 'неизвестный тип'));
          }
        } catch (e) {
          problems.push(it.name.slice(0, 25) + ' — ' + e.message);
          console.error('[DOT] ошибка на материале:', it.name, e);
        }

        rows.push([it.module || '', it.num || i + 1, it.name, KINDS[it.kind] || it.kind, got, it.url || '']);
      }

      if (cfg.csv && rows.length && !cancelled) {
        var csv = root + '/Материалы курса.csv';
        await saveFile(DOT.dataUrl('text/csv;charset=utf-8', new TextEncoder().encode(csvText(rows))), csv, true);
      }
    }

    var parts = [stat.sent + ' файлов'];
    if (stat.skipped) parts.push('уже было ' + stat.skipped);
    if (stat.heavy) parts.push('тяжёлых пропущено ' + stat.heavy);
    if (stat.cacheNote) parts.push('кэш ответов: ' + stat.cacheNote);
    if (stat.lost) parts.push('картинок не вшито ' + stat.lost);
    var bad = problems.concat(stat.failed.map(function (p) { return p.split('/').pop(); }));
    if (bad.length) parts.push('ошибок ' + bad.length + ': ' + bad.slice(0, 3).join(', '));
    status((cancelled ? 'Остановлено: ' : 'Готово: ') + parts.join(' · '));
  }

  // --- Запуск ---
  btn.addEventListener('click', async function () {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    cancelled = false;
    goLabel.textContent = 'Собираю список';
    status('');
    stat = { sent: 0, skipped: 0, heavy: 0, lost: 0, failed: [], cacheNote: '', cacheBlocked: false };
    try {
      var courses = DOT.findCourses(document, location.href);
      var groups = [];
      for (var ci = 0; ci < courses.length; ci++) {
        try {
          var info = await DOT.listCourse(fetch, courses[ci].url);
          groups.push({ course: courses[ci], name: info.name, els: info.elements });
        } catch (e) {
          groups.push({ course: courses[ci], name: courses[ci].name, error: e.message });
        }
      }

      // Ответы, уже собранные раньше, подставляем до разбора курса:
      // иначе resolveCourse пройдёт тест заново и создаст попытку.
      var cache = {};
      if (cfg.answerCache) {
        var keys = [];
        groups.forEach(function (g) {
          (g.els || []).forEach(function (e) {
            if (e.type === 'test' && e.elid) keys.push('ans:' + e.elid);
          });
        });
        if (keys.length) {
          var got = await sget(keys);
          keys.forEach(function (k) {
            var v = got[k];
            if (typeof v === 'string' || (v && Array.isArray(v.questions) && v.questions.length)) cache[k.slice(4)] = v;
          });
        }
      }

      goLabel.textContent = 'Скачать материалы';
      var chosen = await choose(groups, cache);
      if (!chosen) { status(''); return; }
      if (!Object.keys(chosen).length) { status('Ничего не выбрано'); return; }

      setRunning(true);
      goLabel.textContent = 'Скачиваю';
      await download(groups, chosen, cache);
    } catch (e) {
      status('Ошибка: ' + e.message);
      console.error('[DOT]', e);
    } finally {
      busy = false;
      setRunning(false);
    }
  });

  stopBtn.addEventListener('click', function () {
    cancelled = true;
    status('Останавливаю — текущий файл докачается.');
  });
})();
