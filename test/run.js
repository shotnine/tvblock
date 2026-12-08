// Headless Chromium checks of dist/tvblock.js against fake streaming pages.
// Needs Playwright: NODE_PATH=/path/to/node_modules node test/run.js
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'dist', 'tvblock.js'), 'utf8');
const domains = fs.readFileSync(path.join(root, 'dist', 'domains.txt'), 'utf8');

const SITE = `<!DOCTYPE html><html><head><title>Fake stream</title>
<script>
  window.openResult = typeof window.open('https://popads.net/pop', '_blank').close;
  var s = document.createElement('script'); s.src = 'https://popads.net/ad.js'; document.head.appendChild(s);
  fetch('https://doubleclick.net/track').then(function(){ window.fetchOk = true; }, function(){ window.fetchBlocked = true; });
  document.addEventListener('click', function () { window.open('https://some-new-adnet.example/land'); });
</script></head>
<body style="margin:0;height:3000px">
  <button id="play" style="position:absolute;left:100px;top:100px;width:200px;height:80px"
    onclick="window.played=(window.played||0)+1">Play</button>
  <iframe id="player" src="https://player.test/embed" style="position:absolute;left:600px;top:100px;width:640px;height:360px;border:0"></iframe>
  <iframe id="adframe" src="https://googlesyndication.com/frame" style="width:300px;height:250px"></iframe>
  <div id="ov" style="position:fixed;left:0;top:0;width:100%;height:100%;z-index:99999"></div>
  <a id="linkov" href="https://evil.example/" target="_blank"
     style="position:fixed;left:0;top:0;width:100%;height:100%;z-index:5;display:none"></a>
  <a id="samesite" href="/watch/2" target="_blank" style="position:absolute;left:100px;top:400px">Episode 2</a>
</body></html>`;

const PLAYER = `<!DOCTYPE html><html><body style="margin:0;background:#000">
<div id="jack" style="position:absolute;left:0;top:0;width:100%;height:100%;z-index:2147483647"
  onclick="window.open('https://popads.net/x')"></div>
<button id="pbtn" style="position:absolute;left:220px;top:140px;width:200px;height:80px"
  onclick="parent.postMessage('player-played','*')">Play</button>
<input id="search" style="position:absolute;left:10px;top:300px">
</body></html>`;

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`);
  if (!ok) failures++;
}

async function key(page, code, frame, types = ['keydown', 'keyup']) {
  const target = frame || page;
  await target.evaluate(([c, types]) => {
    for (const type of types) {
      const e = new KeyboardEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { get: () => c });
      (document.activeElement || document.body).dispatchEvent(e);
    }
  }, [code, types]);
  await page.waitForTimeout(120);
}
async function cursorTo(page, x, y) {
  await page.evaluate(([x, y]) => { window.__tvb.cursor.x = x; window.__tvb.cursor.y = y; }, [x, y]);
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const requests = [];
  const popups = [];
  // registered after the main tab is created, below
  await context.addInitScript({ content: script });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    requests.push(url);
    if (url.includes('cdn.jsdelivr.net')) return route.fulfill({ body: domains, headers: { 'access-control-allow-origin': '*' } });
    if (url.startsWith('https://site.test/watch/')) return route.fulfill({ contentType: 'text/html', body: '<title>ep2</title>' });
    if (url.startsWith('https://site.test/')) return route.fulfill({ contentType: 'text/html', body: SITE });
    if (url.startsWith('https://player.test/')) return route.fulfill({ contentType: 'text/html', body: PLAYER });
    return route.fulfill({ contentType: 'text/html', body: '<p>AD</p>' });
  });

  const page = await context.newPage();
  context.on('page', (p) => popups.push(p.url()));
  const playerMsgs = [];
  await page.exposeFunction('__playerMsg', (m) => playerMsgs.push(m));
  await page.addInitScript(() => {
    window.addEventListener('message', (e) => { if (e.data === 'player-played') window.__playerMsg(e.data); });
  });
  await page.goto('https://site.test/');
  await page.waitForTimeout(800);

  check('window.open to ad site returns a stub window', await page.evaluate(() => window.openResult === 'function'));
  check('ad script request blocked', !requests.includes('https://popads.net/ad.js'), requests.filter((r) => r.includes('popads')));
  check('tracker fetch rejected', await page.evaluate(() => window.fetchBlocked === true));
  const adFrame = page.frames().find((f) => f.url().includes('googlesyndication'));
  check('ad iframe removed or stopped',
    !(await page.$('#adframe')) || !adFrame || !(await adFrame.evaluate(() => document.body && document.body.textContent).catch(() => '')).includes('AD'));
  check('cursor element present', !!(await page.$('#tvb-cursor')));

  // Enter over the Play button: the invisible full-page overlay is in the way.
  await cursorTo(page, 150, 120);
  await key(page, 13);
  check('first click removes click-jack overlay', !(await page.$('#ov')));
  check('click reaches the Play button underneath', await page.evaluate(() => window.played === 1));
  check('page click-handler popup did not open', popups.length === 0, popups);

  // Click inside the cross-site player iframe (has its own top-z overlay).
  await cursorTo(page, 600 + 300, 100 + 170);
  await key(page, 13);
  await page.waitForTimeout(300);
  check('click passes into player iframe past its overlay', playerMsgs.length === 1, playerMsgs);

  // Foreign full-page link overlay is not followed.
  await page.evaluate(() => { document.getElementById('linkov').style.display = 'block'; });
  await cursorTo(page, 1500, 900);
  await key(page, 13);
  await page.waitForTimeout(300);
  check('foreign link overlay not followed', page.url() === 'https://site.test/' && popups.length === 0, page.url());

  // Arrow keys move the cursor with acceleration.
  await cursorTo(page, 500, 500);
  for (let i = 0; i < 5; i++) await key(page, 39);
  const x = await page.evaluate(() => window.__tvb.cursor.x);
  check('right arrow moves cursor', x > 540, x);

  // Keys pressed while focus is inside the iframe reach the top page.
  const player = page.frames().find((f) => f.url().includes('player.test'));
  await player.evaluate(() => document.getElementById('search').focus());
  await key(page, 403, player);
  check('Red from inside iframe opens the menu', !!(await page.$('#tvb-menu')));
  await key(page, 403);
  check('Red again closes the menu', !(await page.$('#tvb-menu')));

  // Green toggles the cursor.
  await key(page, 404);
  check('Green hides cursor', await page.evaluate(() => document.getElementById('tvb-cursor').className === 'off'));
  await key(page, 404);

  // Remotes without color buttons: hold OK for the menu, Back closes it.
  await key(page, 13, null, ['keydown']);
  await page.waitForTimeout(800);
  check('holding OK opens the menu', !!(await page.$('#tvb-menu')));
  await key(page, 13, null, ['keyup']);
  check('releasing OK after hold does not click', !!(await page.$('#tvb-menu')));
  await key(page, 10009);
  check('Back closes the menu', !(await page.$('#tvb-menu')));

  // Hold OK while focus is inside the player iframe.
  await player.evaluate(() => document.body.focus());
  await key(page, 13, player, ['keydown']);
  await page.waitForTimeout(800);
  await key(page, 13, player, ['keyup']);
  check('holding OK inside iframe opens the menu', !!(await page.$('#tvb-menu')));
  await key(page, 10009);

  // Cursor off: a short OK press becomes Enter on the focused element.
  await page.evaluate(() => {
    const b = document.getElementById('play'); b.tabIndex = 0; b.focus();
    b.addEventListener('keydown', (e) => { if (e.keyCode === 13) window.enterSeen = true; });
  });
  const playedBefore = await page.evaluate(() => window.played);
  await key(page, 404);  // cursor off
  await key(page, 13);
  check('cursor off: OK sends Enter to the page', await page.evaluate(() => window.enterSeen === true));
  check('cursor off: OK activates the focused button', (await page.evaluate(() => window.played)) === playedBefore + 1);
  await key(page, 404);  // cursor back on

  // Menu typing: open, type an address, Enter.
  await key(page, 403);
  await page.evaluate(() => document.querySelector('#tvb-menu input').focus());
  check('menu address field starts read-only (no keyboard pop-up)', await page.evaluate(() => document.querySelector('#tvb-menu input').readOnly));
  await key(page, 13);
  check('OK on address field makes it editable', await page.evaluate(() => {
    const i = document.querySelector('#tvb-menu input'); return !i.readOnly && document.activeElement === i;
  }));
  await page.evaluate(() => { document.querySelector('#tvb-menu input').value = 'site.test/watch/9'; });
  await key(page, 65376);  // TV keyboard Done
  await page.waitForURL('https://site.test/watch/9');
  check('menu address bar navigates', page.url() === 'https://site.test/watch/9');

  // TV keyboard Done in a site's own search box submits its form.
  await page.route('https://site.test/search*', (r) => r.fulfill({ contentType: 'text/html', body: '<title>results</title>' }));
  await page.evaluate(() => {
    document.body.innerHTML = '<form action="/search"><input name="q" id="q"></form>';
    const q = document.getElementById('q'); q.value = 'cats'; q.focus();
  });
  await key(page, 65376);
  await page.waitForURL(/search\?q=cats/).catch(() => {});
  check('Done key submits a site search form', page.url().includes('/search?q=cats'), page.url());

  // Same-site target=_blank link opens in this tab.
  await page.goto('https://site.test/');
  await page.waitForTimeout(400);
  await page.evaluate(() => { document.getElementById('ov').remove(); });
  const box = await page.locator('#samesite').boundingBox();
  await cursorTo(page, box.x + 5, box.y + 5);
  await key(page, 13);
  await page.waitForURL('https://site.test/watch/2').catch(() => {});
  check('same-site new-tab link opens in place', page.url() === 'https://site.test/watch/2' && popups.length === 0, [page.url(), popups]);

  await key(page, 10009);
  await page.waitForURL('https://site.test/').catch(() => {});
  check('Back key goes to the previous page', page.url() === 'https://site.test/', page.url());

  await browser.close();
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
