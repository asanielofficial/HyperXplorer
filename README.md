![HyperXplorer](brand/banner.png)

# HyperXplorer

A Chromium (Electron) web browser with a classic desktop layout, themed with
[Classic Look](https://github.com/asanielofficial/Classic-Look).

## Run

Needs Node.js 22.12 or newer.

```sh
npm install
npm start        # the first run downloads Electron
npm test         # theme and address bar tests
```

Build installers on the system you are building for:

```sh
npm run dist     # output in dist/
```

## Builds on GitHub

The **Build** workflow runs on pushes to `main`, on pull requests and by hand (Actions > Build > Run workflow).
It tests and builds Windows (setup and portable), macOS (Intel and Apple silicon) and Linux (AppImage).
Download the results from the run's **Artifacts**.

For a release, set `version` in `package.json` and `package-lock.json` (`npm version 0.2.0 --no-git-tag-version`),
commit, then push a matching tag such as `v0.2.0`. The files appear on a draft release for you to publish.

The builds are not signed with a paid certificate. Windows SmartScreen will warn (More info > Run anyway).
On macOS, allow the app under System Settings > Privacy & Security after the first try.

## What is in it

Menu bar, toolbar, address bar, tabs, Favorites and History bars, find in page, zoom, printing, saving,
downloads, view source, developer tools, and Classic Look's Bevel, Gel and Glass themes in light and dark, in seven colors, with the Gel and Glass gloss and reflection effects.

**Toolbars:** drag a bar by its grip to reorder it, share a row, or dock it at the top, bottom or sides (the
Address Bar stays at the top or bottom). Right-click a bar, or use View > Toolbars, to move or hide bars, lock
or reset them, and choose buttons, icon size and labels. Add the current page to the Links bar with its **+**
button; right-click a link to rename, reorder or remove it.

**More to move (0.2.1):** the Tab Bar can sit at the top, bottom or a side, or share a top row with another bar.
The Status Bar and Find Bar move too, and the Favorites/History panel resizes (drag its edge) and switches sides
(drag its title). Right-click the Status Bar to show, hide or reorder its parts. View > Toolbars > Title Bar hides
the title bar; the window buttons then move to the menu bar. **View > Layouts...** applies built-in layouts, saves
your own, and exports or imports them as `.hxlayout.json` files to share between computers.

**Privacy (0.3):** File > New Private Tab (Ctrl+Shift+P) and New Private Window (Ctrl+Shift+N). Private pages are
kept out of History, and their cookies and temporary files are deleted when the last private tab closes.
Ads, trackers and (optionally) cookie banners are blocked using filter lists, which download on first run and
refresh every three days. The shield button turns blocking off for one site; Tools > Allow Pop-ups from This Site
does the same for pop-ups. Tools > Preferences > Privacy changes the lists and the site exceptions.

**Extensions (0.4):** Tools > Manage Extensions... installs from the Chrome Web Store (paste its address, or press
Web Store and use "Add to Chrome" there) or from disk (an unpacked folder, or a `.zip` of one). Extension buttons
appear on the **Extensions** bar, which you can move like any other (View > Toolbars) and which hides itself while
nothing is installed. Extensions do not run in private tabs.

**Upkeep (0.5):**
- *Toolbars snap together:* bars in a row stay snug against each other at any window width. The spare room goes to the Tab Bar, Address Bar or Links (the Menu Bar only takes it when nothing else in its row can use it).
- *Resize toolbars:* where bars share a row, drag the boundary between them to set a width (double-click to reset). It is saved with the layout.
- *Start with:* Preferences > General chooses your home page, the tabs from last time (private tabs are never kept), or a list of pages.
- *Downloads:* choose the folder (or ask each time) in Preferences > General; Tools > Downloads (Ctrl+J) lists them with Open, Show and Cancel.
- *Import Favorites:* Favorites > Import Favorites... finds Chrome, Edge, Brave, Chromium and Vivaldi bookmarks, and reads Firefox backups or any exported bookmarks HTML file from disk.
- *Default browser:* Preferences > General (it also asks once on first run of an installed build). Windows 10 opens its Default apps page for the final choice.
- *Updates:* installed Windows builds and the Linux AppImage check GitHub Releases, download in the background, and ask to restart. Turn it off in Preferences.

**Tabs and pages (0.6):**
- *Tabs:* right-click a tab to pin, duplicate, reload or close it (or the others, or those to the right). Pinned tabs are small, come first and return at the next start. Ctrl+Shift+T reopens a closed tab; Ctrl+Shift+A searches open tabs.
- *Reader View* (View menu, Ctrl+Alt+R) shows a page's article in a clean layout, using Mozilla's Readability. Press it again to go back. *Save as PDF* is in the File menu.
- *Zoom* is remembered for each site.
- *Keyboard:* Preferences > Keyboard rebinds every shortcut (a key already in use moves to the new command). Menus show your keys.
- *Colour:* Preferences > Themes has a custom accent colour picker besides the named colours. The toolbar buttons were already editable (View > Toolbars > Customize).

**Import, local files and passwords (0.8):**
- *Import history:* Favorites > Import from Another Browser... lists each Chrome, Edge, Brave, Chromium, Vivaldi and Firefox profile it finds, with a Bookmarks and a History button. History is read from a copy of the other browser's database, so it can stay open.
- *Local files:* type or paste a path (`/home/me/notes.pdf`, `C:\Users\me\Documents`) in the address bar, use File > Open, drag a file onto the window, or give one on the command line. Folders show an Explorer-style sortable list; PDFs, images, audio, video and text open in the built-in viewers. The installers register HyperXplorer under "Open with" for web, PDF, image and media files.
- *Password manager:* Tools > Passwords (Ctrl+Shift+K). Logins are kept in an AES-256-GCM encrypted vault in the settings folder, protected either by a **master password** (never stored; scrypt) or by the **operating system keychain**, as you choose. An IE-style bar offers to save or update a login after you sign in (never in private tabs, and "Never for this site" is remembered). A key button in the address bar fills a login (Ctrl+Shift+L), and with exactly one saved login a click on the page fills it. On sign-up forms it can suggest a strong password. The manager has search, add/edit, copy, a generator with a strength meter, weak/reused flags, auto-lock, and CSV import (Chrome, Edge, Firefox, Bitwarden formats) and export. Export is plain text, so delete the file after use. Passwords are filled only on the exact site they were saved for, and only on HTTPS (or localhost).

**Tabs, page tools and privacy (0.9):**
- *Tabs:* a tab playing sound shows a speaker button (click to mute); the tab menu also has Mute Tab and Move to New Window (private tabs stay in their window).
- *Screenshots:* File > Screenshot (Ctrl+Shift+S) saves the visible page as PNG, "Screenshot of Whole Page" captures it all (up to 16000 pixels tall), and Copy Screenshot puts the visible page on the clipboard. View > Picture in Picture (Ctrl+Alt+P) pops the playing video out into a small window.
- *HTTPS-only:* Preferences > Privacy. Web addresses typed or followed as http are opened as https first. If the site has no secure version you get a warning page with a "continue" link, which lets that site through for two minutes. Local addresses, IP numbers and one-word names are left alone.
- *Site permissions:* when a site asks for your camera, microphone, location or notifications, tick "Remember my choice" to stop the question coming back. Tools > Site Permissions lists and forgets those choices. Private tabs never remember.
- *Clear on exit:* the same Privacy page can delete history, cookies and cached files each time you close the browser (the start-up tabs and Favorites are kept, and passwords are untouched).

**Tab groups, split view and site data (0.10):**
- *Tab groups:* right-click a tab > Add to New Group (or Add to Group). A coloured chip starts each group: click it to collapse or expand, right-click it to rename, recolour, ungroup or close the group. Grouped tabs stay together. Groups last until the window closes (they are not restored at start-up).
- *Split view:* View > Split View (Ctrl+Alt+S) puts the current tab on the left and a new Home tab on the right. Or right-click another tab > Show Side by Side with Current Tab. Click into either page to make it the active one (the address bar, find and zoom follow it); View > Swap Split Sides flips them; Split View again, or closing either tab, ends it. The sides are always equal width.
- *Cookies and site data:* Tools > Cookies and Site Data lists every site with cookies, lets you remove single cookies, delete everything a site stored (cookies and local storage) or delete all cookies. Cookie values are never shown.
- *Site information:* click the "Internet" zone in the status bar (or Tools > Site Information) to see whether the page is encrypted, how many cookies and blocked trackers it has, and to forget remembered permissions.

**The suite: Mail, Calendar and Contacts (0.13):** a *Suite Bar* sits at the bottom left of the browser (Browser, Mail, Calendar, Contacts). Like every toolbar it can be dragged elsewhere, hidden from View > Toolbars, or locked. Each app opens in its own window, with the same Classic Look theme and sizes, and its own bottom-left buttons to jump between apps. Data is stored in your profile folder (`contacts.json`, `calendar.json`, `mail.json`).
- *Contacts:* groups, search, a detail card, import from .vcf and CSV (Google Contacts and Outlook layouts; duplicates are merged), export to .vcf or CSV, and "Send Email" (opens the composer). People you write to are added automatically and suggested when you type in To/Cc/Bcc.
- *Calendar:* several coloured calendars, Month, Week, Day and Agenda views, events with all-day, location, notes, repeats (daily, weekly on chosen days, monthly, yearly, with an end date or count), delete one occurrence or the whole series, desktop reminders (works while the app runs), .ics import and export, and read-only subscriptions to .ics links (refreshed hourly).
- *Mail:* IMAP and SMTP with presets for Gmail, Outlook, iCloud, Yahoo and Fastmail, or any server. Folders with unread counts, search, reading (HTML mail is shown in a sandbox with scripts and remote pictures blocked, links open in the browser), flag, mark unread, move (drag to a folder), delete (to Trash), compose, reply, reply all, forward, attachments in and out, and a copy of sent mail in Sent. Account passwords are kept in the encrypted password vault (they do not appear in the password manager list); the first account sets the vault up.
- *Not in 0.13 yet:* CalDAV and CardDAV sync, drafts, rich-text composing, and loading remote pictures on request.

**Preferences, tab looks and side bars (0.12):**
- *Preferences* (Tools > Preferences, Ctrl+,; formerly Internet Options) is regrouped into General (home, search, start-up, default browser, updates), Appearance (mode, theme, colour, sizes), Tabs, Privacy (blocking), Security (HTTPS-only, clear on exit, saved-password options, shortcuts to Passwords, Cookies and Site Permissions), Downloads and Keyboard.
- *Tab looks:* Classic (flat, IE 6/7) or Rounded (IE 8/9), tab width 100 to 260 px, and a close button that always shows or only on the active/hovered tab. The Tabs page also puts the tab bar above the toolbars, beside the menu bar, below the toolbars, at the bottom or down the left side.
- *Drag tabs:* drag a tab to reorder it (a marker shows where it lands, and dropping inside a group joins it); drag it well away from the tab strip to open it in a new window.
- *Side bars:* the Favorites/History bar now has four buttons: Favorites, History, Downloads (live progress, click to open, x to cancel) and Notes (a scratchpad saved on this computer). View/Favorites menu: Show Downloads Bar (Ctrl+Shift+J), Show Notes Bar (Ctrl+Alt+N).

**Sizes (0.11):** Preferences > Themes has a Size section with four presets (Compact 85%, Normal, Large 125%, Extra Large 150%) and four sliders:
- *Interface* (75% to 200%) scales everything in the window, the title bar and window frame included, and keeps pages lined up.
- *Text* (80% to 200%), *Icons* (75% to 250%) and *Title bar* (75% to 250%, with the window frame) then adjust those parts on their own.
- View > Larger Interface / Smaller Interface / Normal Interface Size (Ctrl+Alt+Plus, Ctrl+Alt+Minus, Ctrl+Alt+0) change the interface size quickly. They are separate from page zoom (Ctrl+Plus/Minus), and can be rebound under Keyboard.

**Branding (0.7):** the logo is a black-and-violet pair of scimitar blades forming the X, ringed by a gold orbit. It is the app icon, the title-bar icon and the spinner (the ring turns while a page loads). Everything is drawn from `src/shared/brand.js`; `npm run brand` redraws the files in `brand/` (see `brand/brand-sheet.png` for colours and usage).

**Themes:** Tools > Preferences. To add your own, put a `themes.json` (same shape as Classic Look's
`examples/plum.json`) in the folder opened by Tools > Open Settings Folder, then restart.

The themes are [Classic Look](https://github.com/asanielofficial/Classic-Look)'s web library, copied unchanged into
`src/shared/classic-look/` (see the README there for the version and how to update). `src/shared/theme.js` is the only
code that uses it: it turns a choice of Mode, Theme and Color into CSS custom properties for the UI and the built-in
pages. `npm run bundle` builds the copy the UI window loads (`src/shared/theme.bundle.js`).

## Limits

- Mail needs an app password for Gmail, iCloud, Yahoo and Fastmail. Microsoft has turned off plain-password IMAP for personal Outlook.com accounts and many work accounts, and OAuth sign-in is not built in, so those may not connect. Mail was tested against a local test IMAP/SMTP server, not against the real providers.
- No sync. Passwords import from a CSV file only: other browsers' encrypted profiles and cookies are not read. The keychain option needs a working system keyring (on Linux Mint, GNOME Keyring or KWallet); without one only the master password is offered. With a master password, a forgotten password cannot be recovered (the vault can only be deleted).
- Extensions: Electron supports only part of the Chrome extension API. **uBlock Origin itself does not work here**
  (it loads but blocks nothing, so it is not offered); the built-in filter lists do that job. Simple extensions such as
  Dark Reader work. Others may not, and `.crx` files are not accepted (use the Web Store or an unpacked folder/.zip).
- Ad blocking uses downloaded filter lists, not uBlock Origin itself. It is not as thorough (no YouTube ad handling, for example).
- The pop-up blocker allows a pop-up only if you clicked or pressed a key within the last two seconds.
- DRM video (Netflix and similar) will not play in stock Electron.
- Some sign-in pages, Google's among them, may refuse embedded browsers.
- Self-update works only for the Windows installer and the Linux AppImage (not the portable build, macOS or a source checkout), and only for releases you have *published* (not left as drafts) on GitHub. Windows builds are unsigned, so SmartScreen may warn.
- Default browser on Linux needs the AppImage to be integrated with the desktop (for example by AppImageLauncher).
- Firefox bookmarks come from its automatic backups or an export, not directly from its database. Folders are flattened into Favorites.
- Update Electron regularly for Chromium security fixes:
  `npm install --save-dev electron@latest`

## Chromium and Firefox

This build uses Chromium only. Gecko has no supported desktop embedding for an app like this. To get the
same look on Firefox, the route is a `userChrome.css` theme for Firefox itself, which is a separate project.

## License

MIT. See `LICENSE`.
