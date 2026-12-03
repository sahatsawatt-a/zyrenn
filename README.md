# ZyrenN

A workspace for a person or a team: notes, boards, tables, maps and trips,
and a private Drive behind them; workflows that run by themselves; and, in a
project, what it takes to build a product -- its parts, tickets, prototypes
and browser checks.

- **Notes** — a rich editor (Tiptap) filed in folders, saved as you type and
  edited together live. Markdown in and out, with callouts, tables, code,
  Mermaid diagrams (an ER diagram turns into SQL), KaTeX, circuits, live
  values from a table or a trip, links between pages, and a board or a trip
  shown in place. Versions to go back to, PDF and Markdown-zip exports.
- **Boards** — an endless canvas (Konva): sticky notes, shapes and a shape
  library, connectors routed round what is in their way, pictures, videos,
  pencil and pen, circuits, formulae, and frames that play as an animated
  deck or export as a PDF. A hand-drawn look and handwritten fonts when a
  sketch fits better. Edited together live; right-drag or Space pans.
- **Prototypes** — a project's clickable screens to agree on before building:
  screens at a phone's, tablet's or desktop's size from a UI kit, items that
  go to screens, open pop-ups, react to swipes and long presses, take typing
  and choose by values, and a project table as their database. Played as the
  app would be, with comments pinned on screens and a record of each play.
- **Tables** — rows and columns of your own, each column of a kind (text,
  numbers, dates, choices, ratings, a place…), with formulas that can read a
  trip or another table, named parameters, search, filters, sort, CSV export,
  and a map of the rows that have a place.
- **Maps and trips** — search, saved places in lists (each with an icon and a
  colour), directions; and trips planned day by day, with flights, hotels,
  stops, rests, opening hours and the quickest order.
- **Drive** — the files behind the rest. A picture on a board or in a note lives
  here and is served only to whoever may see it. Pictures can be edited in
  place: cropped, turned, straightened, adjusted, with parts blurred out --
  kept as a new file beside the original.
- **Projects** — a shared space with its own notes, boards, tables, trips and
  Drive, whose members are owners, editors or viewers.
- **Product and tickets** — a project's product tree (components and what each
  can do), requests kept word for word, requirements, and tickets for bugs
  and features: a list and a board, a reason to put one on hold, and a bug's
  steps, videos and the browser check that shows it.
- **Workflows** — steps that run by themselves, n8n-like: triggers (a
  schedule, a webhook, a chat message, GitHub, Stripe…), steps for tables,
  notes, tickets, AI, messages and the services connected, code in
  JavaScript or Python, and approvals that wait for a person.
- **Browser checks** — steps a real browser does on a site, built by
  clicking, run on a timetable, filmed, and filed as a bug when they fail.
- **Chat, messages and the inbox** — an AI chat on a model of your choosing,
  agents with their own knowledge, messages between people, and a project's
  inbox of customer chats from LINE, Telegram, WhatsApp and Instagram.
- **Dashboard** — what waits on you first (approvals, tickets, unread chats,
  failed checks and runs, to-dos), then each project at a glance and what
  changed lately.
- **MCP** — an AI client can read and write all of it. See [Agent access](#agent-access).

## Running ZyrenN locally

Everything runs in Docker; nothing but Docker is needed on the host. A fresh
clone needs only `docker compose up -d`: the first one installs everything, in a
few minutes. `./bin/setup.sh` (`.\bin\setup.ps1` on Windows) also
matches your UID and picks free ports; [docs/SETUP.md](docs/SETUP.md) has the
steps, HTTPS behind Traefik (`./bin/setup.sh --traefik <host>`), and one for
each way of connecting an AI client.

```sh
docker compose up -d                     # postgres, app, nginx, reverb, collab, ...
docker compose up -d vite                # Vite with HMR, only while you need it
docker compose logs -f app
docker compose exec app php artisan ...
docker compose exec app php artisan test
docker compose down                      # add -v to drop the database too
```

|          |                                                                 |
| -------- | --------------------------------------------------------------- |
| app      | <http://localhost:8001>                                         |
| vite     | <http://localhost:5173> (on demand, HMR)                        |
| postgres | `localhost:5434`, database and user `zyrenn`, password `secret` |

Those ports were free when this project was scaffolded; they are recorded in
`.env` as `APP_PORT`, `VITE_PORT` and `FORWARD_DB_PORT`. If you lose track of
which port the app is on, ask Docker rather than reading `.env`:

```sh
docker compose port web 8080
```

### Assets

The page is served from the built bundle in `public/build`. The `init` service
(`docker/init.sh`) rebuilds it on `docker compose up` whenever the sources have
changed, so a pull needs nothing more.

Vite runs only when asked for: `docker compose up -d vite` starts it, and
`docker compose stop vite && docker compose up -d` goes back to the bundle,
rebuilt with whatever you changed meanwhile. `COMPOSE_PROFILES=dev` in `.env`
(or `./bin/setup.sh --dev`) starts it with every `up` instead. While it runs
it writes an empty `public/hot`, which makes Laravel emit relative asset URLs, and `web`
proxies the dev server on the page's own origin. So `http://localhost:8001`,
this machine's LAN IP and a hostname in front of it all serve the same HTML and
all get HMR, with no dev-server address baked in.

Vite refuses a Host header it does not recognise, so name any host that fronts
it: `APP_HOST`, `VITE_HOST`, or `VITE_ALLOWED_HOSTS` (comma separated) in
`.env`. Bare IP addresses need no entry.

Set `VITE_DEV_ORIGIN` to an absolute URL to skip the proxy and have the browser
talk to the dev server directly — that address then becomes the only one that
works.

Keep `APP_DEBUG=false`, the default, before exposing the app to anyone else: with it on, any
500 renders a stack trace including config values.

### Backups

The `backup` service takes one every 6 hours: the database and the files on
disk (Drive files, pictures in notes and boards) together, because a dump alone
restores rows that point at files which are gone. Each one is a folder in
`../zyrenn-backups`, next to the repo rather than in it:

```
auto-20260930-141129/db.dump    # pg_restore
auto-20260930-141129/files/     # storage/app/private, as plain files
```

Each run reads as a whole copy, but a file unchanged since the previous run is a
hard link to that run's copy, so it takes no more disk. That also means one
stored copy: if it is damaged, every run sharing it is too, and its space only
comes back when the last run holding it is removed. To see what the runs really
take, give `du` all of them at once: `du -sh ../zyrenn-backups/auto-*`. A run
that would leave under `BACKUP_RESERVE_MB` (2048) free does not start, and says
so in the log. Older runs may hold `files.tar.gz` instead.

Folders named `auto-*` older than 14 days are removed after each successful
backup, keeping the newest 3 whatever their age. Anything else in that folder
-- a dump taken by hand before a risky migration, say -- is never touched.
Change the schedule in `.env` with `BACKUP_INTERVAL_HOURS`, `BACKUP_KEEP_DAYS`,
`BACKUP_KEEP_MIN`, `BACKUP_RESERVE_MB` and `BACKUP_DIR`.

```sh
docker compose exec backup /backup.sh once   # take one now
docker compose logs backup                   # what it has done
```

To restore one, stop the app so nothing writes meanwhile, then put back both
halves:

```sh
B=../zyrenn-backups/auto-20260930-141129
docker compose stop app reverb
docker compose exec -T postgres pg_restore -U zyrenn -d zyrenn --clean --if-exists --no-owner < $B/db.dump
# Notes and boards open afresh from what was restored: browsers keep a copy of
# those opened in them, and would merge what was written since back in
docker compose exec -T postgres psql -U zyrenn -d zyrenn -c 'update notes set ydoc = null; update boards set ydoc = null;'
# Restores storage/app/private. Copy out of the backup, never move or link: the
# files are shared with other runs, and -a keeps the times the next run compares.
rsync -a --delete $B/files/ storage/app/private/
# An older run holding files.tar.gz instead: tar -xzf $B/files.tar.gz -C storage/app
docker compose start app reverb
```

### Chat and your own models

Settings → AI connections says where a chat reaches a model: Ollama, LM Studio,
OpenRouter, OpenAI, Groq, Gemini, or any host that speaks the OpenAI chat API.
Each is tried before it is saved. A key is kept encrypted and used only for
your own chats.

Reaching a model that runs on your machine, from the app's container:

- **`http://localhost:11434`** works as it reads: `localhost` means the machine
  the app runs on, not the container (`App\Support\Chat\HostAddress`). Set
  `CHAT_LOCALHOST_AS` to a name or address to say where that is, or `off` to take
  the word literally.
- **`http://ollama:11434`**, an Ollama in a container of its own, works once the
  app shares its Docker network: add `docker/ollama/compose.yml` to `COMPOSE_FILE`
  in `.env` (and `OLLAMA_NETWORK` if the network is not called `ai`).

## Tests

```sh
docker compose exec app php artisan test   # the PHP suite
docker compose exec app composer ci:check  # what CI runs: format, lint, types, tests
npm test                                   # unit tests of the page code (vitest)
npm run test:collab                        # the collaboration server
npm run test:e2e                           # every part of the app, in a real browser
```

`composer ci:check` is the one to run before pushing. It fails on lint
**warnings**, not only errors, which is what CI checks too.

Before adding a test of either kind, read [tests/README.md](tests/README.md):
how to keep the PHP suite and the browser suites as fast as they are.

The browser suites in `tests/e2e` drive the running app with Playwright and
system Chrome, because a canvas can type-check perfectly and still refuse to
draw. They need the app up and the database seeded (`php artisan db:seed`
creates `test@example.com` / `password`, which they sign in as):

```sh
npm run test:e2e                     # watch it happen
HEADED=0 npm run test:e2e            # quietly
HEADED=0 node tests/e2e/board.mjs    # one suite
```

`tests/e2e/maps.mjs` is left out of `test:e2e` because it asks the real map
services (Photon, Valhalla, OpenFreeMap, and Google through SerpAPI when
`SERPAPI_KEY` is set), so it needs the internet; run it on its own.

`SLOWMO`, `APP_URL`, `E2E_EMAIL` and `E2E_PASSWORD` override the defaults.
Every suite shares `tests/e2e/harness.mjs`, which signs in and hands over the
helpers for reading the canvas back; a suite holds only what is particular to
it.

## Agent access

Two MCP servers, both over HTTP and stdio:

- **`zyrenn`** acts as one person. Make a token in Settings → MCP; every tool
  sees only that user's content.
- **`zyrenn-admin`** reaches every user's content with `MCP_GLOBAL_TOKEN`, and
  takes a `user_id` on each call.

Notes are read and written as Markdown -- a long one block by block, by id --
boards as a list of items (a frame at a time on a big board), tables as
columns and rows of values keyed by column label, trips as days of stops,
saved places by list, and files through the Drive. Any tool takes a
`project` to work in a project instead of the user's own. A picture has to
be in the Drive before a note or a board can show it — the tools say so,
and hand back the line or URL to use.

```sh
docker compose exec app php artisan mcp:start zyrenn   # stdio, reads MCP_TOKEN
```

Step-by-step setup for each method (personal or admin, HTTP or stdio) is in
[docs/SETUP.md](docs/SETUP.md), and for each client (Claude, Cursor, VS Code,
Windsurf, Antigravity, Gemini CLI, Codex and others) in
[docs/MCP-CLIENTS.md](docs/MCP-CLIENTS.md).

## How the code is laid out

Ordinary Laravel and Inertia, grouped by feature: `Models/Note/`,
`Controllers/Board/`, `Support/Board/` on the server, `features/boards/` in the
page. [`docs/CODE-MAP.md`](docs/CODE-MAP.md) maps each part of the product to
its folders, lists the shared parts and the logic kept in both PHP and
TypeScript, and says where a new workflow step or MCP tool goes. A few parts
are worth a word here.

**Where page code lives** (`resources/js/`). The rule: code one feature uses
lives with that feature; code two or more use lives outside every feature.

|                      |                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `pages/`             | one file per Inertia page, named as the controller renders it                                                                   |
| `features/<x>/`      | one feature's own `components/`, `composables/` and `lib/` (its API calls, its helpers)                                         |
| `components/ui/`     | shadcn-vue, as generated -- not edited by hand                                                                                  |
| `components/`        | shared: `app/` (sidebar, header), `common/` (headings, dialogs, empty states), `folders/`, `map/`, `media/`, `photo/`, `icons/` |
| `composables/`       | shared composables: presence, folder pages, appearance                                                                          |
| `lib/`               | shared helpers: `drive`, `maps`, `projects`, `live`, `photo`, `icons`, `exporting`, `utils`                                     |
| `layouts/`, `types/` | page layouts, and types every part uses                                                                                         |

Among the features are `boards`, `prototypes`, `notes` (the editor, its nodes
and slash commands), `tables`, `maps` (the Maps page and trips), `workflow`,
`browser` (checks), `tickets`, `product`, `chat`, `drive`, `dashboard` and
`account` (sign-in security); CODE-MAP lists them all. A note showing a board or a trip imports the
board's or trip's own view from that feature; the map pieces a table's map
view also needs (`useMap`, `PlaceSearch`, the basemaps) are in `components/map/`.

Imports use `@/` across folders and `./` within one, with no file endings
but `.vue` and `.json`.

**Folders** are the same for every feature. `app/Models/Folder.php` is the tree
each kind's folder model extends, with one `FolderPolicy` for all of them;
`FolderController` makes, renames, moves and deletes them, and the
`BrowsesFolders` trait lists what is in them. On the page, notes, boards and
tables share `components/folders/FolderListPage.vue` and say only what they
are called and what they count. The MCP tools share the same way:
`app/Mcp/Tools/FiledTool.php`, and the list, get and delete tools in `Concerns/`.

**The board** is one flat list of items in paint order, which keeps z-order,
undo and hit-testing simple. `resources/js/features/boards/` is in folders by
what each part does:

|                             |                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `model/`                    | what an item is and the rules about it: geometry, layers, connectors and their routes, links in Play, the UI kit |
| `drawing/`                  | how items are painted wherever a board is drawn: the editor, server pictures, note embeds                        |
| `canvas/`                   | the editor: BoardCanvas, the camera, the pointer, shortcuts, live sync, the panels                               |
| `inspector/`                | the side panel, one component per section (In Play for a prototype's items)                                      |
| `deck/`, `pen/`, `circuit/` | slides and their animations; the vector pen; circuits                                                            |

**A prototype** is a board with `kind` = prototype (`boards.prototype` holds its
device and first screen), drawn with the same page and served at
`/prototypes/{ref}`. Its frames are its screens. What items do in Play is
kept on them (`link`, `when`, `repeat`…), as `features/prototypes/interactions.ts`
says; `features/prototypes/play/` plays it, and `PrototypeController` and its
neighbours in `Controllers/Board/` list, make and serve it, its tables, its
comments and its plays.

**A table** keeps its rows in a database table of its own,
`user_table_<ref_id>`, with one real column per column of the grid;
`table_columns` says what each is. Every schema change and row write goes
through `app/Support/Table/TableStorage.php`, which names columns itself from
their labels, so nothing from a request becomes an identifier. The grid edits
itself first and saves behind (`resources/js/features/tables/composables/`).

**A trip** is one document (`TripDocument` on the server), saved whole with a
revision: a save on top of someone else's newer one is refused, and the page
asks which to keep. `features/maps/lib/trip.ts` says what a trip is,
`useTripPlan.ts` edits it and works out each day's route and timeline, and
`useTripSave.ts` saves it a moment after each change. A trip's stops, a
table's place cells and the map share saved places by reference, so renaming
a place renames it everywhere.

**Editing together.** Notes and boards are Yjs documents passed between
whoever has them open by the `collab` service (`collab/server.mjs`), which
keeps nothing itself: Laravel loads and stores them, and an MCP edit reaches
open pages through it. Tables and trips save as before and tell everyone
else through Reverb (`TableChanged`, `TripChanged`); presence -- who else is
looking -- goes the same way.

**The photo editor** (`components/photo/`, `lib/photo.ts`) edits a picture in
the browser and keeps the result as a new Drive file, with the original's id
and the edit (`drive_files.source_id` and `edit`), so the next edit starts
from the whole original. Notes, boards and the Drive all open the same one.
The preview is drawn by the same code that makes the saved file, so what is
shown is what is kept.

**The board's server side** keeps the canvas's own JSON. `app/Support/Board/BoardItems.php`
translates between that and the short form MCP clients write, with
`BoardLayout.php` placing anything sent without coordinates and
`BoardPins.php` deciding where a connector's ends sit, all in the same folder.
`app/Support` keeps shared helpers at its top (`Folders`, `OwnerUrl`,
`RemoteDownload`) and each feature's in a folder of its own: `Board/`,
`Note/`, `Markdown/`, `Table/`, `Formula/`, `Maps/`, `Chat/`, `Live/`.

## Three things that will catch you out

**The tests run on SQLite, the app runs on Postgres.** `phpunit.xml` sets
`DB_CONNECTION=sqlite` and `DB_DATABASE=:memory:`, and Pest reads it. A green
suite therefore says nothing about Postgres-specific behaviour — JSON
operators, `ILIKE`, transactional DDL, stricter type coercion, sequences. CI
migrates against a real Postgres, so migrations are covered; queries are not.
Point `phpunit.xml` at a `pgsql` connection if the app leans on any of that.

**A cookie the server reads must be exempt from encryption.**
`bootstrap/app.php` has:

```php
$middleware->encryptCookies(except: ['appearance', 'sidebar_state']);
```

`HandleAppearance` reads the `appearance` cookie server-side so Blade can paint
the theme before first render, with no flash. Any cookie you add for that same
purpose — a second appearance axis, a locale, a density setting — has to go on
that `except` list too. Leave it off and the middleware receives `null`: no
error, no warning, just the default, silently.

**Autosave sends a document, not a form.** The same file exempts `PATCH`
requests to notes and boards from trimming and from turning empty strings into
null. A note's text nodes keep their edge spaces, and a board's shapes keep the
empty strings that mean "nothing written here" — turned into nulls, the canvas
had no label to draw and would not open the board at all. Any other route that
saves a document whole belongs on that list.
