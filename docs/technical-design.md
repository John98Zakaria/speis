# Speis technical design

This document explains how Speis is built. The product behavior lives in [the design draft](design.md). This document does not repeat it.

## Goals that shape the technology

- Adding or using up an item takes less than five seconds, also with a weak signal in the cellar.
- Two phones that change the same stock offline end up with the same stock after they sync.
- One person runs the whole system on one Coolify server, with one app container and one Postgres database.

## Repository layout

The repository is a monorepo. One Dockerfile builds both halves into one image.

```
speis/
├── backend/
│   ├── pyproject.toml               # uv, Python 3.13
│   ├── src/speis/
│   │   ├── app.py                   # Litestar app factory, plugins, static files
│   │   ├── config.py                # settings, parsed once from environment variables
│   │   ├── db/                      # SQLAlchemy models, session setup
│   │   ├── auth/                    # Google sign-in, sessions, origin check
│   │   ├── households/              # households, memberships, invites, guards
│   │   ├── foods/                   # catalog, foods.yaml, search, habits
│   │   ├── stock/                   # commands, pure apply logic, stock queries
│   │   ├── barcodes/                # aliases, Open Food Facts client
│   │   ├── receipts/                # REWE and Kaufland receipt parsing, receipt aliases
│   │   ├── alexa/                   # phase 2
│   │   ├── push/                    # phase 2
│   │   └── cli.py                   # `litestar speis ...` commands
│   ├── migrations/                  # Alembic
│   └── tests/
├── frontend/
│   ├── package.json                 # pnpm, Vite, React 19, TypeScript
│   └── src/
│       ├── routes/                  # TanStack Router, file-based
│       ├── api/openapi.json         # generated, committed
│       ├── api/schema.d.ts          # generated, committed
│       ├── data/                    # API client, mapping to view models, apply.ts, outbox
│       ├── scanner/                 # camera and barcode detection
│       ├── i18n/{de,en}.json
│       └── components/
├── shared/stock-cases.json          # test cases that both apply implementations run
├── compose.yaml                     # local Postgres for development
├── mise.toml                        # tool versions and tasks for both languages
├── lefthook.yml                     # git hooks
├── Dockerfile
└── docs/
```

## Working in a two-language monorepo

Each half uses the native tool of its language. uv manages the backend. pnpm manages the frontend. Neither tool knows about the other. Polyglot build systems such as Nx or Bazel cost more setup than two packages need.

[mise](https://mise.jdx.dev) ties the halves together. It does two jobs:

- It pins the tool versions for everybody, including CI: Python, Node, uv, and pnpm. `mise install` sets up a new machine.
- It defines the tasks. Every task you run is in one file, and a task can depend on tasks of the other half.

```toml
# mise.toml (abridged)
[tools]
python = "3.13"
node = "26"
uv = "0.13"
pnpm = "12"
lefthook = "2"

[env]
LITESTAR_APP = "speis.app:create_app"     # the CLI calls the app factory
DATABASE_URL = "postgresql+asyncpg://speis:speis@localhost:54329/speis"
PUBLIC_URL = "http://localhost:5173"
# ... the other settings with development values
_.file = ".env"                           # git-ignored overrides, such as real Google credentials

[tasks.db]
run = "[ -n \"$CI\" ] || docker compose up -d --wait db"   # CI has its own Postgres service

[tasks.migrate]
dir = "backend"
depends = ["db", "install"]
run = "uv run alembic upgrade head && uv run litestar speis sync-foods"

[tasks.dev]
description = "Backend on :8000 and Vite on :5173, Vite proxies /api"
depends = ["dev:backend", "dev:frontend"]   # mise runs dependencies in parallel

[tasks."dev:backend"]
dir = "backend"
depends = ["migrate"]
run = "uv run litestar run --reload --port 8000"

[tasks."dev:frontend"]
dir = "frontend"
depends = ["install"]
run = "pnpm dev"

[tasks.gen-api]
description = "Regenerate the TypeScript API types from the backend"
depends = ["install"]
run = [
  "cd backend && uv run litestar schema openapi --output ../frontend/src/api/openapi.json",
  "cd frontend && pnpm openapi-typescript src/api/openapi.json -o src/api/schema.d.ts --default-non-nullable false",
]

[tasks.lint]
depends = ["install"]
run = [
  "cd backend && uv run ruff check && uv run ruff format --check && uv run pyright",
  "cd frontend && pnpm biome check && pnpm tsc --noEmit && pnpm check-i18n",
]

[tasks.test]
depends = ["db", "install"]
run = ["cd backend && uv run pytest", "cd frontend && pnpm vitest run"]

[tasks.check]
description = "Everything CI runs"
depends = ["gen-api"]
run = ["git diff --exit-code -- frontend/src/api", { task = "lint" }, { task = "test" }]
```

`install` runs `uv sync --locked` and `pnpm install --frozen-lockfile`. `check` regenerates the types before it lints, so `tsc` never reads a half-written `schema.d.ts`. Postgres listens on port 54329 in development, so it does not collide with another local Postgres on 5432. The tests use a second database, `speis_test`.

The Vite dev server proxies `/api` to `localhost:8000`. The browser then sees one origin in development as in production, so cookies and the origin check behave the same.

CI installs mise with `jdx/mise-action` and runs `mise run check` and `mise run build`. CI and your machine run the same commands.

## Keeping types in sync

The backend is the single source of truth for every type that crosses the API. The msgspec structs in Python define the API. Everything on the TypeScript side is generated from them.

```
msgspec structs (backend/src/speis/**)
      │  litestar schema openapi
      ▼
frontend/src/api/openapi.json       committed
      │  openapi-typescript
      ▼
frontend/src/api/schema.d.ts        committed
      │  imported by openapi-fetch and by app code
      ▼
TypeScript compiler checks every call
```

`mise run gen-api` runs the whole chain. It needs no running server and no database. Litestar builds the schema from the route definitions.

Three checks keep the generated files current:

1. A lefthook pre-commit hook runs `gen-api` when a staged file is under `backend/src/`, and stages the result.
2. CI runs `gen-api` and fails if the generated files differ from the committed files.
3. `tsc --noEmit` then fails on every frontend line that no longer matches the API.

Both generated files are committed. A pull request that changes the API therefore shows the change as a readable diff of `openapi.json`, next to the Python change that caused it.

The frontend never writes an API type by hand. It derives local names from the generated file:

```ts
import type { components } from "./schema";

export type Command = components["schemas"]["Add"] | components["schemas"]["UseUp"]; // ...
export type CommandResult = components["schemas"]["CommandResult"];
```

### What the pipeline carries

A prototype with Litestar 2.25, msgspec 0.23, and openapi-typescript 7.13 confirmed this output:

- A msgspec tagged union becomes a TypeScript union with a literal `type` field, for example `type: "add"`. A `switch (command.type)` is checked for exhaustiveness.
- `Literal[...]` fields become string unions. The error codes in `CommandResult.reason` arrive as `"food_not_found" | "location_not_found" | null`.
- `UUID`, `date`, and `datetime` arrive as `string`, with the format only in a comment.
- A field with a default value arrives as required unless `openapi-typescript` runs with `--default-non-nullable false`. The `gen-api` task sets that flag, so `units` is optional when the frontend sends a command.

`openapi-typescript` 7 builds its output with the TypeScript compiler API. TypeScript 7 is a native compiler without that API, so the frontend stays on TypeScript 6 until `openapi-typescript` supports 7.

### Translations checked by the compiler

Error codes reach the frontend as a string union, so the compiler can check translations too. `i18next` reads its key types from `en.json`. A typed helper translates an error code:

```ts
type ErrorCode = NonNullable<CommandResult["reason"]>;
const errorText = (code: ErrorCode) => t(`errors.${code}`);
```

A new error code in Python without an `errors.<code>` key in `en.json` fails `tsc`. The CI check from [Languages](#languages) then makes sure `de.json` has the same keys.

### What is not shared through the schema

- **Behavior.** The stock `apply` rules exist in Python and in TypeScript. The schema cannot describe behavior, so `shared/stock-cases.json` keeps the two implementations equal. See [The shared test cases](#the-shared-test-cases).
- **Id kinds.** In TypeScript, a household id and a food id are both `string`, so the compiler cannot catch a swapped argument. The backend uses `NewType` for each id kind. On the frontend, the risk is small because most ids flow from one API response into the next request without app code touching them. Branded id types can come later if swapped ids cause a bug.
- **Dates.** `expires_on` stays an ISO date string in the frontend. The UI formats it with `Intl.DateTimeFormat` and does date math with Temporal or `date-fns`. The frontend never converts it to a JavaScript `Date`, which would shift the date across time zones.

## Stack

| Concern | Choice | Reason |
| --- | --- | --- |
| HTTP framework | Litestar | Set by you. |
| Request and response types | msgspec structs | Native to Litestar, fast, and they produce exact OpenAPI schemas, tagged unions included. |
| Database access | SQLAlchemy 2 async with asyncpg, through the Advanced Alchemy plugin | Litestar's supported database path. |
| Migrations | Alembic | Standard with SQLAlchemy. |
| Server | Uvicorn, one worker | One household server needs no more. |
| Frontend | React 19, Vite, TypeScript strict | Set by you. |
| Routing | TanStack Router | Typed route parameters, so `householdId` cannot be missing. |
| Server state | TanStack Query with an IndexedDB persister | The cached stock survives an app restart offline. |
| API client | `openapi-typescript` and `openapi-fetch` | Types come from the backend schema. No hand-written API types. |
| UI components | Tailwind CSS and shadcn/ui | Accessible components that the repo owns as source. |
| Service worker | `vite-plugin-pwa` (Workbox) | Precaches the app shell and writes the manifest. |
| Barcode decoding | `barcode-detector` | Native API on Android, ZXing WebAssembly on iOS. |
| Receipt text | `pypdf` | Pure Python. A REWE eBon and a Kaufland receipt are digital PDFs with a text layer, so they need no OCR. |
| Translations | `react-i18next` | German and English JSON files. |
| Tool versions and tasks | mise | One file pins Python, Node, uv, and pnpm, and defines the tasks for both halves. |
| Git hooks | lefthook | Fast, language-neutral, configured in one YAML file. |
| Python tooling | uv, Ruff, Pyright, pytest | |
| Frontend tooling | pnpm, Biome, Vitest, Playwright | |

## Database schema

Postgres 17 with the `pg_trgm` and `unaccent` extensions. All primary keys are UUIDs. All timestamps are `timestamptz`.

```sql
-- People and households
users (
  id uuid pk,
  google_sub text unique not null,
  email text not null,
  display_name text not null,
  avatar_url text,
  locale text not null check (locale in ('de', 'en')),
  main_household_id uuid not null,
  created_at timestamptz not null,
  onboarded_at timestamptz,             -- null until the welcome steps are done
  digest_time time not null default '08:00',  -- when the daily reminder arrives, household time
  foreign key (id, main_household_id) references memberships (user_id, household_id)
    deferrable initially deferred        -- user and first membership are created in one transaction
)

households (
  id uuid pk,
  name text not null,
  timezone text not null default 'Europe/Berlin',   -- decides what "today" means for expiry
  created_at timestamptz not null
)

memberships (
  user_id uuid references users on delete cascade,
  household_id uuid references households on delete cascade,
  role text not null check (role in ('owner', 'member')),
  notify_expiry boolean not null,
  joined_at timestamptz not null default now(),
  primary key (user_id, household_id)
)

invites (
  code_hash bytea pk,                    -- sha256 of the normalized code; the code is only in the link
  household_id uuid references households on delete cascade,
  created_by uuid references users on delete cascade,
  created_at timestamptz not null,
  expires_at timestamptz not null,       -- seven days after creation
  used_at timestamptz,
  used_by uuid references users on delete set null
)

sessions (
  token_hash bytea pk,                   -- sha256 of the cookie value
  user_id uuid references users on delete cascade,
  created_at timestamptz not null,
  last_seen_at timestamptz not null,
  expires_at timestamptz not null
)

-- Foods
foods (
  id uuid pk,                            -- built-in foods: uuid5(namespace, key), stable across deploys
  key text unique,                       -- 'milk' for built-in foods, null for custom foods
  household_id uuid references households on delete cascade,   -- null for built-in foods
  name_de text not null,                 -- a custom food stores the typed name in both
  name_en text not null,
  short_de text not null,                -- two-letter tile label, "Mi"
  short_en text not null,
  aliases text[] not null default '{}',
  category text not null,                -- one of the catalog categories
  location_kind text not null,           -- fridge, freezer, pantry, other
  shelf_life_days jsonb not null,        -- {"fridge": 8, "freezer": 90}
  opened_days int,                       -- shelf life once opened, null if opening changes nothing
  date_kind text not null,               -- use_by or best_before, the default for new lots
  off_categories text[] not null default '{}',
  off_name_words text[] not null default '{}',
  variants text[] not null default '{}', -- varieties the catalog suggests, such as the types of flour
  check ((key is null) = (household_id is not null))   -- built-in xor custom
)

food_terms (                             -- every name and alias, for search and Alexa
  food_id uuid references foods on delete cascade,
  household_id uuid,                     -- copied from foods for the index
  term text not null,                    -- lower(unaccent(name or alias))
  primary key (food_id, term)
)
-- index: gin (term gin_trgm_ops)

food_habits (
  household_id uuid references households on delete cascade,
  food_id uuid references foods on delete cascade,
  default_location_id uuid references locations on delete set null,
  recent_shelf_lives jsonb not null default '{}',   -- {location_id: [days, ...]}, last 5 per location
  add_count int not null default 0,
  last_added_at timestamptz,
  staple boolean not null default true,  -- goes on the shopping list when the last one runs out
  primary key (household_id, food_id)
)

barcode_aliases (
  household_id uuid references households on delete cascade,
  barcode text not null,
  food_id uuid references foods on delete cascade,
  variant text,                          -- the variety the code was last added with
  primary key (household_id, barcode)
)

receipt_aliases (
  household_id uuid references households on delete cascade,
  text text not null,                    -- a receipt line as receipt_text() normalizes it
  food_id uuid references foods on delete cascade,  -- null: the line is not food
  variant text,                          -- the variety the line was last added with
  primary key (household_id, text)
)

-- Stock
locations (
  id uuid pk,
  household_id uuid references households on delete cascade,
  name text not null,
  kind text not null check (kind in ('fridge', 'freezer', 'pantry', 'other')),
  sort_order int not null
)

lots (
  id uuid pk,
  household_id uuid not null references households on delete cascade,
  food_id uuid not null references foods,
  location_id uuid not null references locations,
  expires_on date,
  variant text,                          -- "Schoko": part of the key, null for none
  units int not null check (units > 0),
  level text not null check (level in ('full', 'half', 'low')),   -- of the opened unit
  date_kind text not null check (date_kind in ('use_by', 'best_before')),
  opened_on date,                        -- one unit is open since this day
  needs_review boolean not null default false,
  estimated boolean not null default false,   -- the date is a prediction, shown with "~"
  added_by uuid references users,
  added_at timestamptz not null,         -- client clock of the first add
  last_confirmed_at timestamptz not null,   -- the last add or fridge check
  last_confirmed_by uuid references users,
  unique nulls not distinct (household_id, food_id, location_id, expires_on, variant)
)

events (
  id uuid,                               -- the command id, generated on the client
  seq bigint generated always as identity,   -- insertion order, for history and paging
  household_id uuid not null references households on delete cascade,
  user_id uuid references users,
  source text not null check (source in ('app', 'alexa')),
  kind text not null,                    -- the command type
  payload jsonb not null,                -- the command, plus the lots and list entries before it
  occurred_at timestamptz not null,      -- client clock
  recorded_at timestamptz not null default now(),
  food_id uuid references foods,         -- the food the command is about, for item history
  units int not null default 0,          -- units the command acted on; 0 for a clamped no-op
  lot_expires_on date,                   -- the date of the lot it acted on, for statistics
  undone_by uuid,                        -- the undo event, if any
  primary key (household_id, id)         -- ids are the client's, so another household's id is new here
)
-- index: (household_id, seq), (household_id, food_id, seq)

shopping_entries (
  id uuid pk,
  household_id uuid not null references households on delete cascade,
  food_id uuid references foods on delete cascade,
  text text,                             -- free text for things that are not foods
  quantity int not null check (quantity > 0),
  auto boolean not null,                 -- put there because a staple ran out
  added_by uuid references users,
  added_at timestamptz not null,
  checked_at timestamptz,                -- in the basket
  checked_by uuid references users,
  check ((food_id is null) <> (text is null))
)
-- unique (household_id, food_id) where food_id is not null
-- unique (household_id, lower(text)) where text is not null

recipes (
  id uuid,                               -- generated on the phone, like a command id
  household_id uuid not null references households on delete cascade,
  name text not null,
  servings int not null check (servings > 0),
  steps text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (household_id, id)         -- like events
)

recipe_ingredients (
  household_id uuid,
  recipe_id uuid,                        -- (household_id, recipe_id) references recipes on delete cascade
  position int,                          -- order on the recipe page
  food_id uuid not null references foods on delete cascade,
  amount text not null default '',       -- free text: "500 g", "1 Dose", "4"
  staple boolean not null default false, -- always at home, not counted as missing
  primary key (household_id, recipe_id, position),
  unique (household_id, recipe_id, food_id)
)
```

Two constraints in this schema carry domain rules:

- The composite foreign key on `users` makes it impossible to store a main household that the user is not a member of.
- The unique key on `lots` makes a lot equal to its natural key: one food, in one location, with one expiry date. Two milks with the same date are one lot with `units = 2`. `nulls not distinct` makes "no expiry date" count as one value. This needs Postgres 15 or later.

## Stock changes are commands

Every write to the stock, the shopping list, aliases, custom foods, and staple flags goes through one endpoint:

```
POST /api/households/{household_id}/commands
```

The body is a list of at most 500 commands. The phone sends its whole outbox in one request. Each command is a member of a msgspec tagged union with a `type` field, an `id` generated on the phone, and `occurred_at` from the phone's clock with its UTC offset. "Today" for a command is the date part of `occurred_at`, so the phone's local day counts, not the server's.

Lot commands address a lot by its natural key, `LotKey(food_id, location_id, expires_on, variant)`, never by a database id. A phone that adds milk offline does not know the server id of the lot it creates. With the natural key, the next command for that milk still names the right lot.

`variant` is the lot's variety, such as "Schoko" or "405": stripped text with inner whitespace collapsed, at most 40 characters (`VARIANT_LENGTH`), or null. Text that is empty after stripping is null, and varieties compare exactly, without case folding. The type `Variant` carries the length limit, and the structs that read a variety from outside (`LotKey`, `Add`, `SetVariant`, `LinkBarcode`, `LinkReceiptText`) normalize it in `__post_init__` with `normalize_variant()`. The frontend has the same function, `normalizeVariant()`, and its commands send varieties already normalized. A `LotKey` without `variant` reads as null, so events stored before varieties existed still decode.

| `type` | Fields | Effect |
| --- | --- | --- |
| `add` | `food_id`, `location_id`, `expires_on`, `date_kind`, `units = 1`, `estimated = false`, `variant = null`, `pack_size = null` | Adds units, merging into a lot with the same key. Counts toward the add grid, takes the food off the shopping list (see below), and remembers the shelf life unless the date is an estimate. For a food counted by the piece, `units` counts pieces and `pack_size` is the pieces in one pack: the household remembers it, and the shopping list counts `ceil(units / pack_size)` packs. |
| `use_up` | `lot`, `units = 1` | Eaten. Removes at most the units that exist. The opened unit goes first, so the rest is sealed and full. |
| `discard` | `lot`, `units = 1` | Thrown away. Same rules as `use_up`. |
| `gone` | `lot`, `units = 1` | Gone, and nobody said how. Same rules as `use_up`, but it counts neither as eaten nor as thrown away. The phone sends it for a use by lot a week past its date that nobody answered the "What happened?" prompt for, and the fridge check sends it for **Gone**. |
| `set_level` | `lot`, `level` | `full`, `half`, or `low`. A level below full on a sealed lot opens it today. |
| `open` | `lot`, `opened_expires_on = null` | Marks one unit opened today. If `opened_expires_on` is earlier than the lot's date, that unit splits off into its own lot with the earlier date. The phone computes it as today plus the food's `opened_days`. |
| `freeze` | `lot`, `to_location_id`, `expires_on`, `units = null` | Moves units (all by default) to a freezer with a new estimated date and `best_before`. The phone takes the date from the food's `predicted_days` for that freezer. |
| `move` | `lot`, `to_location_id`, `units = null` | Moves units (all by default). Moving part of a lot moves sealed units. |
| `set_expiry` | `lot`, `expires_on`, `date_kind`, `estimated = false`, `units = null` | Moves the lot to the new key and clears `needs_review`. With `units`, only that many move, sealed units first like `move`, so two jars of one food can carry different dates. A date equal to the lot's own applies to the whole lot, since only the kind or the estimate changes. A typed date for a sealed lot is remembered as this food's shelf life in this place, so the next estimate learns from the correction. |
| `confirm` | `lot` | Still here: sets `last_confirmed_at` and `last_confirmed_by`, for the fridge check. |
| `set_variant` | `lot`, `variant` | Moves the whole lot to the key with the new variety, like `move`, merging into a lot that already has it. The same variety is a no-op with `units: 0`. `open`, `freeze`, `move`, and `set_expiry` keep the lot's variety. |
| `create_food` | `name`, `category`, `location_kind`, `date_kind = best_before` | A custom food. The command id becomes the food id, so the phone can add it right away. |
| `rename_food` | `food_id`, `name` | Renames a custom food of this household, for search too. A built-in food id is `food_not_found`. |
| `set_pack_size` | `food_id`, `pack_size` or null | Counts a custom food of this household by the piece, with `pack_size` pieces in a pack, or by its fill level again with null. Also replaces the pack the household remembers. A built-in food id is `food_not_found`: the catalog's `pack_size` decides for built-in foods. |
| `set_staple` | `food_id`, `staple` | Staple foods go on the shopping list when they run out. Every food is a staple until a member turns it off. |
| `shopping_add` | `food_id` or `text`, `quantity = 1` | Adds an entry, or adds to the quantity of the entry that exists and unchecks it. Text entries match without regard to case. |
| `shopping_check` | `food_id` or `text`, `checked = true` | In the basket, or back out. Checking does not add stock. |
| `shopping_set_quantity` | `food_id` or `text`, `quantity` | Sets how many to buy. An entry that is not on the list stays off it. |
| `shopping_remove` | `food_id` or `text` | Removes the entry. |
| `save_recipe` | `recipe_id`, `name`, `servings`, `steps = ""`, `ingredients` (`food_id`, `amount = ""`, `staple = false`) | Creates the recipe or replaces it entirely, ingredients included. The last save wins. A food listed twice is `invalid_entry`. Recipe ids are unique per household, so an id another household uses makes a new recipe here. |
| `delete_recipe` | `recipe_id` | Deletes the recipe. A recipe that is already gone is a no-op. |
| `undo` | `event_id` | Restores the lots and list entries that event changed to their state before it. |

`link_barcode` (`barcode`, `food_id`, `variant = null`, `pack_size = null`) is described in [Barcode resolution](#barcode-resolution), and `link_receipt_text` (`text`, `food_id` or null, `variant = null`) in [Receipt import](#receipt-import).

The frontend derives its types from the generated schema, for example `components["schemas"]["Add"]`. The `type` values and the error codes reach TypeScript as string unions.

### How the server applies a command

All commands in one request run in one database transaction, in list order. Each command runs in its own savepoint:

1. Insert the event with `on conflict (household_id, id) do nothing`. If no row was inserted, the household has sent the command before; the same id from another household is a new command. The result is `duplicate`, and nothing else happens.
2. Validate what the command names: a food must be built in or belong to the household, and a location must belong to the household. A failure rolls the savepoint back, so a rejected command leaves no event and a retry is rejected again.
3. Lock every lot the command can touch, `touched_keys(command)`, with `select ... for update`.
4. Call the pure function `apply(lots, command, actor, needs_review) -> Outcome(stock, units)`. It has no database or framework code. `needs_review` is true for an `add` without a date when the household and the catalog predict none either.
5. Write the difference: delete, update, and insert lots. A lot whose `units` reaches zero is deleted.
6. Run the effects:
   - `add` updates `food_habits` and fulfils the shopping list: an entry for the food loses `units` from its quantity and goes away at zero, checked or not.
   - `use_up`, `discard`, or `gone` that removes a food's last lot in the household puts the food on the shopping list with `auto = true`, if it is a staple and not on the list yet.
7. Store the command, the touched lots before it, and the touched list entries before it in the event payload. `undo` restores exactly this state. An undo of an event that was already undone changes nothing. `create_food`, `rename_food`, `set_pack_size`, `set_staple`, `link_barcode`, `link_receipt_text`, `save_recipe`, `delete_recipe`, and `undo` itself cannot be undone (`cannot_undo`). The phone undoes a recipe delete by saving the recipe again. Undo does not lower `add_count`.

The response has one result per command:

```python
class CommandResult(Struct):
	id: UUID
	status: Literal["applied", "duplicate", "rejected"]
	reason: Literal["food_not_found", "location_not_found", "invalid_entry", "event_not_found", "cannot_undo", "invalid_barcode"] | None
```

`rejected` is only for commands that can never succeed, for example a `food_id` that does not exist in this household, or a shopping command with both or neither of `food_id` and `text` (`invalid_entry`). The phone drops rejected commands from its outbox and shows a short message. A malformed body, for example `units: 0`, answers `400` for the whole request.

### Rules that make offline phones converge

Two phones can send commands that were written against an older stock. The apply rules accept these commands and clamp them instead of failing:

- `use_up` and `discard` remove at most the units that exist. Two phones that both use up the last milk end with no milk and two events. The second event records `units: 0`.
- A command for a lot that no longer exists is applied as a no-op and recorded as an event.
- `add`, `move`, `freeze`, `open`, `set_expiry`, and `set_variant` merge into the target lot if one already exists with that key. A merge adds the units and keeps the emptier opened unit, the earlier opening date, `use_by` if either lot has it, a typed date over an estimate, the first add, and the latest confirmation.

With these rules, the result never depends on which phone syncs first, except for the order of events in the history. Two commands for the same lot that each assume the lot is still there, such as a move on one phone and a use-up on the other, can still end differently depending on order. Undo restores the state before its event and is therefore order dependent too. It is meant for the item the user just changed.

### The shared test cases

The frontend runs the same `apply` logic for optimistic updates, so an add shows on screen before the server answers. Two implementations of one rule set can drift apart. To prevent this, `shared/stock-cases.json` holds a list of cases, and pytest and Vitest both load the file and run every case. A rule change that updates only one implementation fails CI.

The format:

- `lot_defaults` holds a full lot. Each lot in a case lists only the fields that differ, and a runner merges the defaults in.
- Each case has `name`, `stock` (lots), `command` (the wire format of `POST /commands`), `expected` (lots), and `units`, and optionally `actor` (a key of `actors`, default `anna`) and `needs_review` (default false).
- `stock` and `expected` are sets. Compare them without regard to order.
- Dates and times are strings. A lot copies `occurred_at` from the command unchanged, so string comparison works in TypeScript.

## Read API

```
GET  /api/me                                         user, households with role and member count, main household
PUT  /api/me                                         locale, main household, reminder time ("HH:MM"), onboarded
GET  /api/households/{id}                            household, your role, locations, members
PATCH /api/households/{id}                           rename, owner only
GET  /api/households/{id}/stock                      all lots and shopping entries, with an ETag
GET  /api/households/{id}/foods                      categories, foods with habits and predictions, the add grid
GET  /api/households/{id}/foods/search?q=            trigram search over food_terms
GET  /api/households/{id}/barcodes                   all aliases, for the offline cache
GET  /api/households/{id}/barcodes/{code}/resolve    alias, suggestion, or nothing, with the Open Food Facts product as a hint
GET  /api/households/{id}/events?food_id=&before=&limit=   history, newest first, paged by event id
GET  /api/households/{id}/stats                      rescued this week, this and last month's tallies
GET  /api/households/{id}/waste?month=               the waste log for one month, the current one by default
GET  /api/households/{id}/recipes                    all recipes with their ingredients, by name
POST /api/households                                 create a household
POST /api/households/{id}/invites                    owner only, returns the code and the link
GET  /api/invites/{code}                             household name and inviter, before joining
POST /api/invites/{code}/accept
PATCH /api/households/{id}/members/{user_id}         role, owner only
DELETE /api/households/{id}/members/{user_id}        owner only, or the member themselves
POST /api/households/{id}/locations                  add a location: name and kind
PATCH /api/households/{id}/locations/{location_id}   rename a location or change its kind
PUT  /api/households/{id}/locations/order            all location ids in the new order
DELETE /api/households/{id}/locations/{location_id}  only an empty location, never the last one
GET  /api/health
```

`GET /stock` returns `{lots, shopping}`: every lot and every shopping list entry. A household has a few hundred lots at most, which is a few tens of kilobytes. The phone always fetches the full list, so the app needs no change tracking. The response carries an `ETag`, and an unchanged stock costs a `304`.

`GET /events` returns each event with its kind, user, times, food, `units`, whether it was undone, and the original command. Item detail asks for one food's history with `food_id`. A page holds `limit` events, 50 by default, and `next_before` is the id to pass as `before` for the next page, or null at the end.

`GET /stats` serves the home and household screens. Weeks start on Monday and months on the first, in the household's time zone:

- `rescued_this_week`: units used up this week from lots whose date was at most three days after the day they were used up, overdue lots included.
- `this_month` and `last_month`: units `eaten` (`use_up`), `frozen` (`freeze`), and `thrown_away` (`discard`).

Undone events do not count.

`GET /waste` serves the waste log. `months` holds the tallies of the six months up to the shown one, oldest first, so the screen can compare with the month before and count how many months in a row waste went down. `entries` lists each `discard` of the shown month, newest first, with its event id, food, variety, person, and units. `top` names the three foods thrown away most often in the three months up to the shown one, with a tip: `opened` when at least half of those lots had been opened, otherwise `days`, the typical number of days between buying and throwing away. `gone` never counts as waste, and undone events do not count.

Locations, household names, and members change rarely and need a signal. They use plain REST endpoints and work online only.

## Households

The server creates a user together with a household named after them ("Haushalt von Anna", "Anna's household"), three default locations named in the user's locale (Kühlschrank, Gefrierfach, Vorratskammer, or Fridge, Freezer, Pantry), and an owner membership, in one transaction. Google sign-in and the dev sign-in share this path. The migration that added households gave every existing user a household the same way.

An invite is a single-use code such as `4KQ7-M2XD-9HBF-T3WC`: sixteen Crockford base32 characters, 80 random bits, valid for seven days. That is far past guessing by request, and still short enough to type; codes of eight characters minted before still work until they expire. The household screen shows it to copy and as a link, `/invite/<code>`. People type codes, so the server ignores case and dashes and reads `O` as `0` and `I` and `L` as `1`. `GET /api/invites/{code}` shows the household name and the inviter before joining. An unknown, used, or expired code answers `404`. Accepting an invite for a household you are already in changes nothing and does not use up the code. An invite works only while its maker is an owner of the household, so an owner who is removed, leaves, or is made a member cannot rejoin with a code they kept.

Leaving or removing a member follows three rules:

- An owner can remove anybody. A member can remove only themselves.
- The last owner cannot leave while other members remain (`409`, `last_owner`).
- Nobody can leave their only household (`409`, `only_household`). Leaving the main household makes the oldest remaining membership the main household. A household without members is deleted.

An owner hands the household over by making another member an owner (`PATCH .../members/{user_id}` with `role: owner`), and can then step down or leave. The last owner cannot become a member (`409`, `last_owner`).

Every member can manage locations, because where food goes is part of keeping the stock. A location is deleted only when no lot is in it (`409`, `location_not_empty`), and the last location stays (`409`, `last_location`). Habits that pointed at a deleted location fall back to the first location of the food's kind. The location endpoints answer with the whole household, so the phone replaces its copy in one step.

## Authorization

Litestar guards run before every handler:

- `require_session` reads the `__Host-speis_session` cookie, hashes it, and loads the session and user. It runs on every route except `/api/auth/*`, `/api/health`, and `/api/alexa`.
- `require_membership` runs on every route under `/api/households/{household_id}/`. It loads the membership and rejects the request with `404` if there is none. A `404` instead of `403` hides which households exist. The handler receives the `Membership` as a dependency.
- `require_owner` is added to owner-only routes. It answers `403`, because the caller is already a member.

Handlers and the `stock` module never check access again. They receive a household id that the guard already checked.

### Cross-site request protection

The session cookie is `HttpOnly`, `Secure`, `SameSite=Lax`, and has the `__Host-` prefix. Every request that changes data must also carry an `Origin` header equal to `PUBLIC_URL`. A small middleware rejects all other requests that change data. `/api/alexa` is exempt because Amazon signs those requests.

## Google sign-in

The backend implements the OpenID Connect authorization code flow with PKCE. It uses `httpx` for the token request and `joserfc` to verify the ID token against Google's published keys.

1. `GET /api/auth/google/start?next=/h/...` creates `state`, `nonce`, and a PKCE verifier. It stores them in a short-lived signed cookie and redirects to Google.
2. `GET /api/auth/google/callback` checks `state`, exchanges the code, and verifies the ID token signature, `iss`, `aud`, `exp`, and `nonce`. It also checks that `email_verified` is true.
3. The backend finds the user by `sub`. If the user is new, it creates the user, a household, the default locations, and an owner membership in one transaction. A new user's locale comes from the browser's `Accept-Language` header, with German as the default.
4. The backend creates a session with a 32-byte random token. The session lasts 180 days and extends on use. The backend redirects to `next`.

The backend checks that `next` is a local path before redirecting to it, and `start` answers `400` otherwise. An absolute URL in `next` would make the app an open redirect.

A callback that fails any check, or that Google sends with an error, redirects to `/login?error=sign_in_failed` and creates no session.

Phase 0 tests this flow in an installed iOS app. If the session cookie lands in Safari instead of the app, the fallback is Google Identity Services. The page then receives the ID token in JavaScript and posts it to `POST /api/auth/google/id-token`. Steps 3 and 4 stay the same.

## Food catalog and search

`backend/src/speis/foods/foods.yaml` is the source for built-in foods: about 150 foods a German household buys, in 14 categories. Each category has a name in both languages, a tile colour pair, and a rough shelf life per location kind with a date kind for custom foods; the list order is the order of the inventory groups. Each food has a key, a name in both languages, aliases (spelling variants and both languages), a category, a default location kind, shelf lives per location kind, an optional shelf life once opened, a default date kind (`use_by` for fresh meat, fish, and cream, `best_before` otherwise), and Open Food Facts categories. The two-letter tile label defaults to the first two letters of each name, and an entry can override it. The file also lists the starter set for the add grid. A test checks that the file parses and that its categories match the `Category` type, which reaches TypeScript as a string union.

The command `litestar speis sync-foods` upserts every entry into `foods` and rebuilds the `food_terms` rows for built-in foods. A built-in food's id is `uuid5(SPEIS_NAMESPACE, key)`, so the command gives the same ids on every run. The container runs the command on every start, after the migrations. A food removed from the YAML file stays in the database. Lots and habits can still point at it.

`GET /foods` returns everything the add screen needs offline, in one response:

- `categories`: key, names, tile colours.
- `foods`: every built-in food and the household's custom foods, each with the household's `add_count`, `staple` flag, `default_location_id` (the habit, else the first location of the food's kind), and `predicted_days`, a map from location id to the predicted shelf life in days. The frontend reads the prediction from this map and needs no prediction rule of its own.
- `frequent`: the ids for the add grid, the 24 foods with the highest `add_count`, topped up with the starter set.

Each food also has `variants`, the varieties the catalog suggests. A food in `foods.yaml` may list them, as flour lists its types `405`, `550`, `630`, `1050`, and `Tipo 00`; every other food has none. The add sheet's Sorte chips show the varieties the household uses for the food first, from its lots and its barcode links, then these suggestions, each once (`variantChips()` in `add/variants.ts`). A suggestion is never set on its own.

Search normalizes the query with `lower(unaccent(q))`. It matches `food_terms` rows by trigram similarity, by word similarity (so "mil" finds "milch" while the user types), or by prefix, limited to built-in foods and the household's custom foods. It ranks by the best of similarity and word similarity, plus a bonus for a prefix match. Foods the household adds often rank higher on equal score. It returns at most 20 foods in the `GET /foods` shape.

### Expiry prediction

Adding has no date step. The phone puts the predicted date on every add and sends `estimated: true`; the screens show such a date with "~". Only a date someone typed is exact.

`predicted_shelf_life(recent, catalog_days) -> int | None` is a pure function:

1. If `habit.recent_shelf_lives[location]` has values, take the lower median.
2. Otherwise take `food.shelf_life_days[location.kind]`. A custom food has no shelf lives of its own, so it takes its category's `shelf_life_days[location.kind]` from `foods.yaml`. Category estimates lean short.
3. Otherwise return `None`.

Every `add` with a typed expiry date appends `expires_on - today` to `recent_shelf_lives` and keeps the last five values. A typed `set_expiry` for a sealed lot appends `expires_on - added_on`: a correction is remembered for that food in that place. Estimates teach nothing, so they cannot reinforce themselves.

`GET /foods` also returns each category's `shelf_life_days` and `date_kind`. A custom food created offline estimates from them until the server has seen it.

## Barcode resolution

`GET /barcodes/{code}/resolve` returns one of three shapes, tagged by `type`:

```python
class Product(Struct):                    # what Open Food Facts calls the package
	name: str | None                      # in the user's language if Open Food Facts has it
	quantity: str | None                  # "200 ml"

class Known(Struct, tag="known"):
	food_id: UUID
	variant: str | None                   # the variety the code or line was linked with
	guessed_variant: str | None = None    # the variety a line names, when the link has none

class Suggested(Struct, tag="suggested"):
	food_ids: list[UUID]                  # best match first, at most 3
	product: Product | None               # None for a receipt line
	guessed_variant: str | None = None    # the variety the product name or line names

class Unknown(Struct, tag="unknown"):
	product: Product | None               # None when Open Food Facts has nothing
```

1. The backend looks up `barcode_aliases` for the household. A hit returns `Known` at once, without a network call.
2. Otherwise it fetches `{OFF_URL}/api/v2/product/{code}?fields=product_name,product_name_de,product_name_en,quantity,categories_tags`. The request has a 3-second timeout and a `User-Agent` of `Speis/<version> (<PUBLIC_URL>)`. The process keeps every answer, a miss included, for ten minutes; a timeout or error is not an answer and is not kept (`CACHE_SECONDS`, at most 10,000 barcodes), so asking again for the same barcode does not reach Open Food Facts, which blocks an IP that asks too often. The backend matches `categories_tags` against `foods.off_categories`. Open Food Facts lists categories from general to specific, so the backend ranks the most specific match first. A food with `off_name_words` matches only when the product name holds one of them, and then ranks first: Open Food Facts files "High Protein Pudding" under `en:puddings` like any pudding, so only the name tells Proteinpudding from Pudding. `Suggested.guessed_variant` is the variety the product name names for the first food (see [Varieties from text](#varieties-from-text)).
3. A match returns `Suggested`. A product without a match returns `Unknown` with the product, so the sheet can still show "Schlagsahne 30 %, 200 ml" while the user picks a food. A timeout, an error, or an unknown product returns `Unknown` without a product.

The resolve endpoint stores nothing, and the product name is never stored. The alias is created by the `link_barcode` command (`barcode`, `food_id`, `variant`, `pack_size`) after the user confirms. For a food counted by the piece, `pack_size` is the pieces in that package; `Known` and `GET /barcodes` return it, and the phone links the code again when the user changes the pack size in the scan sheet. Linking a barcode that already has an alias replaces it, which is how **Not this?** fixes a wrong alias. A known barcode is added at once with its variety. The phone sends `link_barcode` again when the user adds it with another food or another variety, so the next scan brings the last variety. `link_barcode` cannot be undone; linking again fixes it. Offline, the phone resolves known barcodes from its cached alias list (`GET /barcodes`) and treats every other barcode as `Unknown`.

The backend validates the barcode at the boundary. It must be 8, 12, or 13 digits with a correct GS1 check digit, or an 8-digit UPC-E code whose check digit matches its expanded UPC-A form. Anything else answers `422` with the detail `invalid_barcode` before the backend calls Open Food Facts, and `link_barcode` rejects it with `invalid_barcode`. The backend stores codes as scanned and does not convert UPC-A to EAN-13, so the phone's offline lookup needs no conversion either.

## Receipt import

`POST /receipts` takes a multipart upload of a REWE eBon or Kaufland receipt PDF and answers one item per food line:

```python
class ReceiptItem(Struct):
	text: str                             # "H-MILCH MINUS L", as receipt_text() normalizes it
	units: int                            # 2 for a following "2 Stk x 1,89" line
	match: Known | Suggested | Unknown | NotFood  # barcode resolution's shapes, product always None

class NotFood(Struct, tag="not_food"):
	pass                                  # the household marked this line as not food
```

The route reads the text with `pypdf` in a worker process (`receipts/pdf.py`) and kills it after 10 seconds (`READ_SECONDS`), so a crafted PDF can neither hold up other requests nor keep a CPU busy, and hands it to `parse_receipt(text) -> list[ReceiptLine]` in `receipts/stores.py`, a pure function. It tries each store's parser in `PARSERS` and takes the first whose header and total the text has; a parser raises `NotAReceipt` otherwise. `parse_rewe` in `receipts/rewe.py` reads a REWE eBon. Its items are the lines between the `EUR` header and the total line, `SUMME` and `EUR` followed by the amount. A divider or a page footer in between does not end them, and neither does an item called `SUMMER ROLLS`. Each item line ends in an amount and a tax letter. A `2 Stk x 1,89` line sets the units of the item line above it, even with other lines such as a page break or a weight in between, within the 1 to 999 that `add` accepts; a weight line such as `0,512 kg x 3,99 EUR/kg` leaves them at 1. The parser drops deposit and empties lines (`PFAND`, `LEERG`, `LEERGUT`), coupons and discounts, and every line with a negative amount; a `Stk` line under one of them sets nothing. `parse_kaufland` in `receipts/kaufland.py` reads a Kaufland receipt. Its items are the lines between the `Preis EUR` header and the `Summe` total. Each item line ends in an amount and a tax letter, and a count such as `2 * 7,79` sits on the item line or, under a name too long to share it, on the next line, which carries the amount. Discount lines such as `K Card XTRA Rabatt` have no tax letter and add nothing. Both parsers share `bought()` in `receipts/lines.py`, which drops deposits (`PFAND`, `PFANDARTIKEL`), empties (`LEERG`, `LEERGUT`), coupons, discounts, and every negative amount. `receipt_text()` strips the text, collapses inner whitespace, upper-cases it, and cuts it to the 80 characters that `link_receipt_text` accepts (`RECEIPT_TEXT_LENGTH`). It is the one alias key: the parser, the route, and `link_receipt_text` all use it.

1. The backend looks up `receipt_aliases` for the household. A hit returns `Known`, or `NotFood` when its `food_id` is null.
2. Otherwise it searches `food_terms` with the receipt text, once for each distinct text, through the same `search_foods()` as `GET /foods/search`, and returns the best three as `Suggested`. Trigram similarity already matches REWE's spelled-out umlauts: "HAEHNCHENBRUST" finds "Hähnchenbrust". Rewriting AE, OE, and UE to A, O, and U before the search matched the same 12 of the 18 lines on a sample receipt and made "GRUENKOHL" match "Tee", so the backend sends the text as printed.
3. No match returns `Unknown`.
4. A `Suggested` line, and a `Known` line whose link remembers no variety, carry the variety the line names for its food in `guessed_variant`. `variant` stays what the link remembers, so the phone links the text again when the user keeps the guess (see [Varieties from text](#varieties-from-text)).

### Varieties from text

`guess_variant()` in `foods/flavors.py` reads the variety a product name or receipt line names for the food it matched, so "ALMIGHURT ERD." and "Almighurt Erdbeere" both pre-fill **Erdbeere**. It lowercases the text, spells out umlauts as receipts do ("Käse" is "kaese"), and splits it into words. One of the food's own `variants` counts when its words appear in order ("WEIZENMEHL TYPE 405" is 405). Otherwise the first word that names one of the catalog's `flavors` wins. A word names a flavor when it starts with one of the flavor's `words` ("erdbeerjoghurt") or, at three letters or more, starts one ("erd"). A word that is the food's own name does not count, so "ERDBEEREN" is the fruit and not a strawberry variety of it. The phone pre-fills the remembered `variant` first, then `guessed_variant`. The guess is only a pre-filled value: the user can change or clear it, and adding the line links the code or text with what the user kept.

The route stores nothing. The upload is a multipart form with one `file` field; a form without it answers `400`. A body over 2 MB answers `413` before the route reads it, and so does a PDF with more than 10 pages (`MAX_PAGES`; an eBon has one to three) or one that takes longer than `READ_SECONDS` to read, and a receipt with more than 200 distinct lines (`MAX_LINES`), since each is one search, with `receipt_too_large`; the phone shows them as too large. A file that is not a PDF, or one that `pypdf` fails on in any way, answers `422` with `not_a_pdf`, a PDF without a text layer, such as a scan or a photo saved as PDF, with `scanned_receipt`, and a PDF that no store's parser reads with `unsupported_receipt`. Speis has no OCR yet, so the add screen says under **Kassenbon einlesen** that only the digital eBon works. The add screen names the stores it reads next to **Kassenbon einlesen**, with their logos, and the `unsupported_receipt` message lists them too; both come from `RECEIPT_STORES` in `add/ReceiptStores.tsx`, which follows `PARSERS`. The alias is created by the `link_receipt_text` command (`text`, `food_id`) when the user adds a line with a food other than the linked one, and by `link_receipt_text` with a null `food_id` when the user marks a line as not food. Like `link_barcode`, it replaces an earlier link and cannot be undone.

The phone shows the answer as a review list, kept in its own reducer in `add/receipt.ts`, apart from the unpack reducer. Each line is one row, and its state is a union, so a checked row always has a food:

```ts
type ReceiptRow = {
  text: string;                    // the alias key
  units: number;                   // a food line's draft has the same units
  line:
    | { kind: "food"; draft: Draft; checked: boolean; suggested: boolean }
    | { kind: "needs_food" }
    | { kind: "not_food" };
};

type ReceiptReview = {
  rows: ReceiptRow[];
  linked: ReadonlyMap<string, { foodId: FoodId | null; variant: string | null }>;  // what the server remembers per text; null food: not food
};
```

`Known` and `Suggested` become a checked `food` row with a draft built by `draftFor()` and the receipt's units, `Unknown` a `needs_food` row, and `NotFood` a `not_food` row. Picking a food, marking a line as not food, and **This is food** change every row with the same text. Picking a food for a `needs_food` row makes it a checked `food` row, and **This is food** makes a `not_food` row a `needs_food` row. A `needs_food` row whose search finds nothing opens New product, which sends its `create_food` at once and picks the new food for the text; **Back** sends nothing. **Add** turns every checked row into an `add` command, through the same `commit()` the unpack reducer uses, and sends one `link_receipt_text` for each text whose final choice differs from its entry in `linked`. The final choice is the food and variety of a checked row or not food; an unchecked suggestion is no choice and links nothing. Each add carries the row's estimate unless someone set a real date in its form. The new adds go into the unpack session as one step, so "Scanned this unpack", the counter, and undo work as they do for scans. The unpack reducer keeps no receipt state. The phone maps the answer with the foods it has when the answer arrives and waits for the catalog if it has none yet. The phone sends the outbox before the upload, so the server reads the receipt with every link made so far; a `link_receipt_text` that is still in the outbox after that, because its send failed, overrides the server's match. **Kassenbon einlesen** is disabled while an upload runs. The upload needs the network; offline, the add screen shows a message and keeps its state.

## Frontend

### Routes

```
/login
/invite/$code                    preview a household, sign in if needed, and join
/h/$householdId/                 use soon list, Cook tonight card, gear to the household
/h/$householdId/inventory        stock by place; its search field opens Do I have
/h/$householdId/inventory/have?q=          Do I have: answer, recent questions, kinds of food
/h/$householdId/inventory/have/$category   every lot of one kind, soonest first
/h/$householdId/recipes          recipes that use what expires soon, then all recipes
/h/$householdId/recipe/new       write a recipe
/h/$householdId/recipe/$recipeId         ingredients matched against the stock, cook sheet
/h/$householdId/recipe/$recipeId/edit    edit or delete a recipe
/h/$householdId/add              camera and food grid
/h/$householdId/food/$foodId     lots of one food, history
/h/$householdId/shopping         shopping list
/h/$householdId/settings         household: members and invites, places, your households, reminder time, leave
/h/$householdId/waste            waste log: this or last month, what gets thrown away most
/welcome?step=                   first sign-in: household, Home Screen, reminder time
/settings                        language, main household, sign out
/                                redirects to the last household used on this device, or the main household
```

`/` and every household route send someone whose `onboarded` is false to `/welcome`. Step 1 sets it through `PUT /api/me`. The device steps are remembered in `localStorage` (`speis.welcomed`); only an iPhone that has not seen them is sent back to them, because Safari and the Home Screen app do not share storage.

Chrome fires `beforeinstallprompt` once per page load, often before any screen mounts, so `main.tsx` starts listening before the first render (`pwa/install.ts`). The listener calls `preventDefault` and keeps the event until someone taps **Install**; `prompt()` works once, so the event is dropped afterwards, and `appinstalled` marks the app installed. The manifest lives in `pwa/manifest.ts` and has what Chrome needs to offer an install: `id`, `start_url`, `display: standalone`, and 192 and 512 pixel icons, one of them maskable.

### Offline

- The service worker precaches the built app shell. It does not cache API responses.
- TanStack Query persists its cache to IndexedDB (`speis.cache`). A cold start offline renders the last known stock, foods, and aliases.
- The outbox is a list of commands in IndexedDB (`speis.outbox`). A user action appends its command to the outbox and starts a flush. The cache keeps the server's `/stock` untouched. The screens show the server stock with every outbox command applied on top by `optimistic.ts`, which runs `apply.ts` and the server's shopping effects: an add takes the food off the list, the last unit of a staple puts it on the list.
- A flush sends the outbox to `/commands`, one batch per household. It runs after each action, on the `online` event, when the app becomes visible, and every 30 seconds while the outbox has commands. iOS has no Background Sync API, so the app cannot flush while closed.
- After a batch, the app fetches `/stock` and, in one step, stores it and removes the batch from the outbox. The optimistic state therefore never shows a command twice or not at all. A `/stock` refetch waits for a running flush for the same reason.
- When the server took a batch but the `/stock` fetch after it fails, for example because the connection dropped in between, the batch stays in the outbox marked `sent`. It keeps showing and is not sent again, and undo treats it as a command the server has. The next `/stock` fetch that succeeds, from the next flush or any refetch, removes it in the same step.
- A network error or a 5xx, 401, 403 or 429 keeps the batch for the next flush. Any other 4xx means the server will never take it, so the app drops it.
- Undo of a command still in the outbox removes it. Undo of a command the server has sends `undo`. The phone shows it at once by restoring the lots and shopping entries the command touched, from a snapshot taken when the user acted.
- The tab bar shows a small marker while the outbox has commands, for example "2 Änderungen warten".
- Barcode aliases are cached, and pending `link_barcode` commands count, so a known package resolves offline. An unknown code offline shows the search.

A command id is generated once, when the user acts. A retry sends the same id, and the server answers `duplicate`. A crash at any point in a flush is safe for this reason.

### Recipes

Recipes travel through the outbox like stock commands. The cache keeps the server's `/recipes`, and `toRecipes` applies the pending `save_recipe` and `delete_recipe` commands on top, so a recipe written offline shows at once. The query refetches after each batch and on every mount.

`recipes/model.ts` matches recipes against the optimistic stock and builds the cook commands; none of this runs on the server. Cooking sends ordinary commands in one batch: `use_up` for Used up, `set_level` one step down for Some left, and for leftovers a `create_food` (when the household has no custom leftovers food with the recipe's name yet) and an `add` with `use_by`. The toast's undo sends `undo` for each of them except `create_food`, newest first.

`have/answer.ts` answers Do I have from the optimistic stock: no lot is No, a latest `last_confirmed_at` older than 21 days is Probably, anything else is Yes. The search ranks a food with exactly the typed name first, then foods in stock. The last three foods asked about live in `localStorage` per household.

### Scanner

The add screen calls `getUserMedia` with `facingMode: "environment"` when it opens and stops the stream when it closes. A `requestAnimationFrame` loop passes video frames to `BarcodeDetector.detect()` with the formats `ean_13`, `ean_8`, `upc_a`, and `upc_e`. The same code must be read in two frames in a row before the app accepts it. One frame can produce a wrong read. After a read, the phone vibrates where the browser supports it, and the scanner pauses until the confirmation closes.

### Languages

The language comes from `User.locale` after sign-in, and from `navigator.language` before sign-in. All strings live in `de.json` and `en.json`. A CI check fails if a key exists in one file but not in the other. The backend sends error codes such as `food_not_found`, and the frontend translates them. Food names come from the API with both languages, and the frontend picks one.

## Next features

How the features in [the design's Next features](design.md#next-features) are built. Each one is its own delivery step, in the order of [Delivery order](#delivery-order).

### Service worker

Push and the share target both need code in the service worker, and `generateSW` writes a worker that holds only Workbox's precache. `vite-plugin-pwa` therefore moves to `strategies: "injectManifest"` with `src/pwa/sw.ts`. The file calls `precacheAndRoute(self.__WB_MANIFEST)` and registers the same navigation fallback as today, so offline behaviour does not change, and adds the `push`, `notificationclick`, and share target handlers below.

### Push subscriptions

```python
class PushSubscription(Base):             # one row per phone and browser
	id: UUID
	user_id: UUID                         # FK users, on delete cascade
	endpoint: str                         # unique
	p256dh: str
	auth: str
	created_at: datetime
	last_sent_at: datetime | None
```

- `GET /api/push/key` returns `VAPID_PUBLIC_KEY`.
- `PUT /api/me/push-subscriptions` takes the browser's `PushSubscription.toJSON()` (`endpoint`, `keys.p256dh`, `keys.auth`) and upserts by `endpoint`. An endpoint that belonged to another user moves to the caller, since a phone has one browser profile and the last person signed in on it owns it.
- `DELETE /api/me/push-subscriptions` with `endpoint` removes it. The phone calls it before sign-out.

The phone subscribes when `Notification.permission` turns `granted`, in the welcome step and on the Household screen, and again on every start when permission is granted but `pushManager.getSubscription()` is null or its endpoint differs from the one it last sent. That covers a browser that rotated its subscription.

`memberships` gains `notify_trips: bool = true`, `digest_sent_on: date | None`, `unsure_nudged_on: date | None`, and `freezer_nudged_on: date | None`.

### The reminder task

`litestar speis expiry-check` runs every 15 minutes as a Coolify scheduled task, replacing the hourly task in [Coolify](#coolify). For each membership with `notify_expiry`, at least one push subscription, and `digest_sent_on` before the household's local today, it sends when the household's local time is at or after the user's `digest_time` and less than three hours past it. A task that was down for longer skips that day instead of sending a morning reminder at night.

`digest(lots, today, unsure_nudged_on, freezer_nudged_on) -> Digest | None` in `notifications/digest.py` is a pure function that applies the three rules of the design in order: expiring lots (overdue, today, tomorrow; use by first, then by date), then at least three unsure lots if `unsure_nudged_on` is at least 7 days ago, then freezer lots older than 90 days if `freezer_nudged_on` is at least 30 days ago. `Digest` holds a message key, its count, the first food's name, and the URL: `/h/{id}`, `/h/{id}/check?unsure=true`, or `/h/{id}/inventory?place={freezer_id}`, a new search parameter that opens Inventory on one place.

The task sets `digest_sent_on`, and the nudge date for the rule it used, in the same transaction that decides to send, and sends after commit. A crash between the two loses one reminder and never sends two. `pywebpush` is synchronous, so each send runs in `anyio.to_thread.run_sync` with a TTL of 12 hours. A `404` or `410` from the push service deletes the subscription, and other errors are logged and dropped. The payload is `{title, body, url, tag}`, with `tag` set to `digest:{household_id}` so a newer reminder replaces an older one on the lock screen.

Notification text is the one place where the server writes sentences, because the phone is not running when it arrives. `notifications/text.py` holds a dictionary per language with plural forms, and a pytest checks that German and English have the same keys.

In the service worker, `push` shows the notification and `notificationclick` focuses an open Speis window and navigates it to `url`, or opens a new one.

### Live updates

`GET /api/households/{household_id}/live` is a server-sent event stream for members. The server keeps an in-process broker, a map from household id to the queues of its open streams. That is enough with one Uvicorn worker. With more workers, the broker would publish through Postgres `LISTEN`/`NOTIFY` instead, behind the same interface.

The events carry no data beyond what changed, and the phone refetches:

| `kind` | Sent after | The phone refetches |
| --- | --- | --- |
| `stock` | a `/commands` batch that applied at least one command | `/stock`, which already waits for a running flush |
| `household` | a change to members, locations, or the name | the household |
| `receipts` | a waiting receipt arrives or goes away | the waiting receipts |
| `trip` | a shopping trip starts or ends | the trips |

`stock` events carry the `X-Speis-Client` header of the batch: a random id each tab makes once at start and sends with `/commands`. A phone ignores events with its own id. The server publishes after the transaction commits, so a refetch never reads stock older than the event. A comment line every 25 seconds keeps Cloudflare, which closes idle connections after 100 seconds, from dropping the stream.

The phone opens an `EventSource` while the page is visible and closes it when hidden, and refetches everything once when it reopens, since events sent in between are lost. Refetches triggered by events wait 300 ms to collapse bursts, and wait until any swipe or long press ends, so a list does not move under a finger.

### Receipts by email

Mail reaches the server through Cloudflare Email Routing on `RECEIPT_MAIL_DOMAIN`, a subdomain of a zone that Cloudflare already serves. A catch-all rule sends every address to an Email Worker of about twenty lines in `mail/worker.js`. The worker rejects mail over 5 MB and posts the raw message to `POST /api/inbound/receipts` with `Authorization: Bearer <INBOUND_SECRET>` and the recipient in `X-Speis-To`. The worker parses nothing; the backend does.

- `households` gains `receipt_address: str | None`, unique: `bon-` and 12 Crockford base32 characters (60 bits), made on first view of the Household screen. `POST .../receipt-address` replaces it.
- The inbound route compares the secret in constant time and answers `401` otherwise. An unknown address answers `204` and stores nothing, so the route does not tell which addresses exist.
- It parses the mail with `email.message_from_bytes(raw, policy=email.policy.default)`, takes at most three attachments that are `application/pdf` or end in `.pdf`, and runs each through the same worker-process reader and `parse_receipt()` as `POST /receipts`. A PDF that fails any check is dropped. A mail with no readable receipt stores nothing.
- Each receipt becomes a row of `waiting_receipts`: `id`, `household_id`, `store` (the key of the parser that read it), `lines` (the `ReceiptLine`s as JSON: `text` and `units`), and `received_at`. The mail and the PDF are not kept.
- Matching happens when someone opens it, not when it arrives, so links made in between count. `POST /receipts` is split into reading and `match_lines(db, household_id, lines) -> list[ReceiptItem]`, and both routes use the second half.
- `GET /api/households/{id}/receipts/waiting` lists `{id, store, received_at, lines: int}`. `GET .../receipts/waiting/{receipt_id}` answers `list[ReceiptItem]` like `POST /receipts`. `DELETE .../receipts/waiting/{receipt_id}` throws it away. **Add** in the review list deletes it after the add commands are in the outbox.
- The reminder task deletes waiting receipts older than 14 days.
- Speis never answers a mail, so a forged sender cannot use it to send mail to someone else.

### Share target

The manifest gains:

```json
"share_target": {
  "action": "/share-receipt",
  "method": "POST",
  "enctype": "multipart/form-data",
  "params": { "files": [{ "name": "receipt", "accept": ["application/pdf", ".pdf"] }] }
}
```

The service worker handles `POST /share-receipt`: it puts the file in IndexedDB (`speis.shared`) and answers `303` to `GET /share-receipt`. That client route opens `/h/{lastHousehold}/add?receipt=shared`, after sign-in if needed. The add screen uploads the file to `POST /receipts` as if it came from **Kassenbon einlesen**, and deletes it from IndexedDB once the upload has an answer. Offline, the file waits there, and the add screen shows the usual offline message.

### More stores

Each store is one `parse_<store>(text) -> list[ReceiptLine]` in `receipts/<store>.py`, appended to `PARSERS` and to `RECEIPT_STORES` with its logo. Its tests read the text of real receipts saved under `backend/tests/receipts/<store>/`, with the payment lines, card numbers, and loyalty ids cut out before they are committed. A parser shares `bought()` for deposits, coupons, and negative amounts, and states its own header and total, so `parse_receipt()` keeps taking the first parser that recognises the text.

### Opened dates for every food

- Categories in `foods.yaml` gain `opened_days` (dairy 3, cheese 7, meat 2, fish 1, leftovers 2, spreads 21, sauces 14, drinks 5; none for canned, frozen, and pantry). `GET /foods` returns it with each category's `shelf_life_days`.
- `food_habits` gains `recent_opened_days: list[int]`, the last five. A `set_expiry` with `estimated: false` for a lot with `opened_on` appends `expires_on - opened_on`, and no longer teaches the sealed shelf life.
- The phone computes `opened_expires_on` from the lower median of `recent_opened_days`, then the food's `opened_days`, then its category's, and sends `null` when none has a value, as today.

### Freezer age

- `lots` gains `frozen_on: date | None`. It is not part of `LotKey`.
- `add` into a freezer sets it to today. `freeze` and `move` into a freezer set it to today, and `move` between two freezers keeps it. `move` out of a freezer clears it. `set_expiry` and `set_variant` keep it. A merge keeps the earlier one.
- These rules go into `shared/stock-cases.json`, so `apply.py` and `apply.ts` change together.
- The migration sets `frozen_on = added_at::date` for lots that are already in a freezer.

### Shopping trips

```python
class ShoppingTrip(Base):
	household_id: UUID                    # primary key with user_id
	user_id: UUID
	started_at: datetime
	ends_at: datetime                     # started_at + 2 hours
```

- `PUT /api/households/{id}/shopping/trip` starts the caller's trip, or extends a running one to two hours from now. `DELETE` ends it. The phone sends `DELETE` on **Fertig** and on **Done unpacking** while the caller has a trip. Both need the network, and offline the button says so.
- `GET /shopping` returns `trips: [{user_id, started_at}]` for trips whose `ends_at` is in the future. Expired rows are deleted by the reminder task.
- When a trip starts and no other trip of the household is running, the server sends one push to every other member with `notify_trips` and a subscription, with `tag` set to `trip:{household_id}`. At most one trip notification goes out per household in 30 minutes, so starting and stopping does not repeat it.

## Configuration

`config.py` reads every setting once at startup into a frozen msgspec struct. A missing or malformed variable stops the app before it accepts requests. In development, `mise.toml` sets every variable to a local value, and a git-ignored `.env` file overrides them.

| Variable | Example | Used for |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+asyncpg://speis:...@speis-db:5432/speis` | Database |
| `PUBLIC_URL` | `https://speis.jsorial.com` | Origin check, OAuth redirect URI, Open Food Facts user agent |
| `GOOGLE_CLIENT_ID` | | Sign-in |
| `GOOGLE_CLIENT_SECRET` | | Sign-in |
| `COOKIE_SECRET` | 32 random bytes, base64 | Signs the short-lived OAuth state cookie |
| `OFF_URL` | `https://world.openfoodfacts.org` (the default) | Open Food Facts server; tests point it at a stub |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | | Push. The VAPID subject is `PUBLIC_URL`. |
| `INBOUND_SECRET` | 32 random bytes, base64 | The Cloudflare Email Worker sends it with each receipt mail |
| `RECEIPT_MAIL_DOMAIN` | `speis.jsorial.com` | The domain of the household receipt addresses |
| `ALEXA_SKILL_ID` | | Phase 2, rejects requests from other skills |

## Build and deployment

### Dockerfile

```dockerfile
FROM node:26-slim AS web
WORKDIR /web
RUN npm install --global pnpm@12
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
RUN pnpm build

FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY backend/ ./
RUN uv sync --locked --no-dev
COPY --from=web /web/dist ./static
ENV PATH="/app/.venv/bin:$PATH" LITESTAR_APP=speis.app:create_app
EXPOSE 8000
HEALTHCHECK CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health')"
CMD ["sh", "-c", "alembic upgrade head && litestar speis sync-foods && litestar run --host 0.0.0.0 --port 8000"]
```

Node 25 and later no longer ship corepack, so the build stage installs pnpm with npm.

Litestar serves the built frontend from `./static`. `create_static_files_router(html_mode=True)` alone is not enough: it answers an unknown path with `404.html`, not `index.html`. So `/assets/` uses the static files router, and one catch-all `GET` handler serves every other file from `./static`, or `index.html` for any other path outside `/api`. Client routes then work after a reload, and an unknown `/api` path stays a `404`. Vite puts a content hash in every file name under `/assets/`, so those files get `Cache-Control: immutable`. Every other file gets `no-cache`, among them `index.html` and `sw.js`, so a new deploy reaches the phones.

Both start commands are safe to repeat. Alembic skips migrations that already ran. `sync-foods` upserts. A crash during start therefore needs no cleanup.

### Coolify

The Coolify instance has one server (`localhost`) and two existing projects. Traefik serves the apps and gets certificates from Let's Encrypt. The domain `jsorial.com` uses Cloudflare DNS with the proxy turned on, like `eldeer-car.jsorial.com`. The GitHub repository `John98Zakaria/speis` is public.

The app runs at `https://speis.jsorial.com`. Before the first deploy, you add a proxied `speis` DNS record in Cloudflare, the same way as for `eldeer-car`.

1. Create the project `speis` with the environment `production`.
2. Create a standalone PostgreSQL 17 database in that project. It is reachable only on the internal Docker network.
3. Create an application from the repository with build pack `dockerfile`, port `8000`, the domain from `PUBLIC_URL`, and automatic deploys on push to `main`.
4. Set the variables from [Configuration](#configuration) in Coolify. Secrets never go into the repository.
5. Back up the database to Cloudflare R2:
   1. In Cloudflare, create an R2 bucket `speis-backups` and an R2 API token with **Object Read & Write** on that bucket only.
   2. In Coolify, add an S3 storage with the endpoint `https://<account-id>.r2.cloudflarestorage.com`, the region `auto`, the bucket `speis-backups`, and the token's access key and secret key. Enter the keys in the Coolify UI, not in a chat or the repository.
   3. Create a daily backup schedule for the `speis` database that uploads to this storage and keeps 30 backups.
   4. Restore one backup into a scratch database once, to prove that the backups work.

   The R2 free tier includes 10 GB of storage. A compressed dump of this database stays in the megabyte range, so 30 daily backups fit easily.
6. Phase 2: add a scheduled task `litestar speis expiry-check` that runs every 15 minutes. The task sends each member their reminder when the household's local time reaches their `digest_time`, 08:00 unless they picked another, so one task serves every time zone. See [The reminder task](#the-reminder-task).
7. For receipts by email: turn on Email Routing for `RECEIPT_MAIL_DOMAIN` in Cloudflare, deploy `mail/worker.js` as an Email Worker with `INBOUND_SECRET` and `PUBLIC_URL` as its secrets, and send the catch-all address to it.

### Continuous integration

GitHub Actions runs on every pull request:

- Backend: Ruff, Pyright, and pytest against a Postgres service container.
- Frontend: Biome, `tsc --noEmit`, Vitest, and `pnpm build`.
- Schema drift: CI runs `mise run gen-api` and fails if `openapi.json` or `schema.d.ts` changed. See [Keeping types in sync](#keeping-types-in-sync). A backend change that breaks the frontend types therefore fails in CI, not on a phone.
- Translation keys: CI fails if `de.json` and `en.json` have different keys.
- Shared stock cases: both test suites run `shared/stock-cases.json`.

## Testing

- Backend tests call the HTTP API with Litestar's `AsyncTestClient` against a real Postgres database. The test session runs the Alembic migrations down and up once, and each test starts with empty tables. Google's token endpoint and keys are mocked with `respx`, and the tests sign ID tokens with a local key. The tests check what a caller sees: the response and the stock after it. They do not check which SQL ran.
- The command tests cover every convergence rule. Each test sends commands in two different orders and checks that the stock ends the same.
- Every command is tested twice in a row, and the second call must return `duplicate` and change nothing.
- A migration test downgrades to the first migration, inserts a user, and upgrades, to prove the chain runs on an existing database.
- Frontend unit tests cover `apply.ts` through the shared cases, the optimistic shopping effects and undo, the mapping from API shapes to view models, the unpack session, and the expiry chips.
- One Playwright test (`mise run e2e`) runs the core loop against a real backend on its own `speis_e2e` database, on ports 8100 and 5174 (`E2E_DATABASE_URL`, `E2E_API_PORT` and `E2E_WEB_PORT` move them for a second checkout): dev sign-in, add Milch from the grid, see it on the use soon list, swipe and mark it eaten, find it on the shopping list, add it from the list chip on the add screen, undo, and add it offline and see it sync after reconnecting.
- Two Playwright tests cover recipes and Do I have: write a recipe from the search, see 2 of 3 at home, list the missing one, cook it from the Cook tonight card and find the leftovers on Eat soon; then ask for a food in stock, one that ran out, and one nobody confirmed for 25 days, and open a kind of food.
- Two Playwright tests drive the scanner through Chromium's fake camera. `e2e/camera.ts` draws an EAN-13 code into a Y4M video that shows the package, then a blank frame, and loops. A code the household linked before opens the sheet with its food at once. An unknown code asks for the food, and the next scan of the same code adds it without asking. The e2e backend points `OFF_URL` at a closed local port, so Open Food Facts is never called.

## Delivery order

Each step ends with something that runs and can be checked.

1. **Phase 0.** Repository skeleton, Dockerfile, Coolify app and database, Google sign-in, a scanner test page, and the PWA manifest. Check: sign in and scan inside the installed app on an iPhone and on an Android phone.
2. **Schema and households.** Migrations, `/api/me`, automatic main household, invites, the household switcher. Check: two Google accounts share one household.
3. **Foods.** `foods.yaml` with the starter set, `sync-foods`, search, the add grid. Check: "jogurt" finds Joghurt.
4. **Stock commands.** The command endpoint, `apply`, shared cases, the stock view, and the use soon list. Check: the convergence tests pass, and the core loop works online.
5. **Offline.** Outbox, persisted cache, and optimistic updates. Check: in flight mode, add three items and use up one, then reconnect, and the stock is correct on a second phone.
6. **Barcodes.** Resolve endpoint, Open Food Facts client, aliases, and the confirmation flow. Check: a second scan of the same package adds it without a question.
7. **Phase 2.** Each of these is its own step, in this order. The shopping list moved into step 4 with the UI draft.
   1. **The daily reminder.** The service worker on `injectManifest`, push subscriptions, and the reminder task. Check: a lot that expires tomorrow brings a reminder at the chosen time on an installed iPhone and an Android phone, and a day with nothing to say brings none.
   2. **Live updates.** Check: with two phones on Eat soon, eating a lot on one removes it from the other within two seconds.
   3. **Shopping trips.** Needs the two steps before. Check: starting a trip notifies the other member once, and their addition shows on the shopper's list.
   4. **Opened dates and freezer age.** Small and independent. Check: the shared stock cases pass in both suites.
   5. **Share target.** Needs the service worker from step 1. Check: sharing a REWE PDF from Gmail on Android opens the receipt list.
   6. **Receipts by email.** Check: forwarding an eBon to the household address shows a waiting receipt on Eat soon.
   7. **More stores**, one at a time, as sample receipts arrive.
   8. **Alexa.**
