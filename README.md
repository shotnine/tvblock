# TVBlock

An ad and popup blocker with a remote-control cursor, for streaming and browsing on Samsung Tizen TVs through [TizenBrew](https://github.com/reisxd/TizenBrew).

TizenBrew injects `dist/tvblock.js` into every page and every frame as it is created. It:

- **Blocks popups and popunders.** `window.open` to another site returns a dummy window. New-tab links to other sites are blocked if they are invisible or cover the page, and otherwise open in the same tab.
- **Removes click-jacking overlays,** the invisible layers over video players that turn your first click into an ad.
- **Blocks ad network scripts, frames and requests** from about 5,700 domains: EasyList's popup ad servers plus Peter Lowe's ad server list.
- **Hides common ad slots** with CSS.
- **Adds a remote-control mouse cursor** that clicks into cross-site player frames.

It is not uBlock Origin. A TV page script can't stop requests the way a browser extension can, so for fuller coverage also set the TV's DNS to an ad-blocking resolver such as AdGuard DNS or NextDNS.

## Install

TVBlock runs inside TizenBrew, so install TizenBrew first.

1. In TizenBrew: **Module Manager → Add GitHub module →** `shotnine/tvblock`.
2. Launch **TVBlock** from TizenBrew's home screen.

**Optional home-screen icon:** download `TVBlock.wgt` from [Releases](https://github.com/shotnine/tvblock/releases) and install it with Apps2Samsung (or Tizen Studio). It's a small launcher that opens TizenBrew straight into TVBlock. Do step 1 first, or TizenBrew will say the module wasn't found.

## Remote

Made for the Samsung Smart Remote (no color buttons needed):

| Key | Action |
|---|---|
| Arrows | Move the cursor (speeds up while held); push against an edge to scroll |
| OK | Click under the cursor. With the cursor off, sends Enter to the page |
| **Hold OK** | Menu: address bar, back/forward, reload, home, bookmark, full-screen video, cursor on/off, per-site blocking toggle |
| Back | Exit full screen, close the menu, or go back a page |
| CH ▲ / ▼ | Scroll the page |
| Play/Pause, FF, RW, Stop | Control the main video (FF/RW skip 10 s) |

Turning the cursor off (from the menu) sends arrows to the page, for players that seek with arrow keys.

Remotes with color buttons get shortcuts: 🔴 menu, 🟢 cursor on/off, 🟡 back, 🔵 full-screen video.

On the start page, arrows move between bookmarks, OK opens one, and holding OK deletes it.

## Build

```
node scripts/build.js          # downloads lists, writes dist/, docs/tvblock.js and .build/TVBlock.wgt
NODE_PATH=<dir with playwright>/node_modules node test/run.js
```

The start page lives in `docs/` (GitHub Pages). The full domain list is loaded from jsDelivr at the tag matching `package.json`'s version, so tag each release `v<version>`.

Engine target is Chromium 76 (2021 TVs, Tizen 6.0). The build rejects `?.` and `??`.
