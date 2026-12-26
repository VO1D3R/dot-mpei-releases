// Самодостаточные проверки без фикстур: node tools/test.cjs
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const http = require('http');
const { spawn } = require('child_process');
const { unzip } = require('./check-docx.cjs');

const root = path.join(__dirname, '..');
const load = (rel) => (new Function(fs.readFileSync(path.join(root, rel), 'utf8')))();

// --- resolver.js: имена файлов ---
load('extension/src/resolver.js');
assert.strictEqual(DOT.safeName('a/b:c?d*e"f<g>h|i', 90), 'a b c d e f g h i');
assert.strictEqual(DOT.safeName('  ...  ', 90), 'без названия');
assert.strictEqual(DOT.safeName('CON', 90), '_CON');
assert.strictEqual(DOT.safeName('CON.pdf', 90), '_CON.pdf');
assert.strictEqual(DOT.safeName('nul.txt', 90), '_nul.txt');
assert.strictEqual(DOT.safeName('console.pdf', 90), 'console.pdf');
const longName = DOT.safeName('Очень длинное имя.pdf', 16);
assert.ok(longName.endsWith('.pdf') && longName.length <= 16 && longName.startsWith('Очень'), longName);
assert.strictEqual(DOT.limitFor('abc'), 222);
assert.strictEqual(DOT.limitFor('x'.repeat(300)), 60);

// --- docx.js ---
async function main() {
  load('extension/src/docx.js');
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2]);
  const str = (files, name) => Buffer.from(files[name]).toString('utf8');
  assert.strictEqual(DOCX.b64(Uint8Array.from([104, 105])), 'aGk=');

  // документ: экранирование, разделы, картинка и её связь
  const docx = DOCX.build('Тест <&"', [{
    title: 'Раздел 1',
    lines: [
      { text: 'Заголовок', h: 1 },
      { text: 'Обычный текст <&"', h: 0 },
      { bytes: PNG, w: 320, h2: 240, ext: 'png' }
    ]
  }]);
  const files = unzip(Buffer.from(docx));
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/media/img1.png']) {
    assert.ok(files[name], 'нет части ' + name);
  }
  const docXml = str(files, 'word/document.xml');
  const relsXml = str(files, 'word/_rels/document.xml.rels');
  assert.ok(docXml.includes('Тест &lt;&amp;&quot;'));
  assert.ok(docXml.includes('Обычный текст &lt;&amp;&quot;'));
  assert.ok(docXml.includes('r:embed="rId1"'));
  assert.ok(/Id="rId1"[^>]*Target="media\/img1\.png"/.test(relsXml));
  assert.deepStrictEqual([...files['word/media/img1.png']], [...PNG]);
  assert.ok(str(files, '[Content_Types].xml').includes('Extension="png"'));

  // управляющие символы, запрещённые в XML, вырезаются
  const dirty = DOCX.build('A\x00B\x0bC\x1fD', [{ title: '', lines: [{ text: 'x\x02y\x0cz' }] }]);
  const dirtyXml = str(unzip(Buffer.from(dirty)), 'word/document.xml');
  assert.ok(dirtyXml.includes('ABCD'));
  assert.ok(dirtyXml.includes('xyz'));
  assert.ok(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(dirtyXml));

  // самопроверка: вопросы, верные варианты, ответы-области без вариантов, потерянные картинки
  const quiz = await DOCX.quiz(async () => { throw new Error('картинок нет'); }, {
    questions: [
      { text: 'Вопрос <1>', options: [{ text: 'А', right: false }, { text: 'Б', right: true }], right: [] },
      { text: 'Области', options: [], right: ['A', 'C'] },
      { text: 'С картинкой', options: [{ text: 'Да', right: true }], right: [], image: 'https://example.test/q.png' }
    ]
  }, 'Самопроверка');
  const quizDoc = str(unzip(Buffer.from(quiz)), 'word/document.xml');
  assert.ok(quizDoc.includes('Вопрос &lt;1&gt;'));
  assert.ok(quizDoc.includes('Верно → Б'));
  assert.ok(quizDoc.includes('Верно → A'));
  assert.ok(quizDoc.includes('Верно → Да'));
  assert.strictEqual(quiz.lostImages, 1);

  // longread: текст и PNG попадают в docx, неподдержанный WebP без DOM теряется и считается
  const json = {
    playerData: {
      state: {
        c: {
          o: ['a', 'b'],
          B: {
            a: { c: [{ t: 'Первый' }, { t: ' абзац' }], v: 'h1' },
            b: { cs: { b: { o: ['i1', 'i2'], B: {
              i1: { is: [{ s: 'img.png', w: 100, h: 50 }] },
              i2: { is: [{ s: 'img.webp', w: 100, h: 50 }] }
            } } } }
          }
        }
      }
    }
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    url = String(url);
    if (url.endsWith('/img.png')) {
      return { ok: true, headers: new Headers({ 'content-type': 'image/png' }),
        arrayBuffer: async () => PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.byteLength) };
    }
    if (url.endsWith('/img.webp')) {
      return { ok: true, headers: new Headers({ 'content-type': 'image/webp' }),
        arrayBuffer: async () => WEBP.buffer.slice(WEBP.byteOffset, WEBP.byteOffset + WEBP.byteLength) };
    }
    return { ok: false, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(0) };
  };
  let lrFiles;
  let lr;
  try {
    lr = await DOCX.longread('https://example.test/pub/', json, 'Публикация');
    lrFiles = unzip(Buffer.from(lr));
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(str(lrFiles, 'word/document.xml').includes('Первый абзац'));
  assert.deepStrictEqual(Object.keys(lrFiles).filter((n) => n.startsWith('word/media/')), ['word/media/img1.png']);
  assert.strictEqual(lr.lostImages, 1);

  // --- exam.js: копирование вопроса и отчёт для PDF (чистые функции) ---
  load('extension/src/exam.js');
  assert.strictEqual(DOT_EXAM.decodeBytes(Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]), 'text/html'), 'Привет');
  assert.strictEqual(DOT_EXAM.decodeBytes(new TextEncoder().encode('Вопрос'), 'text/html; charset=utf-8'), 'Вопрос');
  const copyHtml = DOT_EXAM.buildCopyHtml({
    num: '3', total: '23',
    questionHtml: '<p><b>Жирный</b> <img src="data:image/png;base64,AA"></p>',
    answersHtml: '<div class="dot-opt dot-sel">● выбранный</div>'
  });
  assert.ok(copyHtml.includes('Вопрос 3 из 23'));
  assert.ok(copyHtml.includes('<b>Жирный</b>'));
  assert.ok(copyHtml.includes('data:image/png;base64,AA'));
  assert.ok(copyHtml.includes('dot-sel'));
  assert.ok(copyHtml.includes('dot-copy-head'));
  assert.ok(copyHtml.includes('dot-copy-question'));
  assert.ok(copyHtml.includes('dot-copy-answers'));
  const report = DOT_EXAM.buildReportInner([
    { num: '1', total: '2', questionHtml: '<p>Q1</p>', answersHtml: '<div class="dot-opt dot-sel">A</div>' },
    { num: '2', total: '2', error: 'boom', questionHtml: '', answersHtml: '' }
  ]);
  assert.ok(report.includes('Вопрос 1 из 2'));
  assert.ok(report.includes('dot-sel'));
  assert.ok(report.includes('Не удалось загрузить вопрос: boom'));
  assert.ok(report.includes('dot-report-page'));
  const examSrc = fs.readFileSync(path.join(root, 'extension/src/exam.js'), 'utf8');
  assert.ok(!/answer\.asp/i.test(examSrc), 'exam.js не должен обращаться к answer.asp');
  assert.ok(!/method\s*:\s*['"]POST/i.test(examSrc), 'exam.js не должен слать POST');
  assert.ok(!/\.submit\s*\(/.test(examSrc), 'exam.js не должен отправлять формы');
  assert.ok(!/window\.open\s*\(/.test(examSrc), 'exam.js не должен открывать окна');
  assert.ok(!/reportDocument/.test(examSrc), 'отчёт печатается на месте, без отдельного окна');
  assert.ok(examSrc.includes('__dotTouched') && examSrc.includes('не выбрано'));
  assert.ok(/\.dot-opt-text p[^{]*\{[^}]*display:inline/.test(examSrc), 'абзацы вариантов строчные при печати');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
  assert.ok(manifest.content_scripts.some((cs) => cs.js.includes('src/exam.js') && cs.matches.some((m) => m.includes('/students/exam/question.asp'))));

  // --- background.js: CSV перезаписывается, загрузки ждём до complete, удалённый файл не считается скачанным ---
  let listener;
  const downloads = [];
  const changeFns = [];
  const states = new Map();
  let searchHits = [];
  let outcome = 'complete';
  let seq = 0;
  const browser = {
    runtime: { onMessage: { addListener(fn) { listener = fn; } } },
    downloads: {
      onChanged: {
        addListener(fn) { changeFns.push(fn); },
        removeListener(fn) { const i = changeFns.indexOf(fn); if (i >= 0) changeFns.splice(i, 1); }
      },
      search: async (q) => {
        if (q && q.id != null) {
          const st = states.get(q.id);
          return st ? [{ id: q.id, state: st }] : [];
        }
        return searchHits;
      },
      download: async (opts) => {
        downloads.push(opts);
        const id = ++seq;
        states.set(id, 'in_progress');
        setTimeout(() => {
          states.set(id, outcome);
          changeFns.slice().forEach((fn) => fn({ id, state: { current: outcome } }));
        }, 10);
        return id;
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'extension/src/background.js'), 'utf8'), {
    console: { warn() {}, error() {}, log() {} },
    browser, setTimeout, clearTimeout, URL, Blob, btoa, atob
  }, { filename: 'extension/src/background.js' });
  const toBg = (msg) => new Promise((resolve) => listener(msg, {}, resolve));

  let res = await toBg({ type: 'dl', url: 'data:text/csv;charset=utf-8,x', filename: 'Курс/Материалы курса.csv', skip: true, overwrite: true });
  assert.ok(res.ok);
  assert.strictEqual(downloads[0].conflictAction, 'overwrite');
  assert.strictEqual(changeFns.length, 0);

  let settled = false;
  const pending = toBg({ type: 'dl', url: 'https://example.test/wait.pdf', filename: 'Курс/wait.pdf', skip: false })
    .then((r) => { settled = true; return r; });
  await new Promise((r) => setTimeout(r, 2));
  assert.strictEqual(settled, false, 'dl не должен завершаться до complete');
  res = await pending;
  assert.ok(res.ok);
  assert.strictEqual(downloads.length, 2);

  searchHits = [{ state: 'complete', exists: true, filename: 'C:\\Users\\u\\Downloads\\Курс\\a.pdf' }];
  res = await toBg({ type: 'dl', url: 'https://example.test/a.pdf', filename: 'Курс/a.pdf', skip: true });
  assert.ok(res.ok && res.skipped);
  assert.strictEqual(downloads.length, 2);

  searchHits = [{ state: 'complete', exists: false, filename: 'C:\\Users\\u\\Downloads\\Курс\\del.pdf' }];
  res = await toBg({ type: 'dl', url: 'https://example.test/del.pdf', filename: 'Курс/del.pdf', skip: true });
  assert.ok(res.ok && !res.skipped);
  assert.strictEqual(downloads.length, 3);

  outcome = 'interrupted';
  res = await toBg({ type: 'dl', url: 'https://example.test/bad.pdf', filename: 'Курс/bad.pdf', skip: false });
  assert.ok(!res.ok && res.interrupted);
  outcome = 'complete';
  assert.strictEqual(downloads[3].conflictAction, 'uniquify');
  assert.strictEqual(changeFns.length, 0);

  // --- resolver.js: экзамены, настройка тестов, остановка, кэш, пакеты, base URL страницы ---
  const realLocation = globalThis.location;
  const realDOMParser = globalThis.DOMParser;
  const dom = {};
  function FakeDOMParser() {}
  FakeDOMParser.prototype.parseFromString = function (s) {
    s = String(s);
    if (dom.manifest && /<manifest/i.test(s)) return dom.manifest(s);
    if (dom.course && s.includes('data-test-course')) return dom.course(s);
    if (dom.page && s.includes('data-test-page')) return dom.page(s);
    if (dom.examForm && s.includes('t-form')) return dom.examForm(s);
    if (dom.result && s.includes('data-test-result')) return dom.result(s);
    return {
      querySelector() { return null; },
      querySelectorAll() { return []; },
      body: { querySelectorAll() { return []; }, innerHTML: '' }
    };
  };
  function courseDoc(title, els) {
    const nodes = els.map((e) => {
      if (e.kind === 'module') {
        return {
          classList: { contains: (c) => c === 'module-name' },
          textContent: e.name,
          getAttribute: () => null,
          querySelector: () => null
        };
      }
      const attrs = { type: e.type, subtype: e.subtype || null, elId: e.elid, isScorm: e.scorm ? '1' : null };
      return {
        classList: { contains: (c) => c === 'element' },
        textContent: e.name,
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        querySelector: (sel) => sel === '.name a' ? { textContent: e.name } : null
      };
    });
    return {
      querySelector: (sel) => sel === 'h1' ? { textContent: 'Курс ' + title } : null,
      querySelectorAll: (sel) => /#elements/.test(sel) ? nodes : []
    };
  }
  function manifestDoc(hrefs) {
    return {
      querySelectorAll: (sel) => /file\[href\]/.test(sel)
        ? hrefs.map((h) => ({ getAttribute: (k) => k === 'href' ? h : null }))
        : []
    };
  }
  function pageDoc(imgs, links) {
    function nodes(list, attr) {
      return list.map((v) => {
        const attrs = {};
        attrs[attr] = v;
        return { attrs, getAttribute: (k) => attrs[k], setAttribute: (k, val) => { attrs[k] = val; } };
      });
    }
    const im = nodes(imgs, 'src'), ln = nodes(links, 'href');
    const content = {
      querySelectorAll: (sel) => /^img/i.test(sel) ? im : /^a/i.test(sel) ? ln : [],
      get innerHTML() {
        return im.map((n) => '<img src="' + n.attrs.src + '">').join('') +
          ln.map((n) => '<a href="' + n.attrs.href + '">x</a>').join('');
      }
    };
    return { querySelector: (sel) => sel === 'table.texttable' ? content : null, body: content };
  }
  function examFormDoc(fields) {
    const inputs = Object.keys(fields).map((name) => ({
      getAttribute: (k) => k === 'name' ? name : k === 'value' ? String(fields[name]) : null
    }));
    const form = { querySelectorAll: (sel) => /input\[name\]/.test(sel) ? inputs : [] };
    return { querySelector: (sel) => /t-form/.test(sel) ? form : null };
  }
  function resultDoc(texts) {
    return {
      querySelectorAll: (sel) => sel !== '.question' ? [] : texts.map((t) => ({
        querySelector: (s) => s === '.q-text' ? { textContent: t } : null,
        querySelectorAll: () => []
      }))
    };
  }
  function mockFetch(handler) {
    const calls = [];
    const f = async (url, opts) => {
      url = String(url);
      calls.push({ url, method: (opts && opts.method) || 'GET' });
      const r = await handler(url, opts || {});
      if (r instanceof Response) return r;
      if (r instanceof Error) throw r;
      return new Response(r && r.body != null ? r.body : '', {
        status: (r && r.status) || 200,
        headers: (r && r.headers) || { 'content-type': 'text/html; charset=utf-8' }
      });
    };
    f.calls = calls;
    return f;
  }
  const baseCourse = 'https://dot.mpei.ac.ru/close/students/books/course.asp';

  globalThis.location = { href: baseCourse + '?id=1' };
  globalThis.DOMParser = FakeDOMParser;
  try {
    // экзамен subtype="t" не попадает в список, тесты без настройки не проходятся, кэш используется
    dom.course = () => courseDoc('Демо', [
      { kind: 'module', name: 'Раздел 1' },
      { type: 'book', elid: 'B1', name: 'Файл' },
      { type: 'test', subtype: 't', elid: 'E1', name: 'Экзамен' },
      { type: 'test', subtype: 's', elid: 'T1', name: 'Самопроверка' },
      { type: 'test', subtype: 's', elid: 'T2', name: 'Из кэша' }
    ]);
    const cache = { T2: { questions: [{ text: 'Q', options: [], right: ['A'] }] } };
    const f1 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      if (u.includes('/PDFViewer/indexnp.asp')) return { body: 'DEFAULT_URL="/close/store/books/1/file.pdf" DEFAULT_FNAME="file.pdf"' };
      return { status: 404 };
    });
    const r1 = await DOT.resolveCourse(f1, baseCourse + '?id=1', null, cache, { selfTests: false });
    assert.strictEqual(r1.course, 'Демо');
    assert.ok(!r1.items.some((i) => i.elid === 'E1'));
    assert.ok(!f1.calls.some((c) => /\/students\/exam\//.test(c.url)));
    assert.ok(r1.items.some((i) => i.elid === 'B1' && i.kind === 'file' && i.url.endsWith('/file.pdf')));
    assert.ok(r1.items.some((i) => i.elid === 'T1' && i.kind === 'broken' && /выключена/.test(i.note)));
    assert.deepStrictEqual(r1.items.find((i) => i.elid === 'T2').cached, cache.T2);

    // даже при включённых самопроверках экзамен subtype="t" не трогается
    dom.course = () => courseDoc('Экзамены', [
      { type: 'test', subtype: 't', elid: 'EX', name: 'Экзамен' },
      { type: 'book', elid: 'F2', name: 'Файл 2' }
    ]);
    const f2 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      if (u.includes('/PDFViewer/indexnp.asp')) return { body: 'DEFAULT_URL="/close/store/books/2/f2.pdf" DEFAULT_FNAME="f2.pdf"' };
      return { status: 404 };
    });
    const r2 = await DOT.resolveCourse(f2, baseCourse + '?id=2', null, {}, { selfTests: true });
    assert.deepStrictEqual(r2.items.map((i) => i.elid), ['F2']);
    assert.ok(!f2.calls.some((c) => /\/students\/exam\//.test(c.url)));

    // ответы сохраняются сразу, даже если «Стоп» нажат во время итоговой страницы теста
    dom.course = () => courseDoc('Тесты', [
      { type: 'test', subtype: 's', elid: 'T3', name: 'Тест 3' },
      { type: 'book', elid: 'F3', name: 'Файл 3' }
    ]);
    dom.examForm = () => examFormDoc({
      idQuestion: '1', idType: '2', idAccess: '3', qnumber: '1', QCount: '1', returl: '', answ: ''
    });
    dom.result = () => resultDoc(['Question 3']);
    let stop3 = false;
    const answers3 = [];
    const saved3 = [];
    const f3 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      if (u.includes('/students/exam/default.asp')) return { body: 'selfAccess.asp' };
      if (u.includes('/students/exam/selfAccess.asp')) return { body: '<form name="t-form">' };
      if (u.includes('/students/exam/answer.asp')) { answers3.push(u); return { body: 'next' }; }
      if (u.includes('/students/exam/viewLast.asp')) { stop3 = true; return { body: '<div data-test-result>' }; }
      if (u.includes('/PDFViewer/indexnp.asp')) return { body: 'DEFAULT_URL="/close/store/books/3/f3.pdf" DEFAULT_FNAME="f3.pdf"' };
      return { status: 404 };
    });
    const r3 = await DOT.resolveCourse(f3, baseCourse + '?id=3', null, {}, {
      selfTests: true,
      stop: () => stop3,
      saveQuiz: async (elid, quiz) => { saved3.push({ elid, quiz }); }
    });
    assert.strictEqual(answers3.length, 1);
    assert.deepStrictEqual(saved3, [{ elid: 'T3', quiz: { questions: [{ text: 'Question 3', options: [], right: [] }] } }]);
    assert.ok(r3.items.some((i) => i.elid === 'T3' && i.kind === 'quiz'));
    assert.ok(!r3.items.some((i) => i.elid === 'F3'));
    assert.ok(!f3.calls.some((c) => c.url.includes('/PDFViewer/')));

    // «Стоп» посреди теста прекращает слать ответы и не открывает итоговую страницу
    dom.course = () => courseDoc('Стоп-тест', [{ type: 'test', subtype: 's', elid: 'T5', name: 'Тест 5' }]);
    let stop5 = false, answers5 = 0, viewLast5 = 0;
    const f5 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      if (u.includes('/students/exam/default.asp')) return { body: 'selfAccess.asp' };
      if (u.includes('/students/exam/selfAccess.asp')) return { body: '<form name="t-form">' };
      if (u.includes('/students/exam/answer.asp')) { answers5++; stop5 = true; return { body: 'next' }; }
      if (u.includes('/students/exam/viewLast.asp')) { viewLast5++; return { body: '<div data-test-result>' }; }
      return { status: 404 };
    });
    const r5 = await DOT.resolveCourse(f5, baseCourse + '?id=5', null, {}, { selfTests: true, stop: () => stop5 });
    assert.strictEqual(answers5, 1);
    assert.strictEqual(viewLast5, 0);
    assert.deepStrictEqual(r5.items, []);

    // отмена до начала разбора: после страницы курса запросов нет
    dom.course = () => courseDoc('Стоп', [{ type: 'test', subtype: 's', elid: 'T4', name: 'Тест 4' }]);
    const f4 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      return { status: 404 };
    });
    const r4 = await DOT.resolveCourse(f4, baseCourse + '?id=4', null, {}, { selfTests: true, stop: () => true });
    assert.deepStrictEqual(r4.items, []);
    assert.strictEqual(f4.calls.length, 1);

    // имена файлов пакета: уникальные, без %XX, query и опасных сегментов
    dom.course = () => courseDoc('Пакет', [
      { kind: 'module', name: 'Раздел' },
      { type: 'book', elid: 'P1', name: 'Глоссарий' }
    ]);
    dom.manifest = () => manifestDoc([
      'data/slide1.js', 'data/slide1.js',
      'data/%D1%82%D0%B5%D0%BA%D1%81%D1%82.pdf', 'data/%d1%82%d0%b5%d0%ba%d1%81%d1%82.pdf',
      'data/bad%20name.png', 'data/bad name.png',
      'data/q.js?v=1', '../secret.txt'
    ]);
    const f6 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      if (u.includes('/PDFViewer/indexnp.asp')) return { body: 'DEFAULT_URL="/close/store/books/9/" DEFAULT_FNAME="glossary"' };
      if (u.endsWith('/close/store/books/9/imsmanifest.xml')) return { body: '<manifest></manifest>' };
      return { status: 404 };
    });
    const r6 = await DOT.resolveCourse(f6, baseCourse + '?id=6', null, {}, { selfTests: false });
    const p6 = r6.items[0];
    assert.strictEqual(p6.kind, 'package');
    assert.deepStrictEqual(p6.files, [
      'data/slide1.js', 'data/текст.pdf', 'data/bad name.png', 'data/q.js', 'без названия/secret.txt'
    ]);

    // существующий docx проверяется до прохождения теста и обхода пакета
    dom.course = () => courseDoc('Готово', [
      { type: 'test', subtype: 's', elid: 'T7', name: 'Тест' },
      { type: 'book', elid: 'P7', name: 'Пакет' }
    ]);
    const f7 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      if (u.includes('/PDFViewer/indexnp.asp')) return { body: 'DEFAULT_URL="/close/store/books/7/" DEFAULT_FNAME="pkg"' };
      return { status: 404 };
    });
    const doneCalls = [];
    const r7 = await DOT.resolveCourse(f7, baseCourse + '?id=7', null, {}, {
      selfTests: true,
      findDone: async (base, course, isQuiz) => {
        doneCalls.push({ elid: base.elid, course, isQuiz });
        return 'Курс/Раздел/0X ' + base.name + '.docx';
      }
    });
    assert.deepStrictEqual(r7.items.map((i) => [i.elid, i.kind, i.donePath]), [
      ['T7', 'quiz', 'Курс/Раздел/0X Тест.docx'],
      ['P7', 'package', 'Курс/Раздел/0X Пакет.docx']
    ]);
    assert.deepStrictEqual(doneCalls, [
      { elid: 'T7', course: 'Готово', isQuiz: true },
      { elid: 'P7', course: 'Готово', isQuiz: false }
    ]);
    assert.ok(!f7.calls.some((c) => c.url.includes('/students/exam/') || c.url.includes('imsmanifest')));

    // картинка и ссылка веб-страницы разрешаются от viewer.asp, а не от URL курса
    dom.course = () => courseDoc('Страница', [{ type: 'cmp', elid: 'C1', name: 'Статья' }]);
    dom.page = () => pageDoc(['a.png'], ['b.html']);
    const f8 = mockFetch((u) => {
      if (u.includes('/students/books/course.asp')) return { body: '<html data-test-course>' };
      if (u === 'https://dot.mpei.ac.ru/close/modules/cmp/viewer.asp?id=C1&orderId=') return { body: '<div data-test-page>' };
      if (u === 'https://dot.mpei.ac.ru/close/modules/cmp/a.png') return { headers: { 'content-type': 'image/png' }, body: PNG };
      return { status: 404 };
    });
    const r8 = await DOT.resolveCourse(f8, baseCourse + '?id=8', null, {}, { selfTests: false });
    const pg = r8.items[0];
    assert.strictEqual(pg.kind, 'page');
    assert.ok(pg.html.includes('src="data:image/png;base64,'));
    assert.ok(pg.html.includes('href="https://dot.mpei.ac.ru/close/modules/cmp/b.html"'));
    assert.ok(f8.calls.some((c) => c.url === 'https://dot.mpei.ac.ru/close/modules/cmp/a.png'));
    assert.ok(!f8.calls.some((c) => c.url.includes('/students/books/a.png')));
  } finally {
    globalThis.location = realLocation;
    globalThis.DOMParser = realDOMParser;
  }

  // --- serve.cjs: без CORS *, без обхода каталога, POST только в tools/out.* ---
  const port = 19000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, [path.join(root, 'tools/serve.cjs'), String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  const req = (method, p, headers = {}, body) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (resp) => {
      const chunks = [];
      resp.on('data', (c) => chunks.push(c));
      resp.on('end', () => resolve({ status: resp.statusCode, headers: resp.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
  const outFile = path.join(root, 'tools', 'out.test-docx');
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('serve.cjs не запустился')), 3000);
      child.stdout.on('data', (d) => {
        if (String(d).includes('http://127.0.0.1:')) { clearTimeout(timer); resolve(); }
      });
      child.on('exit', (code) => { clearTimeout(timer); reject(new Error('serve.cjs завершился: ' + code)); });
    });
    let res = await req('GET', '/extension/src/resolver.js', { Origin: 'https://evil.example' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers['access-control-allow-origin'], undefined);
    res = await req('GET', '/extension/src/resolver.js', { Origin: 'https://dot.mpei.ac.ru' });
    assert.strictEqual(res.headers['access-control-allow-origin'], 'https://dot.mpei.ac.ru');
    res = await req('GET', '/..%2f..%2fpackage.json');
    assert.strictEqual(res.status, 403);
    res = await req('GET', '/..%2fREADME.md');
    assert.strictEqual(res.status, 403);
    res = await req('POST', '/evil.bin', {}, 'x');
    assert.strictEqual(res.status, 403);
    assert.ok(!fs.existsSync(path.join(root, 'evil.bin')));
    res = await req('POST', '/tools/out.test-docx', {}, 'OK!');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(fs.readFileSync(outFile, 'utf8'), 'OK!');
    res = await req('OPTIONS', '/extension/src/resolver.js', { Origin: 'https://evil.example' });
    assert.strictEqual(res.status, 403);
  } finally {
    try { fs.unlinkSync(outFile); } catch (e) {}
    child.kill();
    if (child.exitCode === null) await new Promise((r) => child.once('exit', r));
  }

  console.log('ok: safeName/limitFor, docx build/quiz/longread, background downloads, resolver safety, serve.cjs');
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
