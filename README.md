# Helix Study

A free study suite for Android and iOS: notes today, then planning and study systems. It runs on **your own server**, which you install in one tap on a free Vercel account: no Helix account, no ads, no tracking.

This first version (0.1) is the base and the **Notes** module:

- **Guided setup in the app**: “Install my server” walks you through deploying to Vercel (the Postgres database is created for you), then you paste the address and create your account. Nothing to type in a terminal.
- **Profile**: a few questions after sign-up (level, field, subjects, goals). Each subject gets its own notes folder and a welcome note lists your goals. Planning and Systems will use them too.
- **Notes**: folders and notes made of blocks, saved automatically.
  - Markdown shortcuts at the start of a line: `# ` `## ` `### ` headings, `- ` list, `1. ` numbered list, `[] ` checkbox, `> ` quote, ` ``` ` code, `---` divider.
  - `/` at the start of a line opens the block menu (Notion style), in French or English: `/titre`, `/todo`, `/code`…
  - Inline `**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, shown formatted as you type.
  - Enter continues a list, Enter on an empty item leaves it, Backspace at the start turns a block back into text and then merges it with the one above. Pasted Markdown becomes blocks.
  - Export any note as Markdown with the share button.
- **Planning** (time blocks, tasks, goals, Google Calendar and iCal) and **Systems** (step-by-step methods to follow) are on their way: their tabs are already there.
- French (default) and English, dark (default) and light, in the Helix look.

## Install

### 1. The app

| System | File |
|---|---|
| Android 7+ | [`helix-study-android.apk`](https://github.com/org-helix/helix-study/releases/latest/download/helix-study-android.apk): open it on the phone and allow the install. |
| iOS | Not published yet (it needs an Apple developer account). Run it from source with Expo Go, see [Development](#development). |

### 2. Your server

The app guides you through it (**Install my server**). The same in one click from here:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Forg-helix%2Fhelix-study&root-directory=apps%2Fserver&project-name=helix-study&repository-name=helix-study&products=%5B%7B%22type%22%3A%22integration%22%2C%22protocol%22%3A%22storage%22%2C%22productSlug%22%3A%22neon%22%2C%22integrationSlug%22%3A%22neon%22%7D%5D)

Vercel copies this repository to your GitHub, adds a free Neon Postgres database and deploys `apps/server`. The database tables are created during the build. Then, in the app: **I already have a server**, paste the address (`…vercel.app`) and create your account.

**Create your account right after deploying**: the first account created on a server owns it, and setup is closed afterwards.

The server is a plain Next.js app on any Postgres: it also runs elsewhere (`DATABASE_URL=postgres://… npm run build && npm start` in `apps/server`).

## How it works

```
apps/mobile      Expo (React Native) app, Expo Router
apps/server      Next.js API on Postgres (Drizzle), deployed on Vercel
packages/shared  What both share: the note blocks, every editing rule, the API schemas
```

- **Notes** are a list of blocks (`paragraph`, `h1`–`h3`, `bullet`, `numbered`, `todo`, `quote`, `code`, `divider`) with inline Markdown in their text, so a note converts to and from Markdown without loss. The editing rules (shortcuts, Enter, Backspace, `/` menu, paste) are pure functions in [packages/shared/src/blocks.ts](packages/shared/src/blocks.ts), tested once and reused by a future desktop client.
- **Accounts**: passwords hashed with scrypt, the app holds a random bearer token (only its SHA-256 is stored on the server), kept in the phone's keychain. Failed sign-ins are limited to 10 per 15 minutes per email. Setup runs once: the `instance` row it inserts is the lock.
- **Online-only for now**: the app talks to your server directly. Offline editing with sync comes later.

## Development

Requires Node 22 or newer.

```bash
npm install
npm run server   # API on http://localhost:3000, with an embedded database (PGlite, in apps/server/.pglite)
npm run mobile   # Expo: scan the QR code with Expo Go, then use http://<your computer's IP>:3000 as the server
npm test         # editor rules and API tests
npm run check    # type-check the three packages
```

After changing [apps/server/src/db/schema.ts](apps/server/src/db/schema.ts), run `npm run db:generate -w @helix-study/server` and commit the new migration in `apps/server/drizzle/`.

Releases: push a tag like `v0.2.0` (bump `version` and `android.versionCode` in [apps/mobile/app.json](apps/mobile/app.json) first). The workflow builds the APK, signs it with the release key from the repository secrets and publishes it.

## License

GPL-3.0-only, see [LICENSE](LICENSE).
