/*
 * TVBlock: ad/popup blocker + remote-control cursor for TizenBrew.
 * Injected by TizenBrew into every page and frame as it is created (TizenTube-style).
 * Target: Samsung Tizen 6.0 (Chromium 76). Keep syntax at ES2018:
 * no optional chaining, no nullish coalescing, no class fields.
 */
(function () {
  'use strict';
  if (window.__tvb) return;
  window.__tvb = { version: "1.0.3" };

  var HOME = "https://shotnine.github.io/tvblock/";
  var LIST_URL = "https://cdn.jsdelivr.net/gh/shotnine/tvblock@v1.0.3/dist/domains.txt";
  var CORE = "doubleclick.net googlesyndication.com googleadservices.com popads.net popcash.net propellerads.com adsterra.com exoclick.com exosrv.com juicyads.com trafficjunky.net adcash.com hilltopads.net clickadu.com mgid.com taboola.com outbrain.com revcontent.com a-ads.com bidvertiser.com monetag.com adnxs.com criteo.com pubmatic.com rubiconproject.com amazon-adsystem.com adsrvr.org openx.net zedo.com tsyndicate.com highperformanceformat.com profitablecpmgate.com onclickads.net adskeeper.com adspyglass.com galaksion.com ad-maven.com richads.com evadav.com dtscout.com";

  var isTop = window === window.top;
  var host = location.hostname;
  var onHome = location.href.indexOf(HOME) === 0;

  // ---------------------------------------------------------------- utils
  function noop() {}
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) {
    try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {}
  }
  function parse(u) {
    try { return new URL(String(u), location.href); } catch (e) { return null; }
  }
  function isWeb(p) { return p && (p.protocol === 'http:' || p.protocol === 'https:'); }

  // Registrable domain, approximately (no full public-suffix list on a TV).
  var SLD2 = {};
  ('co.uk org.uk ac.uk gov.uk me.uk com.au net.au org.au co.nz co.jp ne.jp or.jp ' +
   'com.br com.mx com.ar com.tr co.in co.za com.cn com.hk com.tw co.kr com.sg ' +
   'com.my com.ph co.id com.vn com.pk com.ng com.eg com.sa co.il com.ua com.pl co.th')
    .split(' ').forEach(function (s) { SLD2[s] = 1; });
  function siteOf(h) {
    h = (h || '').toLowerCase();
    if (/^[\d.]+$/.test(h) || h.indexOf(':') >= 0) return h;
    var p = h.split('.');
    if (p.length <= 2) return h;
    return SLD2[p.slice(-2).join('.')] ? p.slice(-3).join('.') : p.slice(-2).join('.');
  }

  var topHost = host;
  if (!isTop) {
    try { topHost = window.top.location.hostname; } catch (e) {
      var ao = location.ancestorOrigins;
      var tp = ao && ao.length ? parse(ao[ao.length - 1]) : null;
      if (tp) topHost = tp.hostname;
    }
  }
  var topSite = siteOf(topHost);

  // Blocking can be switched off per site from the menu (stored on the top site).
  var disabled = isTop && lsGet('tvb-off') === '1';
  var cursorOn = true;

  // ---------------------------------------------------------------- domain list
  var blockSet = Object.create(null);
  function addDomains(text) {
    var arr = text.split(/\s+/);
    for (var i = 0; i < arr.length; i++) if (arr[i]) blockSet[arr[i].toLowerCase()] = 1;
  }
  addDomains(CORE);
  function hostBlocked(h) {
    if (!h) return false;
    h = h.toLowerCase();
    for (;;) {
      if (blockSet[h]) return true;
      var i = h.indexOf('.');
      if (i < 0) return false;
      h = h.slice(i + 1);
    }
  }
  function urlBlocked(u) {
    if (disabled || !u) return false;
    var p = parse(u);
    return isWeb(p) && siteOf(p.hostname) !== topSite && hostBlocked(p.hostname);
  }

  // Save originals before patching anything.
  var XHR = window.XMLHttpRequest;
  var xhrOpen = XHR.prototype.open;
  var xhrSend = XHR.prototype.send;
  var origFetch = window.fetch;
  var origOpen = window.open;
  var origDispatch = EventTarget.prototype.dispatchEvent;
  var origSetAttr = Element.prototype.setAttribute;
  var origAnchorClick = HTMLAnchorElement.prototype.click;

  // Full list arrives async; the browser HTTP cache makes later frames fast.
  if (LIST_URL.indexOf('http') === 0) {
    try {
      var lx = new XHR();
      xhrOpen.call(lx, 'GET', LIST_URL, true);
      lx.onload = function () { if (lx.status === 200) addDomains(lx.responseText); };
      xhrSend.call(lx);
    } catch (e) {}
  }

  // ---------------------------------------------------------------- reporting
  var lastReport = 0;
  function report(what) {
    var now = Date.now();
    if (now - lastReport < 300) return;
    lastReport = now;
    try { window.top.postMessage({ tvb: 'blocked', what: what }, '*'); } catch (e) {}
  }

  // A frame served from an ad domain: stop it dead.
  if (!isTop && hostBlocked(host) && siteOf(host) !== topSite) {
    try { window.stop(); } catch (e) {}
    report('ad frame');
    return;
  }

  // ---------------------------------------------------------------- popups
  function fakeWindow() {
    var w = {
      closed: false, opener: window, name: '',
      location: { href: 'about:blank', assign: noop, replace: noop, reload: noop },
      document: { write: noop, writeln: noop, open: noop, close: noop, body: null },
      close: function () { w.closed = true; },
      focus: noop, blur: noop, postMessage: noop, moveTo: noop, resizeTo: noop,
      addEventListener: noop, removeEventListener: noop
    };
    return w;
  }
  function navigateTop(href) {
    try { window.top.location.href = href; } catch (e) { location.href = href; }
  }

  window.open = function (url) {
    if (disabled) return origOpen.apply(window, arguments);
    var p = parse(url || 'about:blank');
    if (isWeb(p) && siteOf(p.hostname) === topSite) {
      // Same site: the TV has no tabs, so open it here instead.
      navigateTop(p.href);
      return fakeWindow();
    }
    report('popup');
    return fakeWindow();
  };

  function covers(el, frac) {
    var r = el.getBoundingClientRect();
    return r.width >= innerWidth * frac && r.height >= innerHeight * frac;
  }
  // 'block' | 'self' | null for a link that is being followed.
  function linkVerdict(a) {
    if (disabled || !a.href) return null;
    var p = parse(a.href);
    if (!isWeb(p)) return null;
    if (hostBlocked(p.hostname) && siteOf(p.hostname) !== topSite) return 'block';
    var t = (a.getAttribute('target') || '').toLowerCase();
    var newWin = t && t !== '_self' && t !== '_top' && t !== '_parent';
    if (!newWin) return null;
    if (siteOf(p.hostname) === topSite) return 'self';
    // Cross-site new-window link: popunder tricks use detached, invisible or
    // page-covering anchors. A normal visible link just opens in place.
    if (!a.isConnected) return 'block';
    if (covers(a, 0.4) && (a.textContent || '').trim().length < 4) return 'block';
    var cs = getComputedStyle(a);
    if (+cs.opacity < 0.1 || cs.visibility === 'hidden') return 'block';
    return 'self';
  }
  function applyVerdict(a, e) {
    var v = linkVerdict(a);
    if (v === 'block') {
      if (e) { e.preventDefault(); e.stopImmediatePropagation(); }
      report('popup link');
      return false;
    }
    if (v === 'self') {
      if (e) e.preventDefault();
      navigateTop(a.href);
      return false;
    }
    return true;
  }

  window.addEventListener('click', function (e) {
    var t = e.target;
    var a = t && t.closest ? t.closest('a[href]') : null;
    if (a) applyVerdict(a, e);
  }, true);

  HTMLAnchorElement.prototype.click = function () {
    if (applyVerdict(this, null)) return origAnchorClick.apply(this, arguments);
  };
  EventTarget.prototype.dispatchEvent = function (ev) {
    if (ev && ev.type === 'click' && this instanceof HTMLAnchorElement && !this.isConnected &&
        linkVerdict(this)) {
      report('popup link');
      return false;
    }
    return origDispatch.apply(this, arguments);
  };

  // ---------------------------------------------------------------- network
  function guardSrc(proto, prop) {
    var d = Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set) return;
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: d.enumerable, get: d.get,
      set: function (v) {
        if (urlBlocked(v)) { report('ad script'); return; }
        d.set.call(this, v);
      }
    });
  }
  guardSrc(HTMLScriptElement.prototype, 'src');
  guardSrc(HTMLIFrameElement.prototype, 'src');

  Element.prototype.setAttribute = function (name, value) {
    if (typeof name === 'string' && name.toLowerCase() === 'src' &&
        (this instanceof HTMLScriptElement || this instanceof HTMLIFrameElement) &&
        urlBlocked(value)) {
      report('ad script');
      return;
    }
    return origSetAttr.apply(this, arguments);
  };

  if (origFetch) {
    window.fetch = function (input) {
      var u = typeof input === 'string' ? input : (input && input.url);
      if (urlBlocked(u)) { report('ad request'); return Promise.reject(new TypeError('Failed to fetch')); }
      return origFetch.apply(this, arguments);
    };
  }
  XHR.prototype.open = function (m, u) {
    this.__tvbBlocked = urlBlocked(u);
    return xhrOpen.apply(this, arguments);
  };
  XHR.prototype.send = function () {
    if (this.__tvbBlocked) {
      var x = this;
      setTimeout(function () {
        try { x.dispatchEvent(new Event('error')); x.dispatchEvent(new Event('loadend')); } catch (e) {}
      }, 0);
      return;
    }
    return xhrSend.apply(this, arguments);
  };
  if (navigator.sendBeacon) {
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (u) { return urlBlocked(u) ? true : origBeacon.apply(null, arguments); };
  }

  // ---------------------------------------------------------------- cosmetic
  var HIDE_CSS = [
    'ins.adsbygoogle', '.adsbygoogle', '[id^="google_ads_iframe"]', '[id^="div-gpt-ad"]',
    'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication.com"]',
    '.taboola', '[id^="taboola-"]', '.trc_rbox_container', '.OUTBRAIN', '[data-widget-id^="outbrain"]',
    '[id^="mgid_"]', '[class^="mgbox"]', '.revcontent', '[id^="rc-widget"]',
    'a[href*="//www.adskeeper."]', 'a[href*="/adsterra"]', 'iframe[data-aa]'
  ].join(',') + '{display:none!important}';

  var UI_CSS =
    '#tvb-cursor{position:fixed;left:0;top:0;width:34px;height:34px;z-index:2147483647;pointer-events:none;' +
    'transition:opacity .2s;will-change:transform;filter:drop-shadow(0 0 3px rgba(0,0,0,.9))}' +
    '#tvb-cursor.off{opacity:0}' +
    '#tvb-toast{position:fixed;left:40px;bottom:40px;z-index:2147483647;pointer-events:none;' +
    'background:rgba(20,20,28,.92);color:#fff;font:22px/1.3 sans-serif;padding:12px 20px;border-radius:10px;' +
    'opacity:0;transition:opacity .25s}' +
    '#tvb-toast.show{opacity:1}' +
    '#tvb-menu{position:fixed;left:50%;top:60px;transform:translateX(-50%);width:1100px;z-index:2147483647;' +
    'background:rgba(22,22,30,.97);color:#eee;font:24px/1.3 sans-serif;padding:24px;border-radius:16px;' +
    'box-shadow:0 10px 40px rgba(0,0,0,.6)}' +
    '#tvb-menu input{width:100%;box-sizing:border-box;font:26px sans-serif;padding:12px 16px;border-radius:10px;' +
    'border:3px solid #444;background:#111;color:#fff;margin-bottom:16px}' +
    '#tvb-menu button{font:22px sans-serif;padding:12px 18px;margin:0 10px 10px 0;border-radius:10px;' +
    'border:3px solid #444;background:#2a2a36;color:#eee}' +
    '#tvb-menu input:focus,#tvb-menu button:focus{outline:none;border-color:#7aa2ff;background:#33406a}' +
    '#tvb-menu .tvb-hint{color:#999;font-size:18px;margin-top:6px}' +
    'html.tvb-theater,html.tvb-theater body{overflow:hidden!important}';

  function addStyle(css, id) {
    var root = document.documentElement;
    if (!root) return false;
    if (id && document.getElementById(id)) return true;
    var s = document.createElement('style');
    if (id) s.id = id;
    s.textContent = css;
    (document.head || root).appendChild(s);
    return true;
  }

  function onRoot(fn) {
    if (document.documentElement) { fn(); return; }
    var mo = new MutationObserver(function () {
      if (document.documentElement) { mo.disconnect(); fn(); }
    });
    mo.observe(document, { childList: true });
  }
  function onReady(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }

  // Remove ad iframes/scripts that arrive through innerHTML or the parser.
  function sweepNode(n) {
    if (n.nodeType !== 1) return;
    var tag = n.tagName;
    if ((tag === 'IFRAME' || tag === 'SCRIPT') && urlBlocked(n.getAttribute('src'))) {
      n.remove(); report('ad ' + tag.toLowerCase());
      return;
    }
    if (n.firstElementChild && n.querySelectorAll) {
      var list = n.querySelectorAll('iframe[src],script[src]');
      for (var i = 0; i < list.length; i++) {
        if (urlBlocked(list[i].getAttribute('src'))) { list[i].remove(); report('ad frame'); }
      }
    }
  }
  if (!disabled) {
    onRoot(function () { addStyle(HIDE_CSS, 'tvb-hide'); });
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var added = muts[i].addedNodes;
        for (var j = 0; j < added.length; j++) sweepNode(added[j]);
      }
    }).observe(document, { childList: true, subtree: true });
  }

  // ---------------------------------------------------------------- pointer emulation
  function isOurs(el) { return el && el.id && el.id.indexOf('tvb-') === 0 || (el && el.closest && el.closest('#tvb-menu')); }

  function zOf(el) {
    var z = 0;
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      var v = parseInt(getComputedStyle(n).zIndex, 10);
      if (v > z) z = v;
    }
    return z;
  }
  function fixedChain(el) {
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (getComputedStyle(n).position === 'fixed') return true;
    }
    return false;
  }
  // An invisible layer stretched over the page to steal the first click.
  function isClickjack(el) {
    if (disabled || el === document.body || el === document.documentElement) return false;
    var tag = el.tagName;
    if (tag === 'IFRAME') return urlBlocked(el.src);
    if (tag === 'VIDEO' || tag === 'CANVAS' || tag === 'IMG') return false;
    if (!covers(el, 0.5)) return false;
    var a = el.closest('a[href]');
    if (a) {
      var p = parse(a.href);
      if (isWeb(p) && siteOf(p.hostname) !== topSite) return true;
    }
    var empty = (el.textContent || '').trim().length < 3 &&
      !el.querySelector('video,img,svg,canvas,iframe,button,input,select');
    if (!empty) return false;
    var z = zOf(el);
    return (z >= 1000 && fixedChain(el)) || z >= 100000 || +getComputedStyle(el).opacity < 0.05;
  }
  function targetAt(x, y, sweep) {
    var els = document.elementsFromPoint(x, y);
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (isOurs(el)) continue;
      if (sweep && isClickjack(el)) {
        // Detach the whole overlay layer, not just the innermost box.
        var root = el;
        while (root.parentElement && root.parentElement !== document.body &&
               root.parentElement.children.length === 1 && covers(root.parentElement, 0.5)) {
          root = root.parentElement;
        }
        root.remove();
        report('click overlay');
        continue;
      }
      return el;
    }
    return null;
  }
  function frameOffset(el) {
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    return {
      x: r.left + el.clientLeft + (parseFloat(cs.paddingLeft) || 0),
      y: r.top + el.clientTop + (parseFloat(cs.paddingTop) || 0)
    };
  }
  function isFrameEl(el) { return el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME'); }
  function forward(el, type, x, y, extra) {
    var o = frameOffset(el);
    var msg = { tvb: type, x: x - o.x, y: y - o.y };
    if (extra) for (var k in extra) msg[k] = extra[k];
    try { el.contentWindow.postMessage(msg, '*'); } catch (e) {}
  }

  function fire(el, type, x, y) {
    var down = type === 'pointerdown' || type === 'mousedown';
    var opts = {
      bubbles: type.indexOf('enter') < 0 && type.indexOf('leave') < 0, cancelable: true, composed: true,
      view: window, clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: down ? 1 : 0,
      pointerId: 1, pointerType: 'mouse', isPrimary: true
    };
    var ev;
    if (type.indexOf('pointer') === 0 && window.PointerEvent) ev = new PointerEvent(type, opts);
    else ev = new MouseEvent(type, opts);
    return origDispatch.call(el, ev);
  }
  function isEditable(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    return /^(text|search|email|url|password|number|tel|)$/i.test(el.type || '');
  }

  var hoverEl = null;
  function moveAt(x, y) {
    var el = targetAt(x, y, false);
    if (!el) return;
    if (isFrameEl(el)) { forward(el, 'move', x, y); return; }
    if (el !== hoverEl) {
      if (hoverEl) { fire(hoverEl, 'pointerout', x, y); fire(hoverEl, 'mouseout', x, y); }
      fire(el, 'pointerover', x, y); fire(el, 'mouseover', x, y);
      hoverEl = el;
    }
    fire(el, 'pointermove', x, y); fire(el, 'mousemove', x, y);
  }
  function clickAt(x, y) {
    var el = targetAt(x, y, true);
    if (!el) return;
    if (isFrameEl(el)) { forward(el, 'click', x, y); return; }
    fire(el, 'pointerdown', x, y);
    fire(el, 'mousedown', x, y);
    if (isEditable(el)) { el.focus(); }
    fire(el, 'pointerup', x, y);
    fire(el, 'mouseup', x, y);
    var notCancelled = fire(el, 'click', x, y);
    if (el.tagName === 'SELECT' && el.options.length) {
      el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.tagName === 'VIDEO' && el.controls && notCancelled) {
      if (el.paused) playVideo(el); else el.pause();
    }
  }
  function scrollable(el) {
    for (var n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) &&
          (n.scrollHeight > n.clientHeight + 2 || n.scrollWidth > n.clientWidth + 2)) return n;
    }
    return null;
  }
  function scrollAt(x, y, dx, dy) {
    var el = targetAt(x, y, false);
    if (isFrameEl(el)) { forward(el, 'scroll', x, y, { dx: dx, dy: dy }); return; }
    var s = el && scrollable(el);
    if (s) s.scrollBy(dx, dy); else window.scrollBy(dx, dy);
  }

  // ---------------------------------------------------------------- video
  function playVideo(v) { try { var p = v.play(); if (p && p.catch) p.catch(noop); } catch (e) {} }
  function largestVideo() {
    var vids = document.getElementsByTagName('video');
    var best = null, bestA = 200 * 120;
    for (var i = 0; i < vids.length; i++) {
      var r = vids[i].getBoundingClientRect();
      var a = r.width * r.height;
      if (a > bestA) { best = vids[i]; bestA = a; }
    }
    return best;
  }
  function mediaAction(a) {
    var v = largestVideo();
    if (!v) return;
    if (a === 'toggle') { if (v.paused) playVideo(v); else v.pause(); }
    else if (a === 'play') playVideo(v);
    else if (a === 'pause' || a === 'stop') v.pause();
    else if (a === 'ff') v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 10);
    else if (a === 'rw') v.currentTime = Math.max(0, v.currentTime - 10);
  }

  var theaterEl = null, theaterStyle = null;
  var THEATER = ';position:fixed!important;left:0!important;top:0!important;right:auto!important;' +
    'bottom:auto!important;width:100vw!important;height:100vh!important;max-width:none!important;' +
    'max-height:none!important;min-width:0!important;min-height:0!important;margin:0!important;' +
    'padding:0!important;border:0!important;transform:none!important;z-index:2147483646!important;' +
    'background:#000!important;object-fit:contain!important;visibility:visible!important;opacity:1!important';
  function theaterOn(el) {
    if (theaterEl === el) return;
    theaterOff();
    theaterEl = el;
    theaterStyle = el.getAttribute('style');
    origSetAttr.call(el, 'style', (theaterStyle || '') + THEATER);
    document.documentElement.classList.add('tvb-theater');
  }
  function theaterOff() {
    if (!theaterEl) return;
    if (theaterStyle === null) theaterEl.removeAttribute('style');
    else origSetAttr.call(theaterEl, 'style', theaterStyle);
    theaterEl = null;
    document.documentElement.classList.remove('tvb-theater');
  }

  // ---------------------------------------------------------------- frame messaging
  function broadcast(msg) {
    for (var i = 0; i < window.frames.length; i++) {
      try { window.frames[i].postMessage(msg, '*'); } catch (e) {}
    }
  }
  function isDescendant(win) {
    var stack = [window];
    var seen = 0;
    while (stack.length && seen < 500) {
      var w = stack.pop();
      seen++;
      try {
        for (var i = 0; i < w.frames.length; i++) {
          if (w.frames[i] === win) return true;
          stack.push(w.frames[i]);
        }
      } catch (e) {}
    }
    return false;
  }
  function frameElFor(win) {
    var list = document.querySelectorAll('iframe,frame');
    for (var i = 0; i < list.length; i++) if (list[i].contentWindow === win) return list[i];
    return null;
  }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || typeof d !== 'object' || typeof d.tvb !== 'string') return;
    var fromParent = e.source === window.parent && !isTop;
    switch (d.tvb) {
      case 'key':
        if (isTop && isDescendant(e.source)) {
          if (d.up) enterUp(e.source); else handleKey(d.code, d.repeat, e.source);
        }
        break;
      case 'blocked':
        if (isTop && isDescendant(e.source)) noteBlocked(d.what);
        break;
      case 'hello':
        if (isTop && isDescendant(e.source)) {
          try { e.source.postMessage({ tvb: 'state', cursor: cursorOn, off: disabled }, '*'); } catch (x) {}
        }
        break;
      case 'state':
        if (fromParent) {
          cursorOn = !!d.cursor;
          if (d.off) disabled = true;
          broadcast(d);
        }
        break;
      case 'click': if (fromParent) clickAt(d.x, d.y); break;
      case 'move': if (fromParent) moveAt(d.x, d.y); break;
      case 'scroll': if (fromParent) scrollAt(d.x, d.y, d.dx, d.dy); break;
      case 'media':
        if (fromParent) { mediaAction(d.a); broadcast(d); }
        break;
      case 'theaterQuery':
        if (!fromParent) break;
        var v = largestVideo();
        if (v) { theaterOn(v); window.parent.postMessage({ tvb: 'theaterUp' }, '*'); }
        else broadcast(d);
        break;
      case 'theaterUp':
        var fe = frameElFor(e.source);
        if (fe) {
          theaterOn(fe);
          if (!isTop) window.parent.postMessage({ tvb: 'theaterUp' }, '*');
          else theaterActive = true;
        }
        break;
      case 'theaterOff':
        if (fromParent) { theaterOff(); broadcast(d); }
        break;
    }
  });

  // ---------------------------------------------------------------- keys
  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
    PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412,
    CHUP: 427, CHDOWN: 428,
    DONE: 65376, CANCEL: 65385  // Samsung on-screen keyboard
  };
  var ALWAYS = {};
  [KEY.RED, KEY.GREEN, KEY.YELLOW, KEY.BLUE, KEY.PLAYPAUSE, KEY.PLAY, KEY.PAUSE, KEY.STOP,
   KEY.FF, KEY.RW, KEY.CHUP, KEY.CHDOWN].forEach(function (k) { ALWAYS[k] = 1; });
  var ARROWS = {};
  ARROWS[KEY.LEFT] = 1; ARROWS[KEY.UP] = 1; ARROWS[KEY.RIGHT] = 1; ARROWS[KEY.DOWN] = 1;

  // A plain Enter press handed back to the page (cursor off, short OK press).
  // Marked so our own listeners ignore it.
  function synthEnter() {
    var el = document.activeElement || document.body;
    var go = true;
    ['keydown', 'keypress', 'keyup'].forEach(function (type) {
      var ev = new KeyboardEvent(type, { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter' });
      Object.defineProperty(ev, 'keyCode', { get: function () { return 13; } });
      Object.defineProperty(ev, 'which', { get: function () { return 13; } });
      ev.__tvbSynth = true;
      if (!origDispatch.call(el, ev) && type === 'keydown') go = false;
    });
    if (go && el !== document.body && /^(A|BUTTON|SUMMARY)$/.test(el.tagName)) el.click();
  }
  window.addEventListener('message', function (e) {
    if (e.data && e.data.tvb === 'enter' && e.source === window.top) synthEnter();
  });

  // The TV keyboard's Done key is not Enter, so site search boxes never see a submit.
  window.addEventListener('keydown', function (e) {
    if (e.keyCode !== KEY.DONE && e.keyCode !== KEY.CANCEL) return;
    var el = document.activeElement;
    if (!isEditable(el) || (el.closest && el.closest('#tvb-menu'))) return;
    if (e.keyCode === KEY.CANCEL) { el.blur(); return; }
    synthEnter();
    var form = el.form;
    if (form) {
      try { if (form.requestSubmit) form.requestSubmit(); else form.submit(); } catch (x) {}
    }
  }, true);

  if (!isTop) {
    // Keys pressed while an iframe has focus go up to the top page, which owns the cursor.
    var swallowUp = {};
    window.addEventListener('keydown', function (e) {
      if (e.__tvbSynth) return;
      var k = e.keyCode;
      var editing = isEditable(document.activeElement);
      var send = ALWAYS[k] || (!editing && (k === KEY.ENTER || k === KEY.BACK || (cursorOn && ARROWS[k])));
      if (!send) return;
      e.preventDefault(); e.stopImmediatePropagation();
      swallowUp[k] = 1;
      try { window.top.postMessage({ tvb: 'key', code: k, repeat: e.repeat }, '*'); } catch (x) {}
    }, true);
    window.addEventListener('keyup', function (e) {
      if (e.__tvbSynth || !swallowUp[e.keyCode]) return;
      delete swallowUp[e.keyCode];
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.keyCode === KEY.ENTER) {
        try { window.top.postMessage({ tvb: 'key', code: KEY.ENTER, up: true }, '*'); } catch (x) {}
      }
    }, true);
    try { window.top.postMessage({ tvb: 'hello' }, '*'); } catch (e) {}
    return;
  }

  // ======================================================================
  // Everything below runs in the top page only.
  // ======================================================================
  var cur = { x: 0, y: 0, el: null, speed: 0, lastKey: 0, lastCode: 0 };
  var toastEl = null, toastTimer = 0, blockedCount = 0;
  var menuEl = null, menuItems = [], menuIdx = 0;
  var theaterActive = false;
  window.__tvb.cursor = cur;

  function toast(text, ms) {
    if (!toastEl) {
      if (!document.body) return;
      toastEl = document.createElement('div');
      toastEl.id = 'tvb-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.className = 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = ''; }, ms || 1600);
  }
  function noteBlocked(what) {
    blockedCount++;
    toast('Blocked ' + (what || 'ad') + '  (' + blockedCount + ' on this page)');
  }
  window.__tvb.noteBlocked = noteBlocked;

  // Same-frame reports come straight here instead of via postMessage.
  report = function (what) {
    var now = Date.now();
    if (now - lastReport < 300) return;
    lastReport = now;
    noteBlocked(what);
  };

  function drawCursor() {
    if (!cur.el) return;
    cur.el.style.transform = 'translate(' + Math.round(cur.x) + 'px,' + Math.round(cur.y) + 'px)';
    cur.el.className = cursorOn && !menuEl ? '' : 'off';
  }
  function setCursor(on) {
    cursorOn = on;
    drawCursor();
    broadcast({ tvb: 'state', cursor: cursorOn, off: disabled });
    toast(on ? 'Cursor on: arrows move, OK clicks' : 'Cursor off: arrows go to the page');
  }

  function moveCursor(code, repeat) {
    var now = Date.now();
    var held = repeat || (code === cur.lastCode && now - cur.lastKey < 180);
    cur.speed = held ? Math.min(cur.speed + 4, 48) : 12;
    cur.lastKey = now; cur.lastCode = code;
    var dx = code === KEY.LEFT ? -cur.speed : code === KEY.RIGHT ? cur.speed : 0;
    var dy = code === KEY.UP ? -cur.speed : code === KEY.DOWN ? cur.speed : 0;
    var nx = cur.x + dx, ny = cur.y + dy;
    var maxX = innerWidth - 4, maxY = innerHeight - 4;
    // Pushing against an edge scrolls whatever is under the cursor.
    var sx = nx < 0 ? nx : nx > maxX ? nx - maxX : 0;
    var sy = ny < 0 ? ny : ny > maxY ? ny - maxY : 0;
    cur.x = Math.max(0, Math.min(maxX, nx));
    cur.y = Math.max(0, Math.min(maxY, ny));
    if (sx || sy) scrollAt(cur.x, cur.y, sx * 3, sy * 3);
    drawCursor();
    moveAt(cur.x + 1, cur.y + 1);
  }

  function goTo(text) {
    text = (text || '').trim();
    if (!text) return;
    var url;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) url = text;
    else if (/^[^\s]+\.[^\s]{2,}$/.test(text)) url = 'https://' + text;
    else url = 'https://duckduckgo.com/?q=' + encodeURIComponent(text);
    location.href = url;
  }

  function closeMenu() {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    menuItems = [];
    drawCursor();
  }
  function focusMenu(i) {
    menuIdx = (i + menuItems.length) % menuItems.length;
    menuItems[menuIdx].focus();
  }
  function openMenu() {
    if (menuEl || !document.body) return;
    menuEl = document.createElement('div');
    menuEl.id = 'tvb-menu';
    var input = document.createElement('input');
    input.type = 'text';
    input.value = onHome ? '' : location.href;
    input.placeholder = 'Address or search';
    input.setAttribute('autocomplete', 'off');
    // Read-only until OK is pressed, so moving onto it doesn't pop up the TV keyboard.
    input.readOnly = true;
    input.addEventListener('blur', function () { input.readOnly = true; });
    menuEl.appendChild(input);
    menuItems = [input];

    var row = document.createElement('div');
    menuEl.appendChild(row);
    function btn(label, fn) {
      var b = document.createElement('button');
      b.textContent = label;
      b.__tvbAction = fn;
      row.appendChild(b);
      menuItems.push(b);
    }
    btn('Go', function () { goTo(input.value); });
    btn('← Back', function () { closeMenu(); history.back(); });
    btn('Forward →', function () { closeMenu(); history.forward(); });
    btn('Reload', function () { location.reload(); });
    btn('Home', function () { location.href = HOME; });
    if (!onHome) {
      btn('★ Bookmark', function () {
        location.href = HOME + '#add=' + encodeURIComponent(location.href) +
          '&t=' + encodeURIComponent(document.title || location.hostname);
      });
      btn('Ad blocking here: ' + (disabled ? 'OFF' : 'ON'), function () {
        lsSet('tvb-off', disabled ? null : '1');
        location.reload();
      });
    }
    if (!onHome) {
      btn(theaterActive || theaterEl ? 'Exit full screen' : 'Full-screen video', function () {
        closeMenu(); toggleTheater();
      });
      btn('Cursor: ' + (cursorOn ? 'ON' : 'OFF'), function () { closeMenu(); setCursor(!cursorOn); });
    }
    btn('Close', closeMenu);

    var hint = document.createElement('div');
    hint.className = 'tvb-hint';
    hint.textContent = 'Hold OK: this menu · Back: back / exit full screen · CH ▲▼: scroll · ' +
      'Play/Pause: video · Blocked on this page: ' + blockedCount;
    menuEl.appendChild(hint);

    document.body.appendChild(menuEl);
    drawCursor();
    focusMenu(1);
  }
  function menuKey(code) {
    var active = document.activeElement;
    var inInput = active === menuItems[0];
    if ((code === KEY.BACK || code === KEY.CANCEL) && inInput && !active.readOnly) {
      active.blur(); active.focus(); return true;
    }
    if (code === KEY.RED || code === KEY.BACK || code === KEY.CANCEL) { closeMenu(); return true; }
    if (code === KEY.DONE) { if (inInput) goTo(active.value); return true; }
    if (code === KEY.ENTER) {
      if (inInput && active.readOnly) {
        // Open the TV keyboard: editable again, then re-focus.
        active.blur();  // the blur handler re-locks it, so unlock after
        active.readOnly = false;
        active.focus();
        try { active.setSelectionRange(active.value.length, active.value.length); } catch (e) {}
      } else if (inInput) goTo(active.value);
      else if (active && active.__tvbAction) active.__tvbAction();
      return true;
    }
    if (code === KEY.UP) { focusMenu(0); return true; }
    if (code === KEY.DOWN) { if (inInput) focusMenu(1); return true; }
    if (code === KEY.LEFT) { if (inInput) return false; focusMenu(menuIdx - 1); return true; }
    if (code === KEY.RIGHT) { if (inInput) return false; focusMenu(menuIdx + 1); return true; }
    return true;
  }

  function toggleTheater() {
    if (theaterActive || theaterEl) {
      theaterOff();
      broadcast({ tvb: 'theaterOff' });
      theaterActive = false;
      return;
    }
    var v = largestVideo();
    if (v) { theaterOn(v); theaterActive = true; return; }
    broadcast({ tvb: 'theaterQuery' });
    setTimeout(function () { if (!theaterActive) toast('No video found on this page'); }, 600);
  }

  // OK is click on a short press and the menu on a long one, so it acts on release.
  var LONG_PRESS_MS = 650;
  var enter = { timer: 0, long: false, src: null };
  function enterDown(src) {
    if (enter.timer || enter.long) return;  // auto-repeat while held
    enter.src = src;
    enter.timer = setTimeout(function () {
      enter.timer = 0;
      enter.long = true;
      openMenu();
    }, LONG_PRESS_MS);
  }
  function enterUp(src) {
    if (enter.long) { enter.long = false; return true; }
    if (!enter.timer) return false;
    clearTimeout(enter.timer);
    enter.timer = 0;
    src = src || enter.src;
    if (cursorOn) clickAt(cur.x + 1, cur.y + 1);
    else if (src && src !== window) { try { src.postMessage({ tvb: 'enter' }, '*'); } catch (e) {} }
    else synthEnter();
    return true;
  }

  // Returns true when the key was used. fromFrame is the sending frame's window, if any.
  function handleKey(code, repeat, fromFrame) {
    if (menuEl) {
      if (code === KEY.ENTER && (enter.long || enter.timer)) return true;  // still held from opening
      return menuKey(code);
    }
    // The start page drives its own keys; only the Red menu is shared.
    if (onHome && code !== KEY.RED) return false;
    var editing = !fromFrame && isEditable(document.activeElement);
    if (code === KEY.ENTER) {
      if (editing) return false;
      enterDown(fromFrame || window);
      return true;
    }
    if (code === KEY.BACK) {
      if (editing) { document.activeElement.blur(); return true; }
      if (theaterActive || theaterEl) { toggleTheater(); return true; }
      history.back();
      return true;
    }
    switch (code) {
      case KEY.RED: openMenu(); return true;
      case KEY.GREEN: setCursor(!cursorOn); return true;
      case KEY.YELLOW: history.back(); return true;
      case KEY.BLUE: toggleTheater(); return true;
      case KEY.PLAYPAUSE: sendMedia('toggle'); return true;
      case KEY.PLAY: sendMedia('play'); return true;
      case KEY.PAUSE: sendMedia('pause'); return true;
      case KEY.STOP: sendMedia('stop'); return true;
      case KEY.FF: sendMedia('ff'); return true;
      case KEY.RW: sendMedia('rw'); return true;
      case KEY.CHUP: scrollAt(cur.x, cur.y, 0, -innerHeight * 0.8); return true;
      case KEY.CHDOWN: scrollAt(cur.x, cur.y, 0, innerHeight * 0.8); return true;
    }
    if (onHome || !cursorOn) return false;
    if (ARROWS[code]) {
      if (editing && (code === KEY.LEFT || code === KEY.RIGHT)) return false;
      moveCursor(code, repeat);
      return true;
    }
    return false;
  }
  function sendMedia(a) {
    mediaAction(a);
    broadcast({ tvb: 'media', a: a });
  }

  var swallowed = {};
  window.addEventListener('keydown', function (e) {
    if (e.__tvbSynth) return;
    if (handleKey(e.keyCode, e.repeat, null)) {
      swallowed[e.keyCode] = 1;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener('keyup', function (e) {
    if (e.__tvbSynth || !swallowed[e.keyCode]) return;
    delete swallowed[e.keyCode];
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.keyCode === KEY.ENTER) enterUp(window);
  }, true);

  onRoot(function () { addStyle(UI_CSS, 'tvb-ui'); });
  onReady(function () {
    addStyle(UI_CSS, 'tvb-ui');
    if (onHome) return;
    cur.x = innerWidth / 2; cur.y = innerHeight / 2;
    cur.el = document.createElement('div');
    cur.el.id = 'tvb-cursor';
    cur.el.innerHTML =
      '<svg width="34" height="34" viewBox="0 0 24 24"><path d="M4 2l15 10.5-6.6 1.2 3.9 7.3-2.8 1.5' +
      '-3.9-7.4L4 20z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cur.el);
    drawCursor();
    var shown = +(lsGet('tvb-hints') || 0);
    if (shown < 3) {
      lsSet('tvb-hints', String(shown + 1));
      toast('Hold OK for the menu · Back goes back · CH ▲▼ scrolls', 4000);
    }
    if (disabled) toast('Ad blocking is off for this site (hold OK, then turn it on)', 3000);
  });
})();
