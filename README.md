# Speis

Speis tracks the food in a household's pantry, fridge, and freezer. It is a PWA with a Litestar backend and a React frontend. See [the design](docs/design.md) and [the technical design](docs/technical-design.md).

## Set up

You need [mise](https://mise.jdx.dev) and Docker.

```sh
mise install          # Python, Node, uv, pnpm, lefthook
lefthook install      # git hooks
```

`mise.toml` sets development values for every setting and turns on `DEV_LOGIN`. The login page then shows a **Dev sign-in** form that signs you in as a local user with the name you type, without Google. The app refuses to start with `DEV_LOGIN` when `PUBLIC_URL` is not `localhost`, so production cannot enable it.

To sign in with Google locally, create an OAuth client with the redirect URI `http://localhost:5173/api/auth/google/callback` and put its credentials in a `.env` file in the repository root:

```sh
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

## Run

```sh
mise run dev
```

This starts Postgres on port 54329, runs the migrations, and starts the backend on port 8000 and Vite on http://localhost:5173. Vite forwards `/api` to the backend.

## Check

```sh
mise run check
```

This runs everything CI runs: type generation, Ruff, Pyright, Biome, `tsc`, the translation key check, pytest, and Vitest.

## Regenerate the API types

The backend defines the API. After you change a route or a msgspec struct, run:

```sh
mise run gen-api
```

It writes `frontend/src/api/openapi.json` and `frontend/src/api/schema.d.ts`. Commit both. The pre-commit hook runs it for you when you commit a change under `backend/src/`, and CI fails when the committed files are out of date.

## Build the image

```sh
docker build -t speis .
```

During `pnpm build`, TanStack Start prerenders the homepage, Impressum and privacy policy in German and English. English URLs start with `/en`. Start also generates a separate `app.html` shell for client-side routes, a sitemap, `robots.txt` and `version.json`. Workbox then precaches the generated HTML for offline use.

Docker copies only `frontend/dist/client` into the runtime image. Litestar serves these files and the API. Production needs no Node.js or TanStack Start server. For a local preview, run `pnpm build && pnpm preview` in `frontend/`.

Canonical links, social previews and the sitemap default to `https://speis.jsorial.com`. For another deployment, pass `--build-arg SITE_URL=https://your-domain.example` to Docker or set `SITE_URL` when running `pnpm build`. Use the same origin as the runtime `PUBLIC_URL`.

The container runs the migrations on start and serves the app on port 8000. It needs `DATABASE_URL`, `PUBLIC_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `COOKIE_SECRET`. Receipts by email also needs `EMAIL_INGEST_SECRET` and `EMAIL_INGEST_MAIL_DOMAIN`, and the mail worker in [`mail/`](mail/README.md). The daily reminder needs `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. To make a pair, run `uv run vapid --gen && uv run vapid --applicationServerKey` in `backend/`: the printed Application Server Key is `VAPID_PUBLIC_KEY`, and `sed '1d;$d' private_key.pem | tr -d '\n'` is `VAPID_PRIVATE_KEY`.
