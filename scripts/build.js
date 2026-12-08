#!/usr/bin/env node
// Builds dist/tvblock.js and dist/domains.txt, and copies the script next to the start page.
// Usage: node scripts/build.js [--offline]   (--offline reuses the last downloaded lists)
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const REPO = pkg.repository.url.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
const [owner, name] = REPO.split('/');
const HOME = `https://${owner}.github.io/${name}/`;
const LIST_URL = `https://cdn.jsdelivr.net/gh/${REPO}@v${pkg.version}/dist/domains.txt`;

const SOURCES = {
  // EasyList's popup/popunder ad servers: the networks streaming sites use.
  popup: 'https://raw.githubusercontent.com/easylist/easylist/master/easylist/easylist_adservers_popup.txt',
  // Peter Lowe's ad and tracking server list.
  pgl: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0&mimetype=plaintext',
  // Full EasyList ad servers: too big to ship, only used to confirm CORE entries.
  adservers: 'https://raw.githubusercontent.com/easylist/easylist/master/easylist/easylist_adservers.txt'
};

// Built into the script itself so blocking works before the full list loads.
// Entries are kept only if one of the downloaded lists also contains them.
const CORE_CANDIDATES = `doubleclick.net googlesyndication.com googleadservices.com popads.net popcash.net
propellerads.com adsterra.com exoclick.com exosrv.com juicyads.com trafficjunky.net adcash.com hilltopads.net
clickadu.com mgid.com taboola.com outbrain.com revcontent.com a-ads.com bidvertiser.com monetag.com adnxs.com
criteo.com pubmatic.com rubiconproject.com amazon-adsystem.com adsrvr.org openx.net zedo.com tsyndicate.com
highperformanceformat.com profitablecpmgate.com onclickads.net adskeeper.com adspyglass.com galaksion.com
ad-maven.com richads.com evadav.com dtscout.com`.split(/\s+/);

const cacheDir = path.join(root, '.lists');

async function getList(key) {
  const file = path.join(cacheDir, key + '.txt');
  if (process.argv.includes('--offline')) return fs.readFileSync(file, 'utf8');
  const res = await fetch(SOURCES[key]);
  if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
  const text = await res.text();
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, text);
  return text;
}

const DOMAIN = /^(?=.{4,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/;

function abpDomains(text, { onlyPure }) {
  const out = [];
  for (const line of text.split('\n')) {
    // ||example.com^  or  ||example.com^$third-party / $popup
    const m = /^\|\|([a-z0-9.-]+)\^(\$(.*))?$/i.exec(line.trim());
    if (!m) continue;
    const opts = (m[3] || '').split(',').filter(Boolean);
    // Skip rules limited to particular sites; they would over-block elsewhere.
    if (onlyPure && opts.some((o) => o.startsWith('domain=') || o.startsWith('~'))) continue;
    out.push(m[1].toLowerCase());
  }
  return out;
}
function hostsDomains(text) {
  return text.split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#'));
}

(async () => {
  const [popup, pgl, adservers] = await Promise.all(['popup', 'pgl', 'adservers'].map(getList));
  const shipped = new Set([...abpDomains(popup, { onlyPure: true }), ...hostsDomains(pgl)]);
  const all = new Set([...shipped, ...abpDomains(adservers, { onlyPure: true })]);
  const core = CORE_CANDIDATES.filter((d) => all.has(d));
  for (const d of core) shipped.add(d);

  const list = [...shipped].filter((d) => DOMAIN.test(d)).sort();
  if (list.length < 1000) throw new Error(`domain list suspiciously small (${list.length})`);

  let src = fs.readFileSync(path.join(root, 'src', 'tvblock.js'), 'utf8');
  for (const bad of [/\?\.(?!\d)/, /\?\?/]) {
    // Chromium 76 has no optional chaining or nullish coalescing.
    const code = src.replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/\/\/.*$/gm, '');
    if (bad.test(code)) throw new Error(`src/tvblock.js uses syntax Chromium 76 lacks: ${bad}`);
  }
  src = src
    .replace("'__VERSION__'", JSON.stringify(pkg.version))
    .replace("'__HOME__'", JSON.stringify(HOME))
    .replace("'__LIST_URL__'", JSON.stringify(LIST_URL))
    .replace("'__CORE__'", JSON.stringify(core.join(' ')));
  if (/__[A-Z_]+__/.test(src)) throw new Error('unreplaced placeholder in build');

  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'tvblock.js'), src);
  fs.writeFileSync(path.join(root, 'dist', 'domains.txt'), list.join('\n') + '\n');
  fs.writeFileSync(path.join(root, 'docs', 'tvblock.js'), src);

  // Launcher .wgt (unsigned; installers such as Apps2Samsung sign it for the TV).
  const { execFileSync } = require('child_process');
  const stage = path.join(root, '.build', 'launcher');
  fs.rmSync(path.join(root, '.build'), { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  for (const f of ['index.html', 'icon.png']) fs.copyFileSync(path.join(root, 'launcher', f), path.join(stage, f));
  const configXml = fs.readFileSync(path.join(root, 'launcher', 'config.xml'), 'utf8').replace('__VERSION__', pkg.version);
  fs.writeFileSync(path.join(stage, 'config.xml'), configXml);
  const wgt = path.join(root, '.build', 'TVBlock.wgt');
  execFileSync('zip', ['-q', '-X', '-r', wgt, 'config.xml', 'index.html', 'icon.png'], { cwd: stage });
  console.log(`launcher: ${path.relative(root, wgt)} (${(fs.statSync(wgt).size / 1024).toFixed(1)} KB)`);

  console.log(`v${pkg.version}: ${list.length} domains (${(list.join('\n').length / 1024).toFixed(0)} KB), ` +
    `${core.length} built in, script ${(src.length / 1024).toFixed(1)} KB`);
  console.log(`home: ${HOME}\nlist: ${LIST_URL}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
