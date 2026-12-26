// Сборка .docx без внешних библиотек: zip (store) + минимум OOXML.
// slides() — iSpring-пакет со HTML слайдов, longread() — публикация iSpring Space (JSON).
// Оба дают один .docx: текст в порядке чтения + картинки, чтобы файл принимал NotebookLM.
(function (global) {
  'use strict';

  var EMU = 9525, MAXW = 5943600; // 6.5 дюйма — ширина текста на странице
  var UTF8 = new TextDecoder('utf-8');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/[&<>"]/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
      });
  }
  function concat(list) {
    var len = 0, i;
    for (i = 0; i < list.length; i++) len += list[i].length;
    var out = new Uint8Array(len), at = 0;
    for (i = 0; i < list.length; i++) { out.set(list[i], at); at += list[i].length; }
    return out;
  }
  function b64(bytes) {
    var s = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    return btoa(s);
  }

  // --- zip без сжатия: для docx этого достаточно ---
  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(files) {
    var parts = [], central = [], pos = 0;
    files.forEach(function (f) {
      var name = new TextEncoder().encode(f.name), size = f.bytes.length, crc = crc32(f.bytes);
      var h = new Uint8Array(30), dv = new DataView(h.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, size, true); dv.setUint32(22, size, true);
      dv.setUint16(26, name.length, true);
      parts.push(h, name, f.bytes);
      var c = new Uint8Array(46), cv = new DataView(c.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true); cv.setUint32(24, size, true);
      cv.setUint16(28, name.length, true); cv.setUint32(42, pos, true);
      central.push(c, name);
      pos += 30 + name.length + size;
    });
    var cd = concat(central), eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cd.length, true); ev.setUint32(16, pos, true);
    return concat([concat(parts), cd, eocd]);
  }

  // --- документ: sections = [{title, lines: [{text, h}|{bytes, w, h, ext}]}] ---
  function build(title, sections) {
    var media = [], body = '', imgId = 0;
    var enc = function (s) { return new TextEncoder().encode(s); };

    body += '<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">' + esc(title) + '</w:t></w:r></w:p>';

    sections.forEach(function (sec) {
      if (sec.title) {
        body += '<w:p><w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr><w:r><w:rPr><w:b/></w:rPr>' +
          '<w:t xml:space="preserve">' + esc(sec.title) + '</w:t></w:r></w:p>';
      }
      sec.lines.forEach(function (ln) {
        if (ln.text != null) {
          var run = ln.h === 1 ? '<w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr>' :
            ln.h === 2 ? '<w:r><w:rPr><w:b/><w:sz w:val="26"/></w:rPr>' : '<w:r>';
          body += '<w:p>' + run + '<w:t xml:space="preserve">' + esc(ln.text) + '</w:t></w:r></w:p>';
          return;
        }
        if (!ln.bytes || !ln.bytes.length) return;
        imgId++;
        var name = 'img' + imgId + '.' + (ln.ext || 'png');
        media.push({ name: 'word/media/' + name, bytes: ln.bytes });
        var w = ln.w || 640, h = ln.h2 || 480;
        var scale = Math.min(1, MAXW / (w * EMU));
        var cx = Math.round(w * EMU * scale), cy = Math.round(h * EMU * scale);
        body += '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
          '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + imgId + '" name="Picture ' + imgId + '"/>' +
          '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
          '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
          '<pic:nvPicPr><pic:cNvPr id="' + imgId + '" name="' + name + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
          '<pic:blipFill><a:blip r:embed="rId' + imgId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
          '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>' +
          '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
          '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
      });
    });

    var parts = [
      { name: '[Content_Types].xml', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>' +
        '<Default Extension="gif" ContentType="image/gif"/><Default Extension="svg" ContentType="image/svg+xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>') },
      { name: '_rels/.rels', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>') },
      { name: 'word/_rels/document.xml.rels', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        media.map(function (m, i) {
          return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="' + m.name.slice(5) + '"/>';
        }).join('') + '</Relationships>') },
      { name: 'word/document.xml', bytes: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"' +
        ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' +
        ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"' +
        ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body>' + body +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>' +
        '</w:body></w:document>') }
    ];
    return zip(parts.concat(media));
  }

  // --- iSpring-пакет: HTML слайдов в data/slideN.js ---
  function unescapeJs(s) {
    return s.replace(/\\([\\'"nrt]|x[0-9a-f]{2}|u[0-9a-f]{4})/gi, function (m, c) {
      if (c === 'n') return '\n';
      if (c === 'r') return '\r';
      if (c === 't') return '\t';
      if (c.length > 1) return String.fromCharCode(parseInt(c.slice(1), 16));
      return c;
    });
  }
  function slideHtml(src) {
    var m = src.match(/loadHandler\s*&&\s*loadHandler\(\s*\d+\s*,\s*'((?:[^'\\]|\\.)*)'/);
    return m ? unescapeJs(m[1]) : null;
  }
  function pos(el, root) {
    var top = 0, left = 0;
    for (var n = el; n && n !== root; n = n.parentElement) {
      if (!n.style) continue;
      top += parseFloat(n.style.top) || 0;
      left += parseFloat(n.style.left) || 0;
    }
    return { top: top, left: left };
  }
  // Блоки слайда в порядке чтения: позиции абсолютные, поэтому сортируем по top/left.
  function blocksOf(root) {
    var out = [];
    Array.prototype.forEach.call(root.querySelectorAll('*'), function (el) {
      if (el.tagName === 'IMG') {
        var src = el.getAttribute('src');
        if (!src) return;
        out.push({ img: src, w: parseFloat(el.getAttribute('width')) || 0, h: parseFloat(el.getAttribute('height')) || 0, p: pos(el, root) });
        return;
      }
      var own = '';
      for (var i = 0; i < el.childNodes.length; i++) {
        var c = el.childNodes[i];
        if (c.nodeType === 3) own += c.textContent;
      }
      own = own.replace(/\s+/g, ' ').trim();
      if (own) out.push({ text: own, p: pos(el, root) });
    });
    out.forEach(function (b, i) { b.i = i; });
    out.sort(function (a, b) { return a.p.top - b.p.top || a.p.left - b.p.left || a.i - b.i; });

    var lines = [], cur = null;
    out.forEach(function (b) {
      if (b.text) {
        if (cur && Math.abs(cur.top - b.p.top) <= 10) { cur.text += ' ' + b.text; return; }
        cur = { top: b.p.top, text: b.text };
        lines.push(cur);
        return;
      }
      cur = null;
      lines.push({ bytes: null, w: b.w, h2: b.h, img: b.img });
    });
    return lines;
  }

  function sniff(b) {
    if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
    if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
    if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
        b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return '';
  }
  function extOf(type) {
    if (/jpe?g/i.test(type)) return 'jpg';
    if (/gif/i.test(type)) return 'gif';
    if (/svg/i.test(type)) return 'svg';
    if (/png/i.test(type)) return 'png';
    return '';
  }
  // Большие картинки и неизвестные docx форматы (WebP, AVIF…) пересобираем в JPEG (нужен DOM).
  async function shrink(bytes, type) {
    var detected = sniff(bytes);
    if (detected) type = detected;
    else if (!/^image\//i.test(type)) type = '';
    var ext = extOf(type), big = bytes.length >= 300000;
    if (ext && !big) return { bytes: bytes, ext: ext };
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
      return ext ? { bytes: bytes, ext: ext } : { bytes: null, ext: '' };
    }
    var bitmap;
    try {
      bitmap = await createImageBitmap(new Blob([bytes], { type: type || '' }));
      var scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      var blob = await new Promise(function (res) { canvas.toBlob(res, 'image/jpeg', 0.85); });
      if (!blob) return ext ? { bytes: bytes, ext: ext } : { bytes: null, ext: '' };
      if (ext && blob.size >= bytes.length) return { bytes: bytes, ext: ext };
      return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'jpg' };
    } catch (e) {
      return ext ? { bytes: bytes, ext: ext } : { bytes: null, ext: '' };
    } finally {
      if (bitmap && bitmap.close) bitmap.close();
    }
  }

  // --- iSpring «content interaction» (глоссарий): контент — base64 JSON в index.html ---
  function htmlText(h) {
    if (!h) return '';
    var doc = new DOMParser().parseFromString('<div id="r">' + h + '</div>', 'text/html');
    return (doc.getElementById('r').textContent || '').replace(/\s+/g, ' ').trim();
  }
  function interaction(src) {
    var m = src.match(/var\s+data\s*=\s*"([A-Za-z0-9+/=\s]+)"/);
    if (!m) return null;
    try {
      var raw = atob(m[1].replace(/\s+/g, ''));
      var bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return JSON.parse(UTF8.decode(bytes));
    } catch (e) { return null; }
  }
  // Блоки is[]: t — термин, c — определение. Пустое определение — заголовок раздела.
  function glossary(json) {
    var c = json && json.d && json.d.C, items = (c && c.is) || [], lines = [];
    var textOf = function (b) { return htmlText(b && b.a) || htmlText(b && b.h); };
    items.forEach(function (b) {
      var term = textOf(b.t), def = textOf(b.c);
      if (!term && !def) return;
      if (term) lines.push({ text: term, h: def ? 2 : 1 });
      if (def) lines.push({ text: def });
    });
    return lines;
  }

  async function slides(f, folder, files, title) {
    var get = async function (rel) {
      var r = await f(new URL(rel, folder).href, { credentials: 'include' });
      if (!r.ok) throw new Error(r.status + ' ' + rel);
      return { bytes: new Uint8Array(await r.arrayBuffer()), type: r.headers.get('content-type') || '' };
    };
    var sections = [], lost = 0;
    var slides_ = files.filter(function (n) { return /^data\/slide\d+\.js$/i.test(n); })
      .sort(function (a, b) { return parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10); });

    for (var i = 0; i < slides_.length; i++) {
      var src = UTF8.decode((await get(slides_[i])).bytes);
      var html = slideHtml(src);
      if (!html) continue;
      var doc = new DOMParser().parseFromString('<div id="r">' + html + '</div>', 'text/html');
      var root = doc.getElementById('r');
      var lines = blocksOf(root);
      for (var k = 0; k < lines.length; k++) {
        if (!lines[k].img) continue;
        try {
          // Пути картинок в слайде отсчитываются от корня пакета, а не от data/.
          var img = await get(new URL(lines[k].img, folder).href);
          var pic = await shrink(img.bytes, img.type);
          if (!pic.bytes) throw new Error('формат картинки не поддержан');
          lines[k].bytes = pic.bytes;
          lines[k].ext = pic.ext;
        } catch (e) { lines[k] = null; lost++; }
      }
      sections.push({ title: 'Слайд ' + (i + 1), lines: lines.filter(Boolean) });
    }

    // iSpring «content interaction» (глоссарий, тренажёр): текст не в слайдах, а base64 в index.html.
    // Проверяем до разбора html-страниц, иначе строка base64 попадёт в docx как «текст».
    if (!sections.length && files.some(function (n) { return /^index\.html?$/i.test(n); })) {
      try {
        var gl = glossary(interaction(UTF8.decode((await get('index.html')).bytes)));
        if (gl.length) sections.push({ title: '', lines: gl });
      } catch (e) {}
    }

    // Не iSpring (SCORM и прочее): берём текст из html-файлов пакета.
    if (!sections.length) {
      var pages = files.filter(function (n) { return /\.html?$/i.test(n); });
      for (var j = 0; j < pages.length; j++) {
        var html2 = UTF8.decode((await get(pages[j])).bytes);
        var d2 = new DOMParser().parseFromString(html2, 'text/html');
        var dir = new URL('.', new URL(pages[j], folder));
        var lines2 = blocksOf(d2.body);
        for (var m = 0; m < lines2.length; m++) {
          if (!lines2[m].img) continue;
          try {
            var img2 = await get(new URL(lines2[m].img, dir).href);
            var pic2 = await shrink(img2.bytes, img2.type);
            if (!pic2.bytes) throw new Error('формат картинки не поддержан');
            lines2[m].bytes = pic2.bytes;
            lines2[m].ext = pic2.ext;
          } catch (e) { lines2[m] = null; lost++; }
        }
        lines2 = lines2.filter(Boolean);
        if (lines2.filter(function (l) { return l.text; }).join(' ').length < 50) continue;
        sections.push({ title: pages[j], lines: lines2 });
      }
    }
    if (!sections.length) return null;
    var out = build(title, sections);
    out.lostImages = lost;
    return out;
  }

  // --- iSpring Space: публикация «longread» ---
  // Текст лежит посимвольно в блоках (c: [{t:'я'}]), картинки — в is: [{s, w, h}] относительно base.
  function longreadSections(json) {
    var pd = json.playerData || {};
    var blocks = [];
    function walk(cs) {
      if (!cs || !cs.o || !cs.B) return;
      cs.o.forEach(function (id) {
        var b = cs.B[id];
        if (!b) return;
        if (b.cs) walk(b.cs.b);
        if (b.is) b.is.forEach(function (im) { if (im.s) blocks.push({ path: im.s, w: im.w, h: im.h }); });
        if (b.c) {
          var text = b.c.map(function (ch) { return ch.t; }).join('').replace(/\u00a0/g, ' ');
          // Пункты списка в docx без numbering.xml отмечаем точкой, иначе сливаются с абзацами.
          if (text.trim()) blocks.push({ text: (b.t === 'li' ? '• ' : '') + text, h: b.v === 'h1' ? 1 : b.v === 'h2' ? 2 : 0 });
        }
      });
    }
    walk(pd.state && pd.state.c);
    return blocks;
  }

  async function longread(base, json, title) {
    var blocks = longreadSections(json);
    if (!blocks.length) return null;
    var lines = [], lost = 0;
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (b.text != null) { lines.push({ text: b.text, h: b.h }); continue; }
      try {
        var r = await fetch(new URL(b.path, base).href);
        if (!r.ok) { lost++; continue; }
        var bytes = new Uint8Array(await r.arrayBuffer());
        var pic = await shrink(bytes, sniff(bytes) || r.headers.get('content-type') || '');
        if (pic.bytes) lines.push({ bytes: pic.bytes, w: b.w || 0, h2: b.h || 0, ext: pic.ext });
        else lost++;
      } catch (e) { lost++; }
    }
    var out = build(title, [{ title: '', lines: lines }]);
    out.lostImages = lost;
    return out;
  }

  // --- SCORM-тест iSpring: вопросы + отмеченные ответы ---
  function sizeOf(bytes) {
    if (typeof createImageBitmap !== 'function') return Promise.resolve({ w: 0, h: 0 });
    return createImageBitmap(new Blob([bytes])).then(function (b) {
      var d = { w: b.width, h: b.height };
      b.close();
      return d;
    }, function () { return { w: 0, h: 0 }; });
  }

  async function quiz(f, data, title) {
    var qs = (data && data.questions) || [], lines = [], lost = 0;
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      lines.push({ text: (i + 1) + '. ' + q.text, h: 2 });
      if (q.image) {
        try {
          var r = await f(q.image);
          if (r.ok) {
            var bytes = new Uint8Array(await r.arrayBuffer());
            var dim = await sizeOf(bytes);
            var pic = await shrink(bytes, r.headers.get('content-type') || '');
            if (pic.bytes) lines.push({ bytes: pic.bytes, w: dim.w || 640, h2: dim.h || 480, ext: pic.ext });
            else lost++;
          } else lost++;
        } catch (e) { lost++; }
      }
      for (var k = 0; k < q.options.length; k++) {
        lines.push({ text: (q.options[k].right ? 'Верно → ' : '') + q.options[k].text });
      }
      if (!q.options.length) {
        for (var r = 0; r < q.right.length; r++) lines.push({ text: 'Верно → ' + q.right[r] });
      }
    }
    if (!lines.length) return null;
    var out = build(title, [{ title: '', lines: lines }]);
    out.lostImages = lost;
    return out;
  }

  global.DOCX = { build: build, slides: slides, longread: longread, quiz: quiz, zip: zip, esc: esc, b64: b64 };
})(typeof globalThis !== 'undefined' ? globalThis : this);
