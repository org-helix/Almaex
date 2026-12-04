# almaex

A free study suite for Android, iOS, Windows, macOS and Linux: notes, planning and study systems in one app. Join the shared almaex server with an invite code, or run **your own server**, installed in one tap on a free Vercel account. No ads, no tracking.

- **Join almaex**, the first choice in the app: enter the invite code you were given (valid one hour, for one account), create your account, done. No address to type.
- **Host it myself**: “Install my server” walks you through deploying to Vercel (the Postgres database is created for you), then you paste the address and create your account. Nothing to type in a terminal.
- **Administration**: the first account of a server is its admin. In Settings → Administration, it creates invite codes, sees the accounts and the room their images take, gives a temporary password to someone who forgot theirs, or deletes an account. Everyone can change their password in Settings.
- **Profile**: a few questions after sign-up (level, field, subjects, goals). Each subject gets its own notes folder, a welcome note lists your goals, and the systems that fit your goals are suggested first.
- **Notes**: folders and notes made of blocks, saved automatically.
  - As a list or a grid of cards with the start of each note; Folders or Recent (every folder) at the top level.
  - Swipe a note to edit it (rename, pin to the top, move to another folder) or delete it, with Undo. Hold a folder to rename or delete it.
  - A **trash** keeps deleted notes 30 days: restore, delete for good, or empty it. Deleting a folder sends its notes there.
  - Markdown shortcuts at the start of a line: `# ` `## ` `### ` headings, `- ` list, `1. ` numbered list, `[] ` checkbox, `> ` quote, ` ``` ` code, `---` divider.
  - `/` at the start of a line opens the block menu (Notion style), in French or English: `/titre`, `/todo`, `/code`, `/dessin`…
  - Inline `**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, shown formatted as you type.
  - **Drawings**: a full-screen canvas for a finger or a stylus, five inks that read on both themes, two widths, undo. A drawing made on a tablet shows the same on a phone.
  - Enter continues a list, Enter on an empty item leaves it, Backspace at the start turns a block back into text and then merges it with the one above. Pasted Markdown becomes blocks; any note exports as Markdown.
- **Planning**:
  - **Day**: an hour-by-hour timeline of your time blocks, with the events of your other calendars beside them (overlaps side by side, all-day events on top, a line for now). Tap an hour to plan a block, link it to a task.
  - **Tasks**: quick add, then late, today, upcoming, no date and done. Set a due date and a goal, or “Plan it today” to drop it in the next free hour.
  - **Goals**: why it matters, a target date, and the progress of its tasks.
  - **Calendars, both ways, without OAuth**: paste the iCal address of Google Calendar, Apple or Outlook to see your classes (recurring events, moved occurrences and time zones included); and subscribe any calendar app to your private feed to see your blocks there.
- **Systems**: methods you run again and again, step by step: tasks to tick, timers (they keep counting in the background), things to write, ratings out of 5. Seven templates (Pomodoro, active recall, Feynman, exam preparation, Cornell review, weekly review, project kickoff), on a shelf of blocks drawn in three-quarter view, or your own. Each session is kept; the system shows sessions, this week, days in a row, the average rating and your last ratings.
- French (default) and English, dark (default) and light, in the Helix look: Bricolage Grotesque and Geist, the Helix palette, Lucide icons. Works on phones and tablets, upright or sideways; tablets get a side menu and use their whole width. Ticked tasks, finished sessions and reached goals answer with a short animation and a vibration, following the system's "reduce motion" setting.

## Install

### 1. The app

| System | File |
|---|---|
| Android 7+ | [`almaex-android.apk`](https://github.com/org-helix/almaex/releases/latest/download/almaex-android.apk): open it on the phone and allow the install. |
| iOS | Not published yet (it needs an Apple developer account). Run it from source with Expo Go, see [Development](#development). |
| Windows 10 and 11 | [`almaex-windows-setup.exe`](https://github.com/org-helix/almaex/releases/latest/download/almaex-windows-setup.exe): installs for your account, no administrator rights. |
| macOS 11 or later | [`almaex-macos.dmg`](https://github.com/org-helix/almaex/releases/latest/download/almaex-macos.dmg): drag almaex to Applications. |
| Linux (x86-64) | [`almaex-linux.AppImage`](https://github.com/org-helix/almaex/releases/latest/download/almaex-linux.AppImage): `chmod +x`, then run it. It updates itself from the app. |
| Debian, Ubuntu, Mint | [`almaex-linux.deb`](https://github.com/org-helix/almaex/releases/latest/download/almaex-linux.deb): `sudo apt install ./almaex-linux.deb`. To update, install the new one the same way. |
| Fedora, openSUSE, RHEL | [`almaex-linux.rpm`](https://github.com/org-helix/almaex/releases/latest/download/almaex-linux.rpm): `sudo dnf install ./almaex-linux.rpm` (or `zypper install`). To update, install the new one the same way. |

The desktop downloads are not code-signed yet: Windows SmartScreen asks to confirm (**More info → Run anyway**), and macOS the first time (**System Settings → Privacy & Security → Open Anyway**).

**On the desktop**, Notes sit in three columns (folders, notes, the open note) and are written in Markdown, formatted as you type: `# ` headings, `**bold**`, `- [ ] ` boxes you tick with a click or Ctrl+Enter, drawings with the mouse or a pen. Right-click for actions; drag a note onto a folder to move it. The planning day is drawn across the hours with the mouse. The session token stays in the system keychain.

### 2. Your server

Not needed to join the shared server. To host your own, the app guides you through it (**Host it myself → Install my server**). The same in one click from here:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Forg-helix%2FAlmaex&root-directory=apps%2Fserver&project-name=almaex&repository-name=almaex&products=%5B%7B%22type%22%3A%22integration%22%2C%22protocol%22%3A%22storage%22%2C%22productSlug%22%3A%22neon%22%2C%22integrationSlug%22%3A%22neon%22%7D%5D)

Vercel copies this repository to your GitHub, adds a free Neon Postgres database and deploys `apps/server`. The database tables are created during the build. Then, in the app: **I already have a server**, paste the address (`…vercel.app`) and create your account.

**Create your account right after deploying**: the first account created on a server owns it, and setup is closed afterwards.

The server is a plain Next.js app on any Postgres: it also runs elsewhere (`DATABASE_URL=postgres://… npm run build && npm start` in `apps/server`).

## How it works

```
apps/mobile      Expo (React Native) app, Expo Router
apps/desktop     Native app for Windows, macOS and Linux: Rust and egui, like the other Helix apps
apps/server      Next.js API on Postgres (Drizzle), deployed on Vercel
packages/shared  What the apps share: the note blocks, every editing rule, the API schemas
```

- **Notes** are a list of blocks (`paragraph`, `h1`–`h3`, `bullet`, `numbered`, `todo`, `quote`, `code`, `divider`) with inline Markdown in their text, so a note converts to and from Markdown without loss. The editing rules (shortcuts, Enter, Backspace, `/` menu, paste) are pure functions in [packages/shared/src/blocks.ts](packages/shared/src/blocks.ts), tested once and reused by a future desktop client.
- **Accounts**: passwords hashed with scrypt, the app holds a random bearer token (only its SHA-256 is stored on the server), kept in the phone's keychain. Failed sign-ins are limited to 10 per 15 minutes per email. Setup runs once: the `instance` row it inserts is the lock, and that first account is the admin. Others sign up with an invite code: one account each, one hour, only its SHA-256 stored; wrong codes are limited to 10 per 15 minutes per IP. `MAX_USERS` (default 100) closes sign-up, `IMAGE_QUOTA_MB` (default 8) caps each account's images: the free Neon database holds 1 GB. See [docs/capacite-hebergement.md](docs/capacite-hebergement.md).
- **The shared server** is https://almaex-ten.vercel.app: `GLOBAL_SERVER` in [packages/shared/src/api.ts](packages/shared/src/api.ts) for the mobile app, and in [apps/desktop/src/api.rs](apps/desktop/src/api.rs) for the desktop app. For development, `EXPO_PUBLIC_GLOBAL_SERVER` (mobile) and `ALMAEX_GLOBAL_SERVER` (desktop) point them elsewhere.
- **Planning**: tasks, goals (progress counted from their tasks) and time blocks live on your server. Outside calendars are fetched by the server (kept 10 minutes) and expanded with [ical.js](https://github.com/kewisch/ical.js); your blocks go out as an iCal feed at a private address you can renew. Overlapping items are laid out by `layoutDay` in [packages/shared/src/planning.ts](packages/shared/src/planning.ts).
- **Systems** are a list of steps; a session (run) keeps an answer per step. Templates, scores and streaks are in [packages/shared/src/systems.ts](packages/shared/src/systems.ts).
- **The desktop app** ports the rules it needs to Rust ([apps/desktop/src/rules.rs](apps/desktop/src/rules.rs)). Both implementations read the same fixture ([packages/shared/fixtures](packages/shared/fixtures)) in their tests, so a note written on one opens the same on the other. The system templates come from the server (`/api/templates`).
- **Online-only for now**: the app talks to your server directly. An open note checks every 30 seconds (and when the app comes back to the front) whether another device changed it. Offline editing with sync comes later.

## Development

Requires Node 22 or newer. The app icon is drawn in [apps/mobile/assets/icon/](apps/mobile/assets/icon/) (`make-icons.sh` renders the PNGs with ImageMagick).

```bash
npm install
npm run server   # API on http://localhost:3000, with an embedded database (PGlite, in apps/server/.pglite)
npm run mobile   # Expo: scan the QR code with Expo Go, then use http://<your computer's IP>:3000 as the server
npm test         # editor rules and API tests
npm run check    # type-check the three packages
```

Desktop app (Rust 1.88 or newer; on Linux, the X11/Wayland development libraries listed in `.github/workflows/ci.yml`):

```bash
cd apps/desktop
cargo run              # sign in with the local server's address, http://localhost:3000
cargo test             # rules, editor, drawings (with the shared fixture)
```

After changing [apps/server/src/db/schema.ts](apps/server/src/db/schema.ts), run `npm run db:generate -w @helix-study/server` and commit the new migration in `apps/server/drizzle/`.

Releases: push a tag like `v0.2.0` (bump `version` and `android.versionCode` in [apps/mobile/app.json](apps/mobile/app.json) first). The workflow builds the APK, signs it with the release key from the repository secrets and publishes it.

## License

GPL-3.0-only, see [LICENSE](LICENSE).
