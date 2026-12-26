// Публикация iSpring Space: docx собираем на самой странице публикации.
// Фоновая страница внедряет этот файл в открытую вкладку (scripting.executeScript).
// Здесь документ и картинки одного происхождения и есть cookies страницы, поэтому
// запрос к /sharing/api/v1/preview идёт без CORS и без «token not found».
var api = globalThis.browser || globalThis.chrome;

api.runtime.onMessage.addListener(function (msg, sender, respond) {
  if (!msg || msg.type !== 'longread-build') return;
  build().then(
    function (bytes) { respond({ ok: true, data: DOCX.b64(bytes), lost: bytes.lostImages || 0 }); },
    function (e) { respond({ ok: false, error: String((e && e.message) || e) }); }
  );
  return true;
});

async function build() {
  var m = location.pathname.match(/\/app\/preview\/([0-9a-f-]{36})/i);
  if (!m) throw new Error('не страница публикации');
  var r = await fetch(location.origin + '/sharing/api/v1/preview/' + m[1] + '/ru-RU', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' }, body: '{}'
  });
  if (!r.ok) throw new Error('превью: ' + r.status);
  var json = await r.json();
  var pd = json.playerData || {};
  if (pd.dataType !== 'LONGREAD') throw new Error('формат ' + (pd.dataType || '?') + ' не поддержан');
  var bytes = await DOCX.longread(new URL(pd.resourcesBaseUrl, location.origin).href, json, json.title || document.title);
  if (!bytes) throw new Error('пустое содержимое');
  return bytes;
}
