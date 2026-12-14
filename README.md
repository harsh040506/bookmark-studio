<div align="center">

<img src="public/icons/icon-192.png" width="80" height="80" alt="">

# Bookmark Studio

### You saved it for a reason. Now you can find it.

A free, private bookmark manager that runs in your browser or as a Windows app. Bring in years of bookmarks from any browser or service,<br>
then search them properly, see every page at a glance, and clear out the dead links and duplicates.

[![CI](https://github.com/harsh040506/bookmark-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/harsh040506/bookmark-studio/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-1f1e1d)](LICENSE)
[![Version 7.0.0](https://img.shields.io/badge/version-7.0.0-1f1e1d)](CHANGELOG.md)

**[Open the app](https://bookmark-studio-app.vercel.app)** · [Get the extension](#the-browser-extension) · [Windows app](#the-windows-app) · [Run it yourself](#on-your-own-computer) · [Privacy](https://bookmark-studio-app.vercel.app/privacy)

No account · No tracking · No cloud AI · Works offline

<br>

<img src="docs/media/showcase-demo.gif" width="880" alt="A walk-through of a real library in Bookmark Studio: a folder of AI startups shown as page previews, a search for 'agents' that reads the pages themselves, Daylight and a personal project opened in the side panel, and the folder switching between masonry, list and grid layouts.">

</div>

<br>

## Sound familiar?

You have been saving pages for years. Some are in Chrome, some in Firefox on an old laptop, some in Pocket or Raindrop or a notes app. And when you need one:

- **You can't remember what it was called.** Browser search only reads titles, and you remember what the page was *about*.
- **It's gone.** The site moved or shut down, and you find out the day you need it.
- **It's there three times,** in three folders, under three different names.
- **Everything looks the same.** A wall of blue links and tiny icons gives your memory nothing to hold on to.

So the bookmarks bar turns into a junk drawer, and you stop trusting it. Bookmark Studio is built to make that drawer useful again.

## What it does about it

| When this happens | Bookmark Studio |
| --- | --- |
| Your bookmarks are spread across browsers and apps | Imports from **34 sources**, including every major browser, Pocket, Instapaper, Omnivore, Raindrop, Pinboard, Karakeep, Linkwarden, Toby, OneTab, Notion and plain CSV. It shows exactly what will arrive first, and any import can be undone. |
| Saving a page means a trip to the bookmark manager | **Saves in one click** from the toolbar, the right-click menu or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>, straight into a folder with tags and a note. |
| You remember the idea, not the title | Searches the **text of the page itself**, forgives typos, understands filters like `site:github.com`, `kind:video` or "saved last month", and can **search by meaning** on your own device. |
| A list of links tells you nothing | Shows **every page as a preview**, in a grid, masonry or compact list. Only what's on screen is drawn, so big libraries stay smooth. |
| Links have quietly died | **Checks every link**, flags dead and moved pages, and finds the Internet Archive's copy. |
| Duplicates pile up | **Finds and merges duplicates** in one step, and the merge can be undone. |
| You want help sorting it all | **Connects to Claude**, so you can ask what you saved about a topic or have Claude tag and file things. Off until you switch it on. |
| You're worried about where your data goes | Keeps your library **on your device**, in your browser or in the Windows app. No account, no server holding your bookmarks, no analytics, no cloud AI. |

<table>
<tr>
<td width="50%"><img src="docs/media/v7-search-operators.webp" alt="Dark mode: the search tag:design colour:blue is:live finds 126 bookmarks, shown as a grid of bright blue page previews such as Lusion, Canvas UI, Cavalry and Muzli."></td>
<td width="50%"><img src="docs/media/v7-detail-panel.webp" alt="The detail panel for Muzli, a design inspiration hub: a large page image, Open and Copy link buttons, the page's own description, tags, a note field and highlights."></td>
</tr>
<tr>
<td><sub><b>Search what pages say, and how they look.</b> <code>tag:design colour:blue is:live</code> narrows 1,155 bookmarks to 126.</sub></td>
<td><sub><b>Everything about a page in one place:</b> preview, its own description, tags, notes and highlights.</sub></td>
</tr>
</table>

## A real library

1,155 bookmarks in 102 folders, gathered over years of reading about design, AI and the web. One import, and every page arrived with its picture, its own description and its tags.

<img src="docs/media/v7-colour-purple.webp" alt="The search colour:purple over a library of 1,155 bookmarks: 202 results in the masonry layout, from Lab Pro and Natively to BuildShip and Postman, every preview in shades of purple.">

<p align="center"><sub><b>Search by colour.</b> Type <code>colour:purple</code> and every purple page comes up, in any folder.</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/media/v7-colour-mosaic.webp" alt="Five colour searches side by side: purple, blue, green, orange and pink, each a column of page previews in that colour."></td>
<td width="50%"><img src="docs/media/v7-three-layouts.webp" alt="The same library in the three layouts: Grid, Masonry and List."></td>
</tr>
<tr>
<td><sub><b>Colours come from each page's own picture,</b> worked out on your device.</sub></td>
<td><sub><b>Grid, Masonry or List.</b> Press <kbd>1</kbd>, <kbd>2</kbd> or <kbd>3</kbd> to switch.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/media/v7-agencies-dark.webp" alt="Dark mode: a folder of design and creative agency websites as a grid of large, bold page previews."></td>
<td width="50%"><img src="docs/media/v7-award-winning.webp" alt="A folder of award-winning, experimental websites in the light theme: Atlas, Mosby's Files, Bruno Simon, Persepolis Reimagined and more."></td>
</tr>
<tr>
<td><sub><b>Dark mode,</b> following your system or your choice.</sub></td>
<td><sub><b>Every page as a preview,</b> so you recognise it before you read it.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/media/v7-list-health.webp" alt="Dark mode: a folder of AI labs as a compact list, with each page's summary, folder and date, and Moved badges on pages that now redirect."></td>
<td width="50%"><img src="docs/media/v7-palette.webp" alt="The command palette open over the library, listing places to go and actions such as adding a link, importing and exporting."></td>
</tr>
<tr>
<td><sub><b>List</b> fits more on screen. "Moved" and "Dead" mark links that changed.</sub></td>
<td><sub><b>The command palette</b> (<code>Ctrl K</code> or <code>⌘ K</code>) jumps to any bookmark, folder or command.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/media/v7-rediscover.webp" alt="The Rediscover view: older bookmarks brought back as page previews, some marked Dead or Moved."></td>
<td width="50%"><img src="docs/media/v7-needs-review.webp" alt="Dark mode: the Needs review view, listing 171 bookmarks that need a look, such as dead or moved links."></td>
</tr>
<tr>
<td><sub><b>Rediscover</b> brings back pages you saved and forgot.</sub></td>
<td><sub><b>Needs review</b> gathers what needs a look in one place.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/media/v7-look-alikes.webp" alt="Look-alikes for one bookmark: 34 pages whose pictures look like it, from Mockups Design and Kibo UI to CNBC and DealBook."></td>
<td width="50%"><img src="docs/media/v7-multi-select.webp" alt="Dark mode: three bookmarks selected in a folder, with a bar at the bottom to act on them together."></td>
</tr>
<tr>
<td><sub><b>Find look-alikes:</b> pages whose pictures look like this one, matched on your device.</sub></td>
<td><sub><b>Select many</b> with <kbd>Ctrl</kbd> or <kbd>Shift</kbd> and act on them at once.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/media/v7-filters.webp" alt="The Filters menu open over the library."></td>
<td width="50%"><img src="docs/media/v7-import.webp" alt="The Import bookmarks dialog: drop an export from any of 34 sources, and nothing leaves the browser."></td>
</tr>
<tr>
<td><sub><b>Filters</b> narrow the library in a couple of clicks.</sub></td>
<td><sub><b>Import from 34 sources.</b> Nothing leaves your browser.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/media/v7-shortcuts.webp" alt="Dark mode: the keyboard shortcuts sheet."></td>
<td width="50%"><img src="docs/media/v7-background.webp" alt="Dark mode: the Background settings, with switches for reading each page, capturing screenshots, sharing one library with the extension and checking links."></td>
</tr>
<tr>
<td><sub><b>Keyboard shortcuts</b> for everything. Press <kbd>?</kbd> to see them.</sub></td>
<td><sub><b>Background work you control:</b> page reading, screenshots and link checks, each with its own switch.</sub></td>
</tr>
</table>

<img src="docs/media/v7-light-and-dark.webp" alt="The same detail panel shown half in the light theme and half in the dark theme, split on a diagonal.">

<p align="center">
  <img src="docs/media/showcase-mobile-light.webp" width="300" alt="Bookmark Studio on a phone: a folder as a two-column grid of previews.">
</p>

## Start in a minute

1. **Export your bookmarks.** In Chrome, open the bookmark manager (`Ctrl Shift O`), click **⋮**, then **Export bookmarks**. Every browser has the same option.
2. **[Open Bookmark Studio](https://bookmark-studio-app.vercel.app)** and drop the file anywhere on the page.
3. **Check the preview, import, and search.**

### Or try the sample library first

Not ready to bring your own? Load the **sample library** from the welcome screen: 89 real links across a dozen folders, so you can try everything first. It comes out again in one click.

<p align="center">
  <img src="docs/media/demo.gif" width="760" alt="A walk-through of the sample library: searching for 'typografy' finds typography pages, typing kind:video shows only videos, a bookmark opens in a side panel, and the library switches between grid, masonry and list layouts.">
</p>

<table>
<tr>
<td width="50%"><img src="docs/media/welcome-light.webp" alt="The first-run screen: import your bookmarks, try a sample library, or connect the extension."></td>
<td width="50%"><img src="docs/media/search-light.webp" alt="Searching for the misspelled word 'typografy' finds Google Fonts and Typewolf, with a note that it searched for typography instead."></td>
</tr>
<tr>
<td><sub><b>The first screen:</b> import, try the sample, or connect the extension.</sub></td>
<td><sub><b>Typos forgiven.</b> "typografy" finds typography, and it tells you it corrected you.</sub></td>
</tr>
<tr>
<td><img src="docs/media/detail-light.webp" alt="The detail panel for Quanta Magazine: a large preview, the page's own description, tags, a note field and highlights."></td>
<td><img src="docs/media/mobile-light.webp" alt="The sample library on a phone, showing a folder of bookmarks as a two-column grid of previews."></td>
</tr>
</table>

## Four ways to use it

It's the same app every way. Pick whichever suits you.

### The website

Nothing to install. Import, search, organise, tag and export. Install it from the address bar and it works offline like a regular app.

A web page can't read other websites on its own, so page previews, link checks and full-text search need the extension, the Windows app or the local server. The app tells you plainly which one you're using and what each adds.

### The browser extension

For Chrome, Edge, Brave, Arc, Opera, Vivaldi and Firefox 128 or newer. It adds previews, link checks and full-text search, and **keeps your browser's bookmarks in sync both ways**: star a page in Chrome and it appears here; tidy it here and Chrome follows. With the extension installed, the website gets every capability too, and **the website and the extension share one library**.

Installing asks only for your bookmarks. Permission to read the pages in your library is asked for the first time it's needed, so the install prompt doesn't warn about access to every website.

In Chrome and other Chromium browsers, the extension keeps filling in your library with no window open, even after the browser restarts, and stops once everything is done.

**Chrome, Edge and other Chromium browsers:** [download the extension](https://bookmark-studio-app.vercel.app/bookmark-studio-extension.zip) (also in the app under **Settings → Connections**). Unzip it, open `chrome://extensions`, turn on **Developer mode**, and choose **Load unpacked**.

**Firefox:** [download the Firefox build](https://bookmark-studio-app.vercel.app/bookmark-studio-extension-firefox.zip), open `about:debugging`, choose **This Firefox → Load Temporary Add-on**, and pick the zip. Firefox removes an add-on loaded this way when it restarts. To keep it, install a signed copy instead (below).

<details>
<summary><b>A Firefox install that stays</b> (free, takes five minutes once)</summary>

Firefox only keeps add-ons that Mozilla has signed. Signing for your own use is free and publishes nothing: Mozilla checks the files and hands back an `.xpi` that installs like any add-on.

1. Sign in at [addons.mozilla.org](https://addons.mozilla.org) with a Firefox account and open [Manage API keys](https://addons.mozilla.org/developers/addon/api/key/). Generate a key. You get a **JWT issuer** and a **JWT secret**.
2. Either sign on your computer:
   ```bash
   npm install
   npm run build:extension
   WEB_EXT_API_KEY="your issuer" WEB_EXT_API_SECRET="your secret" npm run sign:firefox
   ```
   or, in a fork on GitHub, add the two as repository secrets named `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET`, then run **Actions → Sign Firefox extension → Run workflow** and download the file from the run's page.
3. Open `dist/bookmark-studio-extension-firefox.xpi` in Firefox (**File → Open File**, or drag it onto a window) and choose **Add**.

Mozilla signs each version number once. To sign a newer copy of the same version, raise the version first (see [AGENTS.md](AGENTS.md)).

</details>

### Save in one click

With the extension installed, saving no longer means opening the library:

- **The toolbar button** opens a small save panel for the page you're on: title, folder, tags and a note, with the page already filled in. A page you saved before opens as itself, so you can change its folder or tags instead of saving it twice.
- **Right-click** any page, link or image and choose **Save to Bookmark Studio**. The toolbar button shows a tick when it's in.
- **Save all tabs** in the save panel, or by right-clicking the toolbar button, puts every tab in the window into a new folder named for the moment.
- **Keyboard:** <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> opens the save panel, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> saves the page straight away, <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> opens the library. Change them at `chrome://extensions/shortcuts`, or in Firefox under **Add-ons → ⚙ → Manage Extension Shortcuts**.

Pages saved this way land in the library, not in the browser's own bookmarks.

### Ask Claude about your bookmarks

Connect Claude Desktop or Claude Code to your library and ask it things like *"what did I save about pricing pages last year?"*, *"read the five articles in Reading and tell me which are worth my evening"* or *"sort everything untagged in Design into folders"*. Claude searches with the same engine as the app, reads the saved text of each page, and, if you allow changes, saves, tags, files and tidies. Nothing is deleted outright: the most it does is move things to the trash.

1. In the extension (or the Windows app, below), open **Settings → Claude** and switch on **Let Claude use this library**. Switch on **Allow changes** too if you want Claude to organise.
2. Download the connector from that page (one file, no install) and keep it somewhere permanent. It needs [Node.js](https://nodejs.org) 22 or newer. The Windows app skips this step: its setup runs the connector it already has.
3. Paste the setup shown there into Claude: **Claude Desktop** → Settings → Developer → Edit Config, then restart Claude. **Claude Code** → run the one-line `claude mcp add` command shown.

The connector is a small program Claude starts on your computer. It listens only on `127.0.0.1`, and the extension dials it, so your library never leaves the browser except for what Claude asks for. The two prove to each other that they share the pairing key before anything is answered, so another program or a web page can't use the connection. Claude can call 13 tools: an overview, search, read, folders, tags and smart collections, and, with changes allowed, save, update, folder changes, smart collections and the trash. Claude reaches the library while the browser with the extension, or the Windows app, is open.

To build the connector yourself: `npm run build:mcp` writes `dist/mcp/bookmark-studio-mcp.mjs`.

### The Windows app

Bookmark Studio as a program of its own, with a Start menu entry and its own window. It has everything the local server has (previews, link checks, full-text search, rendered with the Edge that comes with Windows) and needs nothing else installed: no Node.js, no browser extension.

**Get the installer:** on GitHub, open **Actions → Windows app**, pick the latest run that finished with a tick, and download **bookmark-studio-windows** under **Artifacts** (you need to be signed in to GitHub). Unzip it and run `Bookmark-Studio-Setup-…-x64.exe`. To build it yourself on Windows: `npm install`, then `npm run dist:win`, and the installer is in `dist/desktop`.

The installer isn't signed, because a signing certificate costs money, so Windows shows **Windows protected your PC** the first time. Choose **More info → Run anyway**. It installs for your account only, with no administrator prompt, and uninstalls from **Settings → Apps** like any program.

The app saves a backup of your library to **Documents › Bookmark Studio backups** once a day and keeps the last seven; **Settings → Data → Open folder** shows them, and any of them restores through **Import**. The app keeps its own library, separate from the one in your browser. To move a library across, export a backup in one (**Settings → Data**) and import it in the other. It doesn't sync with a browser's bookmarks. **Claude** works here too, with no download: open **Settings → Claude** in the app, switch it on and paste the setup it shows. Claude reaches the library while the app is open.

To try it from the source on any system: `npm install`, then `npm run desktop`.

### On your own computer

Every capability in **any** browser, with previews rendered by headless Chrome or Edge. Needs [Node.js](https://nodejs.org) 22.12 or newer.

```bash
git clone https://github.com/harsh040506/bookmark-studio.git
cd bookmark-studio
npm install
npm start          # opens http://127.0.0.1:5174
```

Or with Docker:

```bash
docker build -t bookmark-studio .
docker run --rm -p 127.0.0.1:5174:5174 bookmark-studio
```

| | Website | Website + extension | Extension | Local server | Windows app |
| --- | :---: | :---: | :---: | :---: | :---: |
| Import, search, organise, export | ✓ | ✓ | ✓ | ✓ | ✓ |
| Works offline, installable | ✓ | ✓ | ✓ | ✓ | ✓ |
| Full-text search, link checks | | ✓ | ✓ | ✓ | ✓ |
| Page previews, offline copies | | ✓ | ✓ | ✓ (headless) | ✓ (headless) |
| Two-way sync with browser bookmarks | | ✓ (on by default) | ✓ | with the extension | |
| One library shared with the extension | | ✓ | ✓ | with the extension | |
| Ask Claude | | ✓ | ✓ | with the extension | ✓ |
| Firefox | ✓ | ✓ (128+) | ✓ (128+) | ✓ | |
| Safari | ✓ | | | ✓ | |

## Everything else it does

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/library-dark.webp">
  <img src="docs/media/library-light.webp" alt="The sample library's Reading folder as a grid of large page previews, with folders in the sidebar.">
</picture>

- **Organise your way:** folders as deep as you like, with a path above each one and a searchable list for moving things; boards and tags; plus smart collections that fill themselves from a saved search. A sparkle marks tags found in the page's own words, so you can tell them from the ones you added.
- **Find by meaning:** switch on **Search by meaning** in Settings → Appearance and "cheap flights" also finds the budget airline you saved under another name. It downloads a 30 MB model ([potion-base-8M](https://huggingface.co/minishlab/potion-base-8M), MIT) from Hugging Face once, then runs on your device. Claude's searches use it too.
- **Find by look:** search by colour, or find pages that look alike, using image fingerprints.
- **Keep the page itself:** offline copies stay readable with the network off.
- **Notes and highlights** on any bookmark.
- **A command palette** (`Ctrl K` or `⌘ K`) for every bookmark, folder and command, and full keyboard control: press `?` for the shortcuts.
- **Save from your phone:** install the website on Android and share a link to Bookmark Studio from any app.
- **Share without uploading:** export to the standard bookmarks file, JSON, CSV or Markdown, or share a view as a single web page with the pictures inside.
- **Paste your library into any AI chat:** **For an AI chat** in Settings → Data (or the command palette) writes a Markdown file with each bookmark's folder, tags, description and your notes, sized to fit a chat window. Export a folder or a search the same way.
- **Rediscover:** a view of bookmarks you saved over three months ago and never opened, in the sidebar once there are any.
- **Backups without remembering:** the Windows app saves a backup file to **Documents › Bookmark Studio backups** every day and keeps the last seven. In a browser, the app offers a backup when you haven't made one for a month. Switch either off in Settings → Data.
- **Undo for everything destructive**, and an activity log of what changed.
- **Light and dark themes**, and reduced motion when your system asks for it.

## Private by design

- **Your library never leaves your device.** It lives in your browser's IndexedDB, or inside the Windows app. There's no account, no sync service and no analytics. When the website and the extension share a library, they swap changes inside the browser.
- **The only network requests go to the sites in your library**, and only when you've connected the extension, the Windows app or the local server. They carry no cookies and no referrer. The one exception is opt-in: switching on search by meaning downloads its model from Hugging Face once.
- **No cloud AI.** Categories come from rules, tags from a list of topics, "similar" from word statistics and "looks like" from image fingerprints. Search by meaning, if you switch it on, runs a small model on your own device. Nothing you save is sent to a model unless you [connect Claude](#ask-claude-about-your-bookmarks) yourself, and then only what Claude reads while you ask it to.

The [privacy page](https://bookmark-studio-app.vercel.app/privacy) explains it in plain language, and [SECURITY.md](SECURITY.md) covers the threat model, including how requests to private network addresses are blocked.

## Questions

<details>
<summary><b>Is it really free?</b></summary>

Yes. It's open source under the MIT licence, with no paid tier and no account.
</details>

<details>
<summary><b>What happens if I clear my browser data?</b></summary>

The library is stored by your browser, so clearing this site's data deletes it. Keep a backup: the app offers one when a month has gone by without one, and **Settings → Data** makes one any time. It's one file you can import anywhere. Clearing browser data doesn't touch the Windows app, which keeps its library on the computer and saves a backup every day.
</details>

<details>
<summary><b>Can I use it on more than one device?</b></summary>

Each browser, and the Windows app, keeps its own library. To move one, export a backup on one device and import it on the other. With the extension, your browser's own bookmark sync (such as Chrome sync) carries your bookmarks between devices.

Within one browser, the website and the extension share a library: while the extension is connected, changes on either side appear on the other.
</details>

<details>
<summary><b>Can I get my bookmarks out again?</b></summary>

Always. Export to the standard bookmarks HTML file that every browser imports, a complete JSON backup, CSV or Markdown.
</details>

<details>
<summary><b>How big a library can it handle?</b></summary>

It's tested at 10,000 bookmarks in folders eight levels deep: importing, searching inside a folder, counting, exporting and syncing with the browser all stay quick. The grid only draws what's on screen, so larger libraries stay smooth, and preview capture never loads more than five pages at once.
</details>

## For developers

```bash
npm install
npm run dev          # app + local API at http://localhost:5173, with hot reload
npm test             # unit tests
npm run check        # TypeScript, client and server
npm run build        # dist/web, dist/extension and dist/extension-firefox (+ zips), dist/server
npm run check:site   # the public pages: tags, links, sitemap, structured data, size budgets
npm run test:smoke   # loads the built extension and website in a real Chrome and drives both
npm run desktop      # builds and opens the Windows app (works on macOS and Linux too, for development)
npm run dist:win     # the Windows installer, in dist/desktop (on Windows; elsewhere it needs Wine)
npm run test:desktop # opens the built app and checks it end to end, Claude included
```

- **Stack:** React 19, Vite 7, TypeScript, Radix primitives and Tailwind for layout; Express and puppeteer-core for the local server. No server framework, no database.
- **Design:** one design system throughout, in [`src/styles`](src/styles), summarised in [docs/DESIGN.md](docs/DESIGN.md). Type is DM Sans, Newsreader and JetBrains Mono; icons are Hugeicons.
- **Architecture:** how one codebase runs as a website, an extension, a local server and a Windows app is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Notes for coding agents are in [AGENTS.md](AGENTS.md).
- **The public pages** (about, privacy, llms.txt, sitemap) are generated from [`site/content.mjs`](site/content.mjs) at build time. Pictures of the app are re-shot from the real thing with `npm run media`.
- **Hosting your own copy:** `npm run build:web` produces a static site in `dist/web`. `vercel.json` is included, so importing the repository into Vercel needs no settings. Set `SITE_URL` to your address so links, previews and the sitemap point at your copy (Vercel's production address is picked up automatically). [docs/HOSTING.md](docs/HOSTING.md) covers the host rules, rollbacks and refreshing link previews.

### Configuration (local server)

All optional.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5174` | Server port |
| `HOST` | `127.0.0.1` | Bind address. Read [SECURITY.md](SECURITY.md) before changing it |
| `ALLOWED_HOSTS` | loopback only | Extra host names the API answers to (comma-separated), for a self-hosted domain or LAN address |
| `CHROME_PATH` | auto-detected | Chrome, Edge or Chromium for screenshots |
| `SCREENSHOT_CACHE_DIR` | `.cache/screenshots` | Where rendered previews are cached |
| `SCREENSHOT_CONCURRENCY` | `3` | Pages loaded at once in the single headless browser (1–5; never more than 5) |
| `SCREENSHOT_RECYCLE_AFTER` | `150` | Captures before the headless browser is closed and restarted, to keep memory flat on long runs |
| `SCREENSHOT_CACHE_MAX_BYTES` | `536870912` (512 MB) | Disk ceiling for the preview cache |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. Logs are one JSON object per line, with web addresses cut to the site name |
| `NO_OPEN` | unset | Set to `1` to stop `npm start` opening a browser |
| `SITE_URL` | Vercel's address | Build time: the public address used in canonical links, previews and the sitemap |

## Contributing

Bug reports, ideas and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and report security problems privately as described in [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). Use it, change it, share it.
