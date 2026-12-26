// Проверка собранного .docx без Word: разбираем zip (store) и сверяем части документа.
// Запуск: node tools/check-docx.cjs tools/instructions.docx
const fs = require('fs');

function unzip(buf) {
  const files = {}, eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('нет EOCD — это не zip');
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8);
    if (method !== 0) throw new Error('ожидался store, а не deflate');
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26), extraLen = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 30, p + 30 + nameLen);
    const start = p + 30 + nameLen + extraLen;
    files[name] = buf.subarray(start, start + size);
    p = start + size;
    if (files[name].length !== size) throw new Error('обрезан ' + name);
  }
  return files;
}

module.exports = { unzip };

if (require.main === module) {
  const files = unzip(fs.readFileSync(process.argv[2] || 'tools/instructions.docx'));
  const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };

  ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels']
    .forEach((n) => { if (!files[n]) fail('нет части ' + n); });

  const doc = files['word/document.xml'].toString('utf8');
  const rels = files['word/_rels/document.xml.rels'].toString('utf8');
  const embeds = [...doc.matchAll(/r:embed="([^"]+)"/g)].map((m) => m[1]);
  const relIds = [];
  for (const m of rels.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) relIds.push([m[1], m[2]]);

  embeds.forEach((id) => { if (!relIds.some((r) => r[0] === id)) fail('картинка ' + id + ' без связи'); });
  relIds.forEach(([, target]) => { if (!files['word/' + target]) fail('нет файла ' + target); });

  const texts = [...doc.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]);
  const chars = texts.join('').length;
  if (!texts.length) fail('в документе нет текста');
  if (/[ÃÂÐÑ]/.test(texts.join('')) && /[А-Яа-я]/.test(texts.join(''))) console.log('! похоже на битую кодировку');

  console.log('ok: ' + Object.keys(files).length + ' частей, ' + relIds.length + ' картинок, ' +
    texts.length + ' абзацев текста, ' + chars + ' символов');
  console.log('первые строки: ' + texts.slice(0, 3).join(' | ').slice(0, 160));
}
