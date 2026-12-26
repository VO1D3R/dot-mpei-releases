// Локальная раздача файлов расширения для проверки резолвера прямо в браузере.
// Запуск: node tools/serve.cjs [порт]
// POST /tools/out.<ext> сохраняет тело запроса — так проверяем собранный docx.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const portal = 'https://dot.mpei.ac.ru';
const port = Number(process.argv[2] || 8799);

function cors(req, res) {
  if (req.headers.origin === portal) {
    res.setHeader('Access-Control-Allow-Origin', portal);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  }
}

http.createServer((req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    if (req.headers.origin !== portal) { res.writeHead(403); res.end('forbidden'); return; }
    res.writeHead(204); res.end(); return;
  }
  const urlPath = req.url.split('?')[0];
  if (req.method === 'POST') {
    if (!/^\/tools\/out\.[a-z0-9_-]{1,24}$/i.test(urlPath)) { res.writeHead(403); res.end('forbidden'); return; }
    const out = path.join(root, 'tools', path.basename(urlPath));
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 100 * 1024 * 1024) { req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { fs.writeFileSync(out, Buffer.concat(chunks)); res.end('saved ' + out); });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end('method not allowed'); return; }
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch (e) { res.writeHead(400); res.end('bad request'); return; }
  if (rel.includes('\0')) { res.writeHead(400); res.end('bad request'); return; }
  const file = path.resolve(root, '.' + rel.replace(/\\/g, '/'));
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'
    });
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
