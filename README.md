# Archivist

**Archivist** is a fast, lightweight web deckbuilder for **Grand Archive TCG**.

**Use it at https://archivist.moe/** — no install or sign-up needed.

[Leia em português](README.pt-BR.md)

> Fan project, not affiliated with or endorsed by Grand Archive TCG.

## Features

- **Deckbuilding** with separate Main Deck, Material Deck, Sideboard and Maybeboard (the
  Maybeboard never counts toward legality or competitive exports).
- **Card search** with filters by type, element, cost, rarity, set and more, using the
  [official card database](https://api-docs.gatcg.com/) and official card images.
- **Deck validation** per format (Standard, Pantheon, Draft…), based on the official rules, with
  specific errors and warnings.
- **Import and export**: Omnidex text format, plain text, shareable links and codes, deck images
  for social media and a full JSON backup.
- **Stats**: cost curve, elements, types, rarity, sample hand and draw odds.
- **More tools**: wantlists, binders (collection tracking), tierlists, tournament log,
  Print & Play proxies, a damage counter and TCGplayer reference prices.
- **Works offline** and installs as an app. Your data stays in your browser; an optional account
  (Google or Discord) syncs it across devices.
- English and Brazilian Portuguese.

## Running locally

Requirements: [Bun](https://bun.sh/) 1.2 or newer (Node.js is not needed).

```bash
bun install   # install dependencies for all workspaces
bun run dev   # server on http://localhost:3000 and web app on http://localhost:5173
```

On the first run the server downloads the card catalog from the official API (about a minute);
it is then cached in `apps/server/data/` and refreshed every 24 hours. Every setting is
optional; see [`apps/server/.env.example`](apps/server/.env.example). Accounts, the contact form
and short links need a Supabase project of your own
([`docs/ACCOUNTS.md`](docs/ACCOUNTS.md)); without one, the app runs local-only.

### Commands

| Command | What it does |
| --- | --- |
| `bun run dev` | Server and web app in development mode |
| `bun run start` | Production build served with the API on a single port (http://localhost:3000) |
| `bun run build:static` | Static build with the catalog and prices baked in (used for Vercel) |
| `bun run check` | Type-check, lint, formatting, unit tests and build; **must pass before any change** |
| `bun test` | Unit tests |
| `bun run e2e` | End-to-end tests in headless Edge or Chrome (needs `bun run dev` running) |

## Project structure

```
apps/web/              React + Vite front end
apps/server/           Bun + Elysia server: keeps and serves the official catalog snapshot
api/                   Vercel functions (contact form, usage counts, short-link previews)
packages/core/         Pure domain: cards, decks, rules, stats, import/export
packages/gatcg-api/    Client for the official Grand Archive API
packages/prices-api/   TCGplayer prices (via TCGCSV) and exchange rates
supabase/              Database migrations and checks for optional accounts
e2e/                   End-to-end tests
docs/                  Technical documentation (in Portuguese)
```

## Documentation

The technical docs are written in Brazilian Portuguese:

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): architecture, decisions and conventions
- [`docs/API-INTEGRATION.md`](docs/API-INTEGRATION.md): official API, cache and error handling
- [`docs/GAME-RULES.md`](docs/GAME-RULES.md) and [`docs/DECK-VALIDATION.md`](docs/DECK-VALIDATION.md):
  deck construction rules, sources and validation
- [`docs/IMPORT-EXPORT.md`](docs/IMPORT-EXPORT.md): Omnidex, text, JSON and image formats
- [`docs/PRICES.md`](docs/PRICES.md): reference prices and exchange rates
- [`docs/ACCOUNTS.md`](docs/ACCOUNTS.md): optional accounts and sync
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md): how to deploy
- [`docs/QUALITY.md`](docs/QUALITY.md): tests, performance, accessibility, security
- [`CHANGELOG.md`](CHANGELOG.md): release history

Some code comments mention internal design notes ("spec 09", "Fase 16"); those notes are not
part of this repository, and the docs above describe the resulting behavior.

## Contributing

Bug reports and suggestions are welcome through the [contact form](https://archivist.moe/#/feedback)
or GitHub issues. For code changes, keep `bun run check` passing and add tests for rules,
import/export and persistence changes.

To report a **security issue**, please don't open a public issue: see [`SECURITY.md`](SECURITY.md).

## License

Code under the [MIT License](LICENSE). Grand Archive TCG card names, text and images belong to
their owners and are not covered by this license.

## Credits

Development: maintainer (lead dev; Omnidex). Card data and images from the official Grand Archive API.
