// Кнопки на странице вопроса теста: копировать вопрос и сохранить все вопросы в PDF.
// Работает только с DOM/GET-запросами; ответы и переходы теста не трогает.
(function () {
  'use strict';
  if (globalThis.__dotExamUi) return;
  globalThis.__dotExamUi = true;

  var ST = {
    opt: 'margin:4px 0;padding:4px 6px;border-radius:3px;',
    optSel: 'margin:4px 0;padding:4px 6px;border-radius:3px;background:#fff3b0;font-weight:700;',
    mark: 'display:inline-block;min-width:1.4em;font-weight:700;',
    matchKey: 'font-weight:600;margin-top:3px;',
    filled: 'background:#fff3b0;font-weight:700;padding:0 3px;border-bottom:1px solid #b45309;',
    empty: 'color:#b91c1c;font-weight:700;',
    textRow: 'margin:4px 0;padding:4px 6px;',
    orderTitle: 'font-weight:700;margin-bottom:3px;',
    orderItem: 'padding:2px 0;',
    choices: 'margin-top:6px;font-size:0.92em;color:#334155;',
    choicesList: 'margin:3px 0 0 18px;padding:0;',
    choicesItem: 'margin:1px 0;'
  };

  var TOOL_CSS =
    '.dot-exam-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0;padding:0 20px;' +
    'font:13px/1.3 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#334155;text-align:left}' +
    '.dot-exam-btn{border:1px solid #0f766e;background:#0f766e;color:#fff;border-radius:4px;padding:6px 11px;' +
    'font:inherit;line-height:1.2;cursor:pointer}' +
    '.dot-exam-btn:hover{background:#115e59}' +
    '.dot-exam-btn:disabled{opacity:.55;cursor:default}' +
    '.dot-exam-btn.dot-exam-pdf{background:#fff;color:#0f766e}' +
    '.dot-exam-btn.dot-exam-pdf:hover{background:#e6fffb}' +
    '.dot-exam-status{color:#475569;font-size:12px}' +
    '.dot-exam-status.err{color:#b91c1c}';

  var REPORT_CSS =
    '.dot-report-body{margin:0;padding:24px;background:#eef1f4;color:#111;' +
    'font:13pt/1.45 Arial,"Segoe UI",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '.dot-report-body *{box-sizing:border-box}' +
    '.dot-report-page{max-width:820px;margin:0 auto;background:#fff;padding:28px 32px;' +
    'box-shadow:0 2px 12px rgba(0,0,0,.12);-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '.dot-report-page h1{font-size:20pt;margin:0 0 5px}' +
    '.dot-report-meta{color:#666;font-size:10.5pt;margin-bottom:18px}' +
    '.dot-report-q{padding:12px 0 14px;border-bottom:1px solid #d9dde2}' +
    '.dot-report-q:last-child{border-bottom:0}' +
    '.dot-report-num{font-weight:700;color:#245e58;margin-bottom:6px;font-size:11pt}' +
    '.dot-report-text p{margin:6px 0}' +
    '.dot-report-text img,.dot-opt img,.dot-match img,.dot-text-row img{max-width:100%;height:auto;max-height:360px}' +
    '.dot-report-ans{margin-top:8px}' +
    '.dot-opt{padding:4px 7px;margin:3px 0;border-radius:3px}' +
    '.dot-opt.dot-sel,.dot-match-val.dot-sel{background:#fff3b0 !important;font-weight:700}' +
    '.dot-opt-text p,.dot-opt-text div,.dot-match-key p,.dot-match-key div,.dot-match-val p,.dot-match-val div,' +
    '.dot-text-row p,.dot-text-row div,.dot-order-item p,.dot-order-item div{display:inline;margin:0}' +
    '.dot-match{padding:4px 0}' +
    '.dot-match-key{font-weight:600}' +
    '.dot-match-val{padding:3px 6px;margin:2px 0 4px 16px;border-radius:3px}' +
    '.dot-text-row{padding:5px 8px;margin:4px 0}' +
    '.dot-filled{background:#fff3b0;font-weight:700;padding:0 2px}' +
    '.dot-choices{margin-top:5px;font-size:10.5pt;color:#334155}' +
    '.dot-choices ul{margin:3px 0 0 18px;padding:0}' +
    '.dot-choices img{max-width:240px;max-height:180px}' +
    '@media print{.dot-report-body{margin:0 !important;padding:0 !important;background:#fff !important}' +
    '.dot-report-page{max-width:none !important;margin:0 !important;padding:0 !important;box-shadow:none !important}' +
    '.no-print{display:none !important}' +
    '.dot-report-q{break-inside:avoid;page-break-inside:avoid}' +
    '@page{size:A4;margin:12mm 11mm}}';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function absoluteUrl(src, base) {
    try { return new URL(String(src || ''), base || location.href).href; } catch (e) { return String(src || ''); }
  }

  function cleanText(html) {
    var d = document.createElement('div');
    d.innerHTML = String(html == null ? '' : html);
    return String(d.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function cleanElement(root, base) {
    Array.prototype.forEach.call(root.querySelectorAll('script,style,iframe,object,embed,link,meta,noscript,form,button,input,select,textarea'), function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    Array.prototype.forEach.call(root.querySelectorAll('*'), function (el) {
      var tag = el.tagName.toUpperCase();
      Array.prototype.slice.call(el.attributes).forEach(function (a) {
        var name = a.name.toLowerCase();
        if (/^on/.test(name) || name === 'srcdoc' || name === 'contenteditable') {
          el.removeAttribute(a.name);
        } else if (name === 'srcset') {
          el.removeAttribute(a.name);
        } else if (name === 'href' && tag === 'A') {
          var href = absoluteUrl(a.value, base);
          if (/^(https?:|mailto:)/i.test(href)) el.setAttribute(a.name, href);
          else el.removeAttribute(a.name);
        } else if ((name === 'src' || name === 'data-src') && tag === 'IMG') {
          if (name === 'src') el.setAttribute('src', absoluteUrl(a.value, base));
        }
      });
      if (tag === 'IMG') {
        var s = el.getAttribute('src') || el.getAttribute('data-src');
        if (s) {
          var abs = absoluteUrl(s, base);
          if (/^(https?:|data:image\/)/i.test(abs)) el.setAttribute('src', abs);
          else el.removeAttribute('src');
        }
        var style = el.getAttribute('style') || '';
        if (!/max-width/i.test(style)) el.setAttribute('style', style + ';max-width:100%;height:auto;');
      }
    });
    return root.innerHTML;
  }

  function findLabel(root, id) {
    var labels = root.querySelectorAll('label[for]');
    for (var i = 0; i < labels.length; i++) {
      if (labels[i].getAttribute('for') === id) return labels[i];
    }
    return null;
  }

  function isMeaningful(html) {
    return !!(cleanText(html) || /<img\b/i.test(String(html || '')));
  }

  // HTML пункта без кнопок-стрелок и прочих элементов управления.
  function itemHtmlWithoutControls(node, base) {
    var clone = node.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll('button,a,input,select,textarea,script,style,.ctrl,[class*="move"],[class*="arrow"],[class*="drag"],[class*="handle"]'), function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    return cleanNodeHtml(clone, base);
  }

  function cleanNodeHtml(node, base) {
    if (!node) return '';
    var host = document.createElement('div');
    host.innerHTML = node.innerHTML;
    return cleanElement(host, base);
  }

  function cleanHtmlString(html, base) {
    var host = document.createElement('div');
    host.innerHTML = String(html == null ? '' : html);
    return cleanElement(host, base);
  }

  function visibleInputs(root) {
    return Array.prototype.filter.call(root.querySelectorAll('input,textarea'), function (el) {
      if (el.tagName === 'TEXTAREA') return true;
      var t = (el.getAttribute('type') || 'text').toLowerCase();
      return ['text', 'search', 'email', 'number', 'tel', 'url'].indexOf(t) >= 0;
    });
  }

  // Запоминает исходное состояние select до действий пользователя: у вопроса на соответствие
  // список без «выберите» браузер сам показывает первым пунктом, и это не выбранный ответ.
  function rememberSelectState(root) {
    Array.prototype.forEach.call(root.querySelectorAll('select'), function (sel) {
      if (typeof sel.__dotInitIdx === 'number') return;
      sel.__dotInitIdx = sel.selectedIndex;
      sel.__dotHadSel = sel.selectedIndex > 0 || Array.prototype.some.call(sel.options || [], function (o) {
        return !!(o.hasAttribute && o.hasAttribute('selected'));
      });
      sel.addEventListener('change', function () { sel.__dotTouched = true; });
    });
  }

  function genericFields(fields, base) {
    var clone = fields.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll('script,style,.select2-container,.select2-dropdown,button'), function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    var orig = fields.querySelectorAll('input,select,textarea');
    var cl = clone.querySelectorAll('input,select,textarea');
    Array.prototype.forEach.call(orig, function (o, i) {
      var c = cl[i];
      if (!c || !c.parentNode) return;
      var type = (c.getAttribute('type') || '').toLowerCase();
      if (c.tagName === 'INPUT' && ['hidden', 'submit', 'button', 'reset', 'image', 'file'].indexOf(type) >= 0) {
        c.parentNode.removeChild(c);
        return;
      }
      var span = document.createElement('span');
      span.className = 'dot-filled';
      if (c.tagName === 'SELECT') {
        var opt = o.options && o.selectedIndex >= 0 ? o.options[o.selectedIndex] : null;
        var raw = opt ? String(opt.value != null ? opt.value : '') : '';
        var txt = opt ? String(opt.textContent || '') : '';
        var has = !!(opt && (raw.trim() || txt.trim()));
        span.className += has ? ' dot-sel' : '';
        span.setAttribute('style', has ? ST.filled : ST.empty);
        span.innerHTML = has ? (/<[a-z][\s\S]*>/i.test(raw) ? cleanHtmlString(raw, base) : esc(txt || raw)) : '—';
      } else if (type === 'radio' || type === 'checkbox') {
        var on = !!o.checked;
        span.className += on ? ' dot-sel' : '';
        span.setAttribute('style', on ? ST.optSel : ST.opt);
        span.textContent = type === 'checkbox' ? (on ? '✓' : '☐') : (on ? '●' : '○');
      } else {
        var v = String(o.value == null ? '' : o.value).trim();
        span.className += v ? ' dot-sel' : '';
        span.setAttribute('style', v ? ST.filled : ST.empty);
        span.textContent = v ? '✓ ' + v : '—';
      }
      c.parentNode.replaceChild(span, c);
    });
    return cleanNodeHtml(clone, base);
  }

  function choiceOptionHtml(inp, scope, base) {
    var label = inp.closest ? inp.closest('label') : null;
    if (!label && inp.id) label = findLabel(scope, inp.id);
    var html = label ? cleanNodeHtml(label, base) : '';
    if (isMeaningful(html)) return html;
    var row = inp.closest ? inp.closest('tr') : null;
    var td = row ? row.querySelector('.txt') : null;
    if (td) {
      html = cleanNodeHtml(td, base);
      if (isMeaningful(html)) return html;
    }
    var p = inp.parentNode;
    if (p) {
      var cl = p.cloneNode(true);
      Array.prototype.forEach.call(cl.querySelectorAll('input,select,textarea,button,script,style'), function (n) {
        if (n.parentNode) n.parentNode.removeChild(n);
      });
      html = cleanNodeHtml(cl, base);
      if (isMeaningful(html)) return html;
    }
    return '';
  }

  function selectOptionHtml(opt, base) {
    var raw = opt ? String(opt.value != null ? opt.value : '') : '';
    var txt = opt ? String(opt.textContent || '') : '';
    var candidate = raw.trim() ? raw : txt;
    if (!candidate.trim()) return '';
    return /<[a-z][\s\S]*>/i.test(candidate) ? cleanHtmlString(candidate, base) : esc(candidate);
  }

  // Разбирает страницу вопроса в переносимый HTML. Сигнатура: (doc, baseUrl).
  function extractQuestion(doc, base) {
    base = base || location.href;
    var form = doc.querySelector('form[name="t-form"]') || doc;
    function field(name) {
      var el = form.querySelector('input[name="' + name + '"]');
      return el ? String(el.value == null ? '' : el.value) : '';
    }
    var qEl = form.querySelector('.questionText') || doc.querySelector('.questionText');
    var fEl = form.querySelector('.question-fields') || doc.querySelector('.question-fields');
    var q = {
      num: field('qnumber'), total: field('QCount'), id: field('idQuestion'), access: field('idAccess'), type: field('idType'),
      questionHtml: qEl ? cleanNodeHtml(qEl, base) : '', answersHtml: ''
    };
    if (!fEl) return q;

    var liveDoc = typeof document !== 'undefined' && doc === document;
    var out = [];
    var rows = Array.prototype.slice.call(fEl.querySelectorAll('tr'));
    var choices = Array.prototype.slice.call(fEl.querySelectorAll('input[type="radio"],input[type="checkbox"]'));
    var selects = Array.prototype.slice.call(fEl.querySelectorAll('select'));
    var texts = visibleInputs(fEl);

    if (choices.length) {
      choices.forEach(function (inp) {
        var optHtml = choiceOptionHtml(inp, fEl, base);
        if (!optHtml) optHtml = esc(inp.getAttribute('aria-label') || inp.getAttribute('title') || String(inp.value || ''));
        var chosen = !!inp.checked;
        var isCheck = (inp.getAttribute('type') || '').toLowerCase() === 'checkbox';
        var mark = isCheck ? (chosen ? '✓' : '☐') : (chosen ? '●' : '○');
        out.push('<div class="dot-opt' + (chosen ? ' dot-sel' : '') + '" style="' + (chosen ? ST.optSel : ST.opt) + '">' +
          '<span class="dot-mark" style="' + ST.mark + '">' + mark + '</span> ' +
          '<span class="dot-opt-text">' + optHtml + '</span></div>');
      });
    }

    var selectChoices = [], seenChoices = {};
    if (selects.length) {
      var selectGroups = [];
      selects.forEach(function (sel) {
        var row = sel.closest ? sel.closest('tr') : null;
        var group = null;
        for (var i = 0; i < selectGroups.length; i++) {
          if (row && selectGroups[i].row === row) { group = selectGroups[i]; break; }
        }
        if (!group) { group = { row: row, sels: [], html: '' }; selectGroups.push(group); }
        group.sels.push(sel);
      });
      selectGroups.forEach(function (group) {
        var itemHtml = '';
        if (group.row) {
          Array.prototype.forEach.call(group.row.querySelectorAll('.txt'), function (td) {
            itemHtml += cleanNodeHtml(td, base);
          });
          if (!isMeaningful(itemHtml)) itemHtml = '';
        }
        if (!itemHtml && group.sels[0]) {
          var prev = group.sels[0].previousElementSibling;
          while (prev) {
            var h = cleanNodeHtml(prev, base);
            if (isMeaningful(h)) { itemHtml = h; break; }
            prev = prev.previousElementSibling;
          }
        }
        if (!itemHtml) itemHtml = '—';
        group.sels.forEach(function (sel) {
          var opt = null;
          if (liveDoc) {
            var opts = Array.prototype.slice.call(sel.options || []);
            var hasAttr = opts.some(function (o) { return !!(o.hasAttribute && o.hasAttribute('selected')); });
            var hadSel = typeof sel.__dotHadSel === 'boolean' ? sel.__dotHadSel : hasAttr;
            var initIdx = typeof sel.__dotInitIdx === 'number' ? sel.__dotInitIdx : (hasAttr ? sel.selectedIndex : 0);
            var chosen = sel.selectedIndex >= 0 && (hadSel || !!sel.__dotTouched || sel.selectedIndex !== initIdx);
            if (chosen) opt = sel.options[sel.selectedIndex];
          } else {
            opt = sel.querySelector ? sel.querySelector('option[selected]') : null;
          }
          var hasVal = !!(opt && (String(opt.value || '').trim() || String(opt.textContent || '').trim()));
          var rich = hasVal ? selectOptionHtml(opt, base) : '';
          if (!rich) hasVal = false;
          out.push('<div class="dot-match" style="' + ST.opt + '">' +
            '<div class="dot-match-key" style="' + ST.matchKey + '">' + itemHtml + '</div>' +
            '<div class="dot-match-val' + (hasVal ? ' dot-sel' : '') + '" style="' + (hasVal ? ST.optSel : ST.opt) + '">' +
            '<span class="dot-mark" style="' + ST.mark + '">' + (hasVal ? '✓' : '—') + '</span> ' +
            '<span>' + (hasVal ? rich : 'не выбрано') + '</span></div></div>');
          Array.prototype.forEach.call(sel.options || [], function (o) {
            var raw = String(o.getAttribute('value') != null ? o.getAttribute('value') : o.textContent || '');
            var chHtml = /<[a-z][\s\S]*>/i.test(raw) ? cleanHtmlString(raw, base) : esc(raw);
            var key = raw.replace(/\s+/g, ' ').trim();
            if (isMeaningful(chHtml) && key && !seenChoices[key]) {
              seenChoices[key] = 1;
              selectChoices.push(chHtml);
            }
          });
        });
      });
    }

    if (texts.length) {
      var textRows = [];
      var looseTexts = [];
      texts.forEach(function (inp) {
        var row = inp.closest ? inp.closest('tr') : null;
        if (row && fEl.contains(row)) {
          if (textRows.indexOf(row) < 0) textRows.push(row);
        } else {
          looseTexts.push(inp);
        }
      });
      textRows.forEach(function (row) {
        var clone = row.cloneNode(true);
        Array.prototype.forEach.call(clone.querySelectorAll('script,style,.select2-container,.select2-dropdown,button'), function (n) {
          if (n.parentNode) n.parentNode.removeChild(n);
        });
        Array.prototype.forEach.call(clone.querySelectorAll('input[type="hidden"],input[type="submit"],input[type="button"],input[type="reset"]'), function (n) {
          if (n.parentNode) n.parentNode.removeChild(n);
        });
        var origTexts = visibleInputs(row);
        var cloneTexts = visibleInputs(clone);
        cloneTexts.forEach(function (cc, idx) {
          var oc = origTexts[idx];
          var v = oc ? String(oc.value == null ? '' : oc.value).trim() : '';
          var span = document.createElement('span');
          span.className = 'dot-filled' + (v ? ' dot-sel' : '');
          span.setAttribute('style', v ? ST.filled : ST.empty);
          span.textContent = v ? '✓ ' + v : '—';
          if (cc.parentNode) cc.parentNode.replaceChild(span, cc);
        });
        var cloneTxt = clone.querySelectorAll('.txt');
        var rowHtml = '';
        if (cloneTxt.length) Array.prototype.forEach.call(cloneTxt, function (td) { rowHtml += cleanNodeHtml(td, base); });
        else rowHtml = cleanNodeHtml(clone, base);
        if (!isMeaningful(rowHtml)) return;
        out.push('<div class="dot-text-row" style="' + ST.textRow + '">' + rowHtml + '</div>');
      });
      looseTexts.forEach(function (inp) {
        var v = String(inp.value == null ? '' : inp.value).trim();
        var span = '<span class="dot-filled' + (v ? ' dot-sel' : '') + '" style="' + (v ? ST.filled : ST.empty) + '">' +
          (v ? '✓ ' + esc(v) : '—') + '</span>';
        out.push('<div class="dot-text-row" style="' + ST.textRow + '">' + span + '</div>');
      });
    }

    // Без видимых контролов это «упорядочить» или нестандартный тип: сохраняем порядок строк/пунктов.
    if (!out.length) {
      var items = [];
      if (rows.length > 1) {
        rows.forEach(function (row) {
          var html = '';
          var txtCells = row.querySelectorAll('.txt');
          if (txtCells.length) {
            Array.prototype.forEach.call(txtCells, function (td) { html += itemHtmlWithoutControls(td, base); });
          } else {
            Array.prototype.forEach.call(row.querySelectorAll('td'), function (td) {
              if (/(^|\s)ctrl(\s|$)/.test(td.className)) return;
              html += itemHtmlWithoutControls(td, base);
            });
          }
          if (isMeaningful(html)) items.push(html);
        });
      }
      if (items.length < 2) {
        var lis = fEl.querySelectorAll('li');
        if (lis.length > 1) {
          items = [];
          Array.prototype.forEach.call(lis, function (li) {
            var h = itemHtmlWithoutControls(li, base);
            if (isMeaningful(h)) items.push(h);
          });
        }
      }
      if (items.length < 2) {
        var cand = fEl.querySelectorAll('[draggable="true"],.sortable-item,.sort-item,.order-item,.drag-item');
        if (cand.length > 1) {
          items = [];
          Array.prototype.forEach.call(cand, function (el) {
            var h = itemHtmlWithoutControls(el, base);
            if (isMeaningful(h)) items.push(h);
          });
        }
      }
      if (items.length > 1) {
        out.push('<div class="dot-order" style="' + ST.opt + '"><div class="dot-order-title" style="' + ST.orderTitle + '">Порядок:</div>' +
          items.map(function (h, i) {
            return '<div class="dot-order-item" style="' + ST.orderItem + '"><span class="dot-order-num" style="' + ST.mark + '">' + (i + 1) + '.</span> <span>' + h + '</span></div>';
          }).join('') + '</div>');
      }
    }

    if (!out.length) out.push('<div class="dot-fields" style="' + ST.opt + '">' + genericFields(fEl, base) + '</div>');
    if (selectChoices.length) {
      out.push('<div class="dot-choices" style="' + ST.choices + '"><b>Варианты ответа:</b><ul style="' + ST.choicesList + '">' +
        selectChoices.map(function (h) { return '<li style="' + ST.choicesItem + '">' + h + '</li>'; }).join('') + '</ul></div>');
    }
    q.answersHtml = out.join('');
    return q;
  }

  function htmlToText(html) {
    var doc = new DOMParser().parseFromString('<body>' + String(html == null ? '' : html) + '</body>', 'text/html');
    var s = '';
    function ensureNl(n) {
      s = s.replace(/[ \t]+$/, '');
      var have = 0;
      for (var i = s.length - 1; i >= 0 && s[i] === '\n'; i--) have++;
      while (have < n) { s += '\n'; have++; }
    }
    function emit(t) {
      t = String(t == null ? '' : t).replace(/\s+/g, ' ');
      if (!t) return;
      if (!s || /\n$/.test(s) || / $/.test(s)) t = t.replace(/^ +/, '');
      if (t) s += t;
    }
    function hasCls(node, name) {
      return (' ' + String(node.className || '') + ' ').indexOf(' ' + name + ' ') >= 0;
    }
    function walk(node, inline) {
      if (node.nodeType === 3) { emit(node.nodeValue); return; }
      if (node.nodeType !== 1) return;
      var tag = node.tagName.toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
      var cls = ' ' + String(node.className || '') + ' ';
      if (tag === 'IMG') { emit('[картинка]'); return; }
      if (hasCls(node, 'dot-mark') || hasCls(node, 'dot-order-num')) {
        for (var m = node.firstChild; m; m = m.nextSibling) walk(m, true);
        emit(' ');
        return;
      }
      if (inline) {
        var inBlock = /^(P|DIV|BR|LI|UL|OL|TR|TABLE|TBODY|SECTION|ARTICLE|H[1-6])$/.test(tag);
        if (inBlock) emit(' ');
        for (var ic = node.firstChild; ic; ic = ic.nextSibling) walk(ic, true);
        if (inBlock) emit(' ');
        return;
      }
      var inlineHost = hasCls(node, 'dot-opt-text') || hasCls(node, 'dot-match-key') ||
        hasCls(node, 'dot-match-val') || hasCls(node, 'dot-text-row') || hasCls(node, 'dot-order-item');
      if (inlineHost) {
        var blockHost = !hasCls(node, 'dot-opt-text') && /^(DIV|P)$/.test(tag);
        if (blockHost) ensureNl(1);
        for (var hc = node.firstChild; hc; hc = hc.nextSibling) walk(hc, true);
        if (blockHost) ensureNl(1);
        return;
      }
      if (tag === 'BR') { ensureNl(1); return; }
      if (tag === 'LI') {
        ensureNl(1);
        emit('- ');
        for (var lc = node.firstChild; lc; lc = lc.nextSibling) walk(lc, true);
        ensureNl(1);
        return;
      }
      if (hasCls(node, 'dot-copy-head') || hasCls(node, 'dot-copy-question')) {
        ensureNl(1);
        for (var cc = node.firstChild; cc; cc = cc.nextSibling) walk(cc, false);
        ensureNl(2);
        return;
      }
      if (hasCls(node, 'dot-choices')) ensureNl(2);
      else if (/^(P|DIV|SECTION|ARTICLE|H[1-6]|UL|OL|TABLE|TBODY|TR|BLOCKQUOTE)$/.test(tag)) {
        ensureNl(/^P$/.test(tag) ? 2 : 1);
      }
      if (tag === 'TD' || tag === 'TH') {
        for (var dc = node.firstChild; dc; dc = dc.nextSibling) walk(dc, false);
        emit(' ');
        return;
      }
      for (var c = node.firstChild; c; c = c.nextSibling) walk(c, false);
      if (hasCls(node, 'dot-choices')) ensureNl(1);
      else if (/^(P|DIV|SECTION|ARTICLE|H[1-6]|UL|OL|TABLE|TBODY|TR|BLOCKQUOTE)$/.test(tag)) {
        ensureNl(/^P$/.test(tag) ? 2 : 1);
      }
    }
    for (var c = doc.body.firstChild; c; c = c.nextSibling) walk(c, false);
    return s.replace(/\r/g, '').split('\n')
      .map(function (l) { return l.replace(/[ \t\u00a0]+/g, ' ').trim(); })
      .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function decodeBytes(buf, contentType) {
    var bytes = new Uint8Array(buf);
    var head = '';
    for (var i = 0; i < Math.min(bytes.length, 2048); i++) head += String.fromCharCode(bytes[i]);
    var m = String(contentType || '').match(/charset=([^;\s]+)/i) || head.match(/charset=['"]?([\w-]+)/i);
    var enc = m ? m[1] : 'windows-1251';
    try { return new TextDecoder(enc).decode(bytes); } catch (e) { return new TextDecoder('windows-1251').decode(bytes); }
  }

  async function fetchText(url) {
    var r = await fetch(url, { credentials: 'include', cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return decodeBytes(await r.arrayBuffer(), r.headers.get('content-type') || '');
  }

  async function loadAllQuestions(idAccess, onProgress) {
    var base = location.href;
    if (!idAccess) return [extractQuestion(document, base)];
    var listUrl = new URL('viewLast.asp?idAccess=' + encodeURIComponent(idAccess), base).href;
    var html = await fetchText(listUrl);
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var links = [], seen = {};
    Array.prototype.forEach.call(doc.querySelectorAll('a[href]'), function (a) {
      var href = a.getAttribute('href') || '';
      if (!/question\.asp/i.test(href)) return;
      var abs = new URL(href, listUrl).href;
      if (!/[?&]idQuestion=/i.test(abs) || seen[abs]) return;
      seen[abs] = 1;
      links.push(abs);
    });
    if (!links.length) throw new Error('не удалось получить список вопросов');
    var out = new Array(links.length), next = 0, done = 0;
    async function worker() {
      while (next < links.length) {
        var idx = next++;
        try {
          var t = await fetchText(links[idx]);
          var d = new DOMParser().parseFromString(t, 'text/html');
          if (!d.querySelector('form[name="t-form"]') && !d.querySelector('.questionText')) throw new Error('страница вопроса не распознана');
          out[idx] = extractQuestion(d, links[idx]);
        } catch (e) {
          out[idx] = { num: String(idx + 1), total: String(links.length), questionHtml: '', answersHtml: '', error: String(e && e.message || e) };
        }
        done++;
        if (onProgress) onProgress(done, links.length);
      }
    }
    var workers = [];
    for (var i = 0; i < 4; i++) workers.push(worker());
    await Promise.all(workers);
    return out;
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result)); };
      fr.onerror = function () { reject(new Error('не прочитал картинку')); };
      fr.readAsDataURL(blob);
    });
  }

  async function inlineImages(root) {
    var imgs = Array.prototype.slice.call(root.querySelectorAll('img[src]'));
    await Promise.all(imgs.map(async function (img) {
      var src = img.getAttribute('src');
      if (!src || /^data:/i.test(src)) return;
      var abs;
      try { abs = new URL(src, location.href).href; } catch (e) { return; }
      try {
        var r = await fetch(abs, { credentials: 'include' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var b = await r.blob();
        if (b.size > 12 * 1024 * 1024) throw new Error('картинка слишком большая');
        img.setAttribute('src', await blobToDataUrl(b));
        img.removeAttribute('srcset');
      } catch (e) {
        try { img.setAttribute('src', abs); } catch (e2) {}
      }
    }));
  }

  function buildCopyHtml(q) {
    var head = 'Вопрос ' + (q.num || '?') + (q.total ? ' из ' + q.total : '');
    return '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.45;color:#111">' +
      '<div class="dot-copy-head" style="font-weight:700;margin:0 0 6px">' + esc(head) + '</div>' +
      '<div class="dot-copy-question" style="margin:0 0 8px">' + (q.questionHtml || '') + '</div>' +
      (q.answersHtml ? '<div class="dot-copy-answers">' + q.answersHtml + '</div>' : '') + '</div>';
  }

  function buildReportInner(questions) {
    var total = questions.length;
    var date;
    try { date = new Date().toLocaleString('ru-RU'); } catch (e) { date = new Date().toString(); }
    var sections = questions.map(function (q, idx) {
      var n = q.num || String(idx + 1);
      var tot = q.total || String(total);
      var head = 'Вопрос ' + n + (tot ? ' из ' + tot : '');
      var body = q.questionHtml || '';
      var ans = q.answersHtml || '';
      if (q.error) {
        body = '<div style="color:#b91c1c">Не удалось загрузить вопрос: ' + esc(q.error) + '</div>';
        ans = '';
      }
      return '<section class="dot-report-q">' +
        '<div class="dot-report-num">' + esc(head) + '</div>' +
        '<div class="dot-report-text">' + body + '</div>' +
        (ans ? '<div class="dot-report-ans">' + ans + '</div>' : '') +
        '</section>';
    }).join('');
    return '<div class="dot-report-page">' +
      '<h1>Вопросы теста</h1>' +
      '<div class="dot-report-meta">Вопросов: ' + total + ' · ' + esc(date) + '</div>' +
      sections + '</div>';
  }

  function waitImages(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var imgs = Array.prototype.slice.call(scope.querySelectorAll('img'));
    return Promise.all(imgs.map(function (img) {
      if (img.complete) return Promise.resolve();
      return new Promise(function (resolve) {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
        setTimeout(resolve, 1500);
      });
    }));
  }

  async function copyRich(html, text) {
    if (navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof ClipboardItem === 'function') {
      try {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' })
        })]);
        return;
      } catch (e) { /* ниже запасной способ */ }
    }
    var host = document.createElement('div');
    host.contentEditable = 'true';
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:400px;max-height:100px;overflow:hidden;opacity:0;';
    host.innerHTML = html;
    document.body.appendChild(host);
    var range = document.createRange();
    range.selectNodeContents(host);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    try { sel.removeAllRanges(); } catch (e) {}
    if (host.parentNode) host.parentNode.removeChild(host);
    if (!ok) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      throw new Error('буфер обмена недоступен');
    }
  }

  function cleanupInPageReport() {
    var old = document.getElementById('dot-exam-report');
    if (old) old.remove();
    var oldStyle = document.getElementById('dot-exam-print-style');
    if (oldStyle) oldStyle.remove();
    document.body.classList.remove('dot-exam-printing');
  }

  function showInPageReport(inner) {
    cleanupInPageReport();
    var style = document.createElement('style');
    style.id = 'dot-exam-print-style';
    style.textContent = REPORT_CSS + '\n' +
      '#dot-exam-report{display:none !important}' +
      '@media print{html,body{height:auto !important;overflow:visible !important;background:#fff !important;margin:0 !important;padding:0 !important;visibility:visible !important}' +
      'body.dot-exam-printing>*:not(#dot-exam-report){display:none !important}' +
      'body.dot-exam-printing #dot-exam-report{display:block !important;position:static !important;padding:0 !important;margin:0 !important;background:#fff !important}}';
    document.head.appendChild(style);
    var host = document.createElement('div');
    host.id = 'dot-exam-report';
    host.className = 'dot-report-body';
    host.innerHTML = inner;
    document.body.appendChild(host);
    document.body.classList.add('dot-exam-printing');
    var done = function () {
      window.removeEventListener('afterprint', done);
      cleanupInPageReport();
    };
    window.addEventListener('afterprint', done);
    return host;
  }

  function setStatus(el, text, err) {
    el.textContent = text || '';
    el.className = 'dot-exam-status' + (err ? ' err' : '');
  }

  // В буфере обмена нет наших CSS-правил, поэтому абзацы внутри вариантов делаем строчными инлайном.
  function flattenOptionBlocks(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.dot-opt-text p,.dot-opt-text div,.dot-match-key p,.dot-match-key div,.dot-match-val p,.dot-match-val div,.dot-text-row p,.dot-text-row div,.dot-order-item p,.dot-order-item div'), function (el) {
      el.style.display = 'inline';
      el.style.margin = '0';
    });
  }

  async function doCopy(btn, status) {
    btn.disabled = true;
    setStatus(status, 'Копирую…', false);
    try {
      var q = extractQuestion(document, location.href);
      var html = buildCopyHtml(q);
      var plain = htmlToText(html);
      var host = document.createElement('div');
      host.innerHTML = html;
      flattenOptionBlocks(host);
      await inlineImages(host);
      html = host.innerHTML;
      await copyRich(html, plain);
      setStatus(status, 'Скопировано', false);
      setTimeout(function () { if (status.textContent === 'Скопировано') setStatus(status, '', false); }, 1800);
    } catch (e) {
      setStatus(status, 'Ошибка: ' + (e && e.message || e), true);
    } finally {
      btn.disabled = false;
    }
  }

  var pdfBusy = false;
  async function doPdf(btn, status) {
    if (pdfBusy) return;
    pdfBusy = true;
    btn.disabled = true;
    setStatus(status, 'Собираю вопросы…', false);
    try {
      var form = document.querySelector('form[name="t-form"]') || document;
      var ia = form.querySelector('input[name="idAccess"]');
      var idAccess = ia ? String(ia.value || '') : '';
      var live = extractQuestion(document, location.href);
      var qs = await loadAllQuestions(idAccess, function (done, total) {
        setStatus(status, 'Собираю вопросы… ' + done + ' из ' + total, false);
      });
      if (idAccess) {
        var replaced = false;
        qs = qs.map(function (item) {
          if (!item.error && ((live.id && item.id === live.id) || (!live.id && item.num === live.num))) {
            replaced = true;
            return live;
          }
          return item;
        });
        if (!replaced) {
          var pos = parseInt(live.num, 10) - 1;
          if (pos >= 0 && pos < qs.length) qs[pos] = live;
          else qs.push(live);
        }
      }
      var holder = document.createElement('div');
      holder.innerHTML = buildReportInner(qs);
      await inlineImages(holder);
      var host = showInPageReport(holder.innerHTML);
      await waitImages(host);
      setStatus(status, 'Готово: в диалоге печати выберите «Сохранить в PDF».', false);
      try {
        window.print();
      } catch (e) {
        cleanupInPageReport();
        throw e;
      }
    } catch (e) {
      setStatus(status, 'Ошибка: ' + (e && e.message || e), true);
    } finally {
      pdfBusy = false;
      btn.disabled = false;
    }
  }

  function inject() {
    if (document.getElementById('dot-exam-tools')) return;
    var form = document.querySelector('form[name="t-form"]');
    if (!form) return;
    var qEl = form.querySelector('.questionText');
    if (!qEl || !form.querySelector('.question-fields')) return;
    rememberSelectState(form);

    var style = document.createElement('style');
    style.id = 'dot-exam-tools-style';
    style.textContent = TOOL_CSS;
    document.head.appendChild(style);

    var bar = document.createElement('div');
    bar.id = 'dot-exam-tools';
    bar.className = 'dot-exam-tools no-print';
    bar.innerHTML = '<button type="button" class="dot-exam-btn dot-exam-copy" title="Скопировать вопрос с вариантами и отмеченным ответом">Копировать вопрос</button>' +
      '<button type="button" class="dot-exam-btn dot-exam-pdf" title="Собрать все вопросы теста и открыть печать в PDF">Все вопросы в PDF</button>' +
      '<span class="dot-exam-status" role="status" aria-live="polite"></span>';
    qEl.parentNode.insertBefore(bar, qEl);
    var copyBtn = bar.querySelector('.dot-exam-copy');
    var pdfBtn = bar.querySelector('.dot-exam-pdf');
    var status = bar.querySelector('.dot-exam-status');
    copyBtn.addEventListener('click', function (e) { e.preventDefault(); doCopy(copyBtn, status); });
    pdfBtn.addEventListener('click', function (e) { e.preventDefault(); doPdf(pdfBtn, status); });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject, { once: true });
    else inject();
  }

  globalThis.DOT_EXAM = {
    extractQuestion: extractQuestion,
    htmlToText: htmlToText,
    buildCopyHtml: buildCopyHtml,
    buildReportInner: buildReportInner,
    loadAllQuestions: loadAllQuestions,
    inlineImages: inlineImages,
    showInPageReport: showInPageReport,
    decodeBytes: decodeBytes
  };
})();
