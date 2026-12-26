// Собирает docx из сохранённого JSON публикации iSpring Space — проверка без расширения.
// Запуск: node tools/check-longread.cjs tools/preview.json <https://<аккаунт>.ispring.ru>
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '../extension/src/docx.js'), 'utf8');
(new Function(src))();

(async () => {
  const json = JSON.parse(fs.readFileSync(process.argv[2] || 'tools/preview.json', 'utf8'));
  const host = process.argv[3];
  if (!host) throw new Error('Укажите базовый URL: node tools/check-longread.cjs tools/preview.json https://<аккаунт>.ispring.ru');
  const base = host.replace(/\/+$/, '') + json.playerData.resourcesBaseUrl;
  const bytes = await DOCX.longread(base, json, json.title || 'Публикация');
  if (!bytes) throw new Error('пустой документ');
  fs.writeFileSync('tools/longread.docx', bytes);
  console.log('docx: ' + Math.round(bytes.length / 1024) + ' КБ');
})();
