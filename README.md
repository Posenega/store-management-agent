# Store Management Agent

A client uploads a product file and photos. Agents read the file, write the
product page and make the images. The client confirms the page, then the
images, and only then is the product written to Odoo and published on the
WooCommerce store.

Stack: MongoDB, Express, React, Node (MERN), with TypeScript and Tailwind.

**What is real and what is not, today.** The web app and the server are real:
accounts, stores, uploads, the job rules, the queue and the two confirmations
all work. Of the agents, **three are real when you give the server a model key:
the Intake agent, which reads the product file, the Content agent, which
writes the page, and the QA agent, which checks the page against the file**. A fourth, **the Catalog agent, which creates the product in
the store's Odoo, is real only when you switch it on** (`ODOO_WRITES=true` in
`server/.env`; it is off unless you set it). A fifth, **the Publisher, which
fills and publishes the product's page on the website, has a switch of its
own** (`WEBSITE_WRITES=true`, also off unless you set it). The images are
simulated: they are stand-ins, and nothing checks them yet.
Without a key and with the switches off, every agent is simulated. The app says which, on every screen.

## Run it

You need Node 22 or newer.

```bash
npm run setup      # installs the client's and the server's packages (first time, and after pulling)
```

Then one of five ways:

| Command | What runs | Needs |
|---|---|---|
| `npm run dev` | The web app alone, on invented data in the browser. A reload resets it. | Nothing |
| `npm run dev:full` | The web app and the server. The server keeps everything in memory and forgets it when stopped. Sample accounts are offered on the sign-in page, and connecting a store is simulated. | Nothing |
| `npm run dev:odoo` | The same as `dev:full`, but **confirmed products are really created in a test copy of Odoo**. It connects to that one Odoo only, and refuses it unless its address says it is a test and Odoo itself marks the database as a test copy. The website stays simulated. | `ODOO_TEST_*` in `server/.env` |
| `npm run dev:shop` | The same as `dev:odoo`, and **confirmed products are really published on a test copy of a website**. It connects to that one website only, and refuses it unless its address says it is a test and the site gives that address as its own. | `ODOO_TEST_*` and `WEBSITE_TEST_*` in `server/.env` |
| `npm run dev:mongo` | The web app and the server, with MongoDB. Data stays. | MongoDB running, and `server/.env` (below) |

Open the address the web app prints (http://localhost:5173).

### With MongoDB

```bash
cp server/.env.example server/.env    # then fill in JWT_SECRET and CREDENTIALS_KEY as the file explains
npm --prefix server run seed -- you@example.com                        # creates your operator account, prints its password once
npm run dev:mongo
```

Then sign in as the operator and add your clients on the **Stores** screen:
**Add a client** takes their email, an optional store name and their plan
(name and products per month), and gives you the invitation link to send
them. The link is shown once, works once and lasts 14 days; only a
fingerprint of it is stored. If it is lost or runs out, **New link** next to
the store replaces it, and the old one stops working. **Change** next to a
plan changes its name or monthly cap; a lower cap only stops new products.

The same can be done from a terminal:
`npm --prefix server run invite -- client@example.com "Their Store" 30`
(the last number is the cap in products per month).

Connecting Odoo or WooCommerce on this path makes a real, read-only test call
to the address the client types.

### AI models

Reading the product file and writing the page are done by an AI model. Three providers are
supported: Claude (Anthropic), GPT (OpenAI) and Gemini (Google). A provider is
switched on by putting its key in `server/.env`; the file explains each line.
You pay the provider for every call.

```bash
npm --prefix server run check-models                          # one tiny paid call per key: does it work?
npm --prefix server run read-file -- ~/Desktop/product.pdf    # run the Intake agent on a file and print what it read
npm --prefix server run read-file -- ~/Desktop/product.pdf openai   # the same, with a chosen provider
npm --prefix server run write-page -- ~/Desktop/product.docx  # read the file, then write its page, and print the page
npm --prefix server run write-page -- ~/Desktop/product.docx claude "Store name" "Rewrite the short description."
npm --prefix server run check-page -- ~/Desktop/product.docx  # read, write, then check the page against the file (--plant tests it with known mistakes)
npm --prefix server run try-odoo -- look             # connect to the test Odoo in server/.env and list a few products (reads only)
npm --prefix server run try-odoo -- find "NFC-PLO-001"   # what the Catalog agent would do with that SKU (reads only)
npm --prefix server run try-odoo -- create simple    # create one clearly named test product (asks first)
```

Each store uses one provider. Its owner picks it under Settings, AI model, or
leaves it on "Choose for me", which is your default (`AI_DEFAULT_PROVIDER`).
You can set it for them from the Stores screen. Clients see the providers'
names only: never a key, a model name or a price. The pick applies to
products started after it is made.

What the Intake agent does with a file:

- A PDF is sent to the model as it is, so scans and tables are read too.
  Word (.docx), Excel (.xlsx), CSV and text files are turned into plain text
  on the server first. The old .doc and .xls formats are refused at upload.
- The model is told to record only what the file states, with the page and
  the exact words for each fact, and to leave everything else empty. What a
  shop needs but the file lacks comes back as questions for the client.
- A file that does not name its product stops and asks the client. A price in
  another currency is never converted: the client is asked for the USD price.
- Each call is recorded with its model, its tokens and its cost, including
  calls that failed after the provider charged for them.
- The client's file goes to the one provider their store uses, and to nobody
  else. Photos are not sent to any model yet.

What the Content agent does:

- It writes the whole page (short description, description, the two tabs,
  slug, category, tags and the search fields) from three things: the facts
  the Intake agent recorded, the client's answers, and the client's document.
- It may only say what those sources say. It is told never to add a typical
  value, convert a unit or promise a health result.
- **It does the copywriting.** The document gives the facts, not the copy: the
  product's title, the short description, the description and the search fields
  are all written afresh, even when the document holds finished copy. Numbers,
  model names, specification values and safety instructions stay exact.
- The title it writes becomes the product's name. What the file called the
  product is kept, to recognize it in Odoo. A name the client typed stands.
- Code that uses no model compares the copy with the document. Lines taken over
  from it (eight words in a row, or a whole line of five or more), and headings
  with nothing under them, send the page back once. Care, safety,
  specifications and the "Good to know" note are not compared.
- The client can ask for any part to be written again, or for their own wording
  to be used ("Ask for changes").
- After the model answers, code that uses no model checks every number on
  the page against the sources. A number no source states sends the page back
  once for correction. If it is still there, the client is asked to check it.
  This catches invented numbers only: an invented claim in words is the QA
  agent's job.
- The model's text is cleaned before it is stored: only `<strong>` and `<em>`
  survive, the category must be one of the store's own, and lengths are cut
  to fit.
- An answer the client gives after the page was written is saved, and the
  page-confirmation screen offers "Update the page with my answers".
- The writing rules are general ones. A store with a client profile gets its
  own house rules on top of them (see below).

What the QA agent does, after the page is written and before the client sees it:

- It gives a model the page as numbered lines, with the facts, the client's
  answers and requests, the store's house rules and the document. The model
  reports lines the sources do not support, wrong values, promises about
  health, and safety or care instructions that are missing or weakened. It
  judges truth, not style.
- Code that uses no model looks for whole parts that are missing: the safety
  box, the care instructions, the specification table, or a heading with
  nothing under it. A lost safety instruction always counts as a safety
  problem, whatever the model called it.
- What it finds goes back to the Content agent as exact corrections, at most
  twice, and the new page is checked again.
- If something is left after that, the client gets the page with those lines
  marked "Check this" and the reason next to it. Two things are never passed
  on: a health promise, and a safety instruction that is missing, weakened or
  contradicted. Those stop the product.
- What the client writes in an answer or a request counts as true, except a
  health promise. A page they have confirmed is not checked again.
- A page that could not be checked is never passed on as checked: the step is
  tried again, and then the product stops with a message.
- It cannot tell whether the client's own file is right. It does not look at
  the images yet: that comes with the Image agent (A5, A6).
- To see it work on a file, and measure it with mistakes put in on purpose
  (paid model calls): `npm --prefix server run check-page -- --plant <file>`.

Client profiles. What differs from one client to the next is data, in
`server/src/profiles/`, and nothing of it is in the agents:

- A profile holds the brand, the voice and wording rules, the page layout and
  tab titles, the endings of the search title and description, the SKU prefix
  and letters for each kind of product, and the categories. Novafield's is the
  first and only one.
- The operator gives a store its profile on the Stores screen ("Change", then
  "House rules"). The client does not see or choose it. A store without one
  keeps the general rules.
- Voice and layout are instructions to the model. What must hold on every page
  is put there by code: the search endings, the tab titles, and the brand as
  the first specification row.
- House rules never override what may be said, or the rule to write afresh.
- The store's own settings win: its typed SKU prefix, and the categories read
  from its shop. The profile's are used until those exist.
- To add a client, add a file next to `novafield.ts` and list it in
  `index.ts`. To see a page written by a profile's rules, without the app
  (a paid model call): `npm --prefix server run write-page -- --profile=novafield <file> claude "Novafield Care Solutions"`.

What the Catalog agent does. It is plain code, with no model, and it runs
only after the client has confirmed both the page and the images.

- **It is off unless you turn it on.** With `ODOO_WRITES=false` (the default)
  it is simulated and no Odoo is ever contacted, whatever a store has
  connected. Turn it on only when the connected Odoo is one you mean to write
  to. Try a test copy first, with the `try-odoo` command.
- **A product already in Odoo is used as it is.** It is looked up by SKU, on
  products and on variants, archived ones included. If it is there, nothing
  about it is changed: Odoo's name, price and stock stand, and the product in
  the app then shows Odoo's SKU and price. If the file has variants that
  product does not have in Odoo, the client is told which; none are added.
- **No SKU in the file.** The agent looks in Odoo for a product with the same
  name (case, punctuation and spacing aside) and uses its SKU. If there is
  none, it gives the product the next free SKU in the store's pattern,
  PREFIX-LLL-NNN: the store's prefix (Settings, Your store), three letters
  from the kind of product, and a running number.
- **A similar name in Odoo.** With no SKU, and no product of exactly that name,
  the agent looks for similar ones: a shared model name (PILLSYNC), all the
  words of one name in the other, or most words the same. If it finds any, it
  writes nothing and asks the client which one this is, or whether it is new.
  The product waits as "Needs your answer" and goes on publishing after the
  answer. When a SKU was given, nothing is asked: the SKU decides.
- **A new product** is created as goods kept in stock, with its name, SKU and
  price (0 when there is none). Taxes, category and everything else are left
  at Odoo's defaults. Which field marks goods differs between Odoo versions;
  the agent asks Odoo which one it has.
- **Variants.** Options become Odoo attributes: an existing attribute and its
  values are reused, missing ones are added. Each variant gets its SKU. Odoo
  holds variant prices as a base price plus one extra per option value, so
  the prices are turned into that; prices that cannot be written that way
  stop the product before anything is created. Combinations the product does
  not come in are archived.
- **Run twice, one product.** Odoo has no way to make several changes in one
  step, so a product with variants is made in several. If a try stops half
  way, the next one finds what was made and finishes it.
- **Both Odoo APIs.** JSON-2 on Odoo 19 and later, JSON-RPC before, as the
  connection test saved for the store. Odoo says its JSON-2 API is only
  available on its Custom pricing plan.
- **The website's draft.** After creating the product, the agent looks on the
  website for the draft the store's own Odoo-to-website sync makes, every 20
  seconds for up to 3 minutes. It only looks. A missing draft does not fail
  the product: it is noted on the run, for the Publisher (A8) to deal with.
- What it did is kept as a note on the run. The client sees it on the product
  ("In Odoo"), and the operator on the run's detail.

What the Publisher does. It is plain code, with no model, and it runs right
after the Catalog agent.

- **It is off unless you turn it on.** With `WEBSITE_WRITES=false` (the
  default) it is simulated and no website is ever changed. It needs
  `ODOO_WRITES=true` too: a product is in Odoo before it is on the website.
- **Two sign-ins.** A WooCommerce key (Read/Write), and a WordPress
  application password of an Administrator or Shop manager. WooCommerce strips
  styles and icons out of a description, so the page's text and the photos go
  through WordPress itself.
- **It fills the store's own draft**, found by SKU, or makes one when there is
  none. The SKU, price and stock of a product already in the shop are Odoo's
  and are never sent.
- **It never changes a page someone else made**, whether published or half
  written. It stops and says so.
- **It checks before it publishes.** Everything is read back and compared with
  what was sent. If anything differs, the product stays a draft.
- **The layout comes from the client profile**: stylesheet, icons, and which
  fields the theme and the SEO plugin read. A store without a profile gets
  plain HTML.
- **Photos.** Images are still simulated, so the sample pictures are never
  uploaded: the client's own photos are used, and the client is told.
- **Variants.** Each becomes a variation with its own SKU. If the shop already
  has those SKUs as separate products, it stops before changing anything.
- **Run twice, one product.** A second try finds what the first one made.

### Checks

```bash
npm run typecheck    # TypeScript, client and server
npm test             # all tests, client and server
npm run build        # builds the web app into client/dist
MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:mongo
```

The last line runs the data-store tests against a real MongoDB. It only ever
uses a database of its own, `store_agent_contract_test`, which it empties
first; it does not touch any other database. Run it again after any change to
`server/src/data/`.

## Try the flow

These are the sample accounts of `npm run dev`, the web app on its own.
(`npm run dev:full` offers two: a store that is set up, and the operator. Its
store starts empty, so upload a product to see the flow.)

The app opens on a sign-in page. While it runs on sample data, that page offers
four sample accounts and a sample invitation:

- **A store with products.** Products at every step: one waiting for its page
  to be confirmed, one waiting for its images, one blocked on a question, one
  that failed at publishing, and two that are live.
- **A second store.** A different client with its own products and plan. It
  cannot see the first store's products, and the first cannot see its.
- **A new store, not set up yet.** Goes through first-run setup: name the
  store, connect Odoo and WooCommerce (an address containing `fail` shows a
  refused connection), or ask for the setup to be done for you.
- **The operator.** That is you: every client's store side by side, the
  agents, every product's runs, and what the AI calls have cost. Clients
  cannot open these screens.
- **A sample invitation.** How a new client sets their password. The link
  works once.

A product you upload moves through the steps by itself, a few seconds per
step, standing in for the agents' work, until it is your turn to confirm. Open
**Live** to watch the agents take their turns across all your products, or
open one product to follow it alone. The first sample store also has two
products that start moving when you sign in.

## The Live screen

"Live" in the navigation shows the agents at work, with numbers, icons and
motion in place of sentences. Explanations are in tooltips and in the details
drawer.

- **Simple** (the default): the steps a product goes through, Read, Write,
  Images, Check, the two confirmations, Publish. Each product's thumbnail sits
  on the step it has reached and slides along when it moves.
- **Advanced**: a graph (React Flow) of the orchestrator, the agents, and what
  they read from and write to. Edges animate while work flows along them and
  carry a count. A return edge from QA appears when work is sent back. Select
  a node, or focus it and press Enter, for its details: Now, Recent runs,
  Inputs/Outputs, and Cost (operator only).
- The choice of view is remembered per person on that device. Below 1024 px
  the Advanced graph is replaced by the same nodes as a list.
- The operator has the same screen across every store, with a store filter and
  cost.

Both views, the four numbers, the queue and the feed are drawn from one
derived state (`client/src/lib/live.ts`), so they cannot disagree.

## What is here

```
shared/                 Used by both sides: one copy
  product-schema.ts     The product, the job and its allowed moves
  domain.ts             Accounts, stores, plans, runs, usage events
  limits.ts             What may be uploaded
  sample-content.ts     The stand-in page and pictures the simulated agents produce
  sku.ts                The rules for a SKU the system assigns
client/                 The web app (React, Vite, TypeScript, Tailwind)
  src/
    api/
      types.ts          The contract between screens and data (StoreAgentApi)
      index.ts          Chooses the implementation: the server, or the mock
      http/             Calls the server
      mock/             Invented data in the browser, following the same rules
    auth/               Who is signed in, and guards by sign-in and by role
    components/         form, layout, agents, live, product, setup, ui
    hooks/              Loading helpers, live refresh, page titles
    lib/                Status wording, client steps, agent roster, the Live screen's state
    pages/              One file per screen; operator/ for the operator's
    types/              Re-exports of /shared
    config.ts           App name, redo limit
    index.css           Design tokens (colours, font, radii)
server/                 The API and the workers (Express, TypeScript)
  src/
    index.ts            Starts the HTTP API and the workers
    config.ts           Every setting, checked at start
    http/app.ts         The routes: who is asking, which service, what goes back
    accounts/           Sign-in and invitations
    auth/               Password hashing, the session cookie
    stores/             Store profile, connections, plan usage
    profiles/           Client profiles: each client's house rules, as data
    jobs/               What a client can do with a product, and the rules
    pipeline/
      orchestrator.ts   The fixed state machine and the queue worker
      agents.ts         What the orchestrator asks of each agent
      createAgents.ts   Which agents are real (Intake and Content with a model key, Catalog with ODOO_WRITES, Publisher with WEBSITE_WRITES) and which are stand-ins
      simulatedAgents.ts  The stand-ins for the agents not built yet
    agents/intake/      The Intake agent: reading the file, its instructions, checking the answer
    agents/content/     The Content agent: its instructions, the page a model returns, cleaning it
    agents/catalog/     The Catalog agent: finding or creating the product in Odoo, variant prices
    agents/publisher/   The Publisher: building the page's HTML, filling the draft, checking it, publishing
    agents/checks.ts    Checks that use no model: numbers on a page that no source states
    models/             One interface for model calls; Claude, OpenAI and Gemini behind it; prices
    connections/        Odoo and WooCommerce tests, the Odoo client for both of its APIs, a read-only WooCommerce lookup, the website client the Publisher writes with, and the guard on outside calls
    crypto/             Encryption of the clients' keys
    storage/            Where files are kept, and the checks on uploads
    data/
      types.ts          The records, and the one interface for reading and writing them
      mongo/            MongoDB, through Mongoose
      memory.ts         The same interface in memory, for tests and for dev:full
    scripts/            seed (operator account), invite (add a client), check-models, read-file, write-page, check-page, try-odoo
  test/                 Run with npm test
scripts/dev.mjs         Starts server and web app together
```

## The web app and its data

Every screen gets its data from `api` in `client/src/api/index.ts`, and none
of them knows where it comes from. With `VITE_API_URL` set (the `dev:full` and
`dev:mongo` commands set it to `/api`), `api` calls the server. Without it,
`api` is the mock: invented products held in the browser.

The app asks the API what it is talking to (`getInfo`) and labels the result:
"Sample data" on the mock; on the server, "The agents are simulated" with no
model key, and with one, that the file is really read and the page really
written while the rest is still simulated.

## The server

- **One store's data stays in that store.** Every read and write of a
  product, run or file takes the store's id. A product in another store is
  reported exactly like one that does not exist.
- **Sign-in.** Passwords are hashed (scrypt) and never stored. The session is
  a signed cookie the page's scripts cannot read, sent only to this site.
  Requests that change something are refused unless they come from the web
  app's own address. Ten wrong passwords for one email means a wait.
- **Clients' keys.** Odoo and WooCommerce keys are saved only after a test
  passes, encrypted (AES-256-GCM) with `CREDENTIALS_KEY`, tied to their store,
  and never sent back to the browser or written to the log. If that key is
  lost, clients have to connect again.
- **Connection tests only read.** WooCommerce is asked for one product and the
  category list; WordPress is asked what the user may do; Odoo is asked how many products it has. The address a client
  types must be a public https address: the server refuses to call its own
  network.
- **Any Odoo version.** Clients run different versions, so the Odoo test finds
  out which one it is talking to. Odoo 19 and later are reached on the JSON-2
  API with the key alone. Older ones are reached on the JSON-RPC API, which
  also needs the user's login email; the test asks for it only when it is
  needed. Which API a store answered on is saved with the connection, for the
  Catalog agent to use.
- **A busy Odoo.** Odoo's hosting turns requests away when several arrive at
  once (status 429). Such a request was not carried out, so it is sent again
  after about 1, 2 and 4 seconds. If Odoo is still busy, the connection test
  says so, and a product being published is tried again later.
- **Files.** Uploads are checked on the server (type, size, count; photos by
  their content, not their name), written once, and never changed. They are
  on disk under `STORAGE_DIR` today, behind an interface an object store can
  replace. A file is served only to its own store, and only while signed in.
- **The queue.** A job that needs the agents gets a task in the database. A
  worker takes it, and no two workers get the same one. Each step saves its
  result together with the move to the next state, so a step can be run
  again safely. A failing step is retried after a wait, three times, then the
  job is marked failed with a plain reason and can be retried by the client.
  An agent that never answers is stopped after ten minutes. If a worker dies,
  another takes the job over from where it was last saved.
- **Usage and the cap.** Every paid call is a usage event; every cost shown is
  a sum of those. The cap counts products started this calendar month (UTC).
  At the cap a new product is refused; one under way is never cut.
- **Two data stores, one set of rules.** `server/test/data.contract.test.ts`
  runs the same tests against the in-memory store and, when `MONGODB_URI` is
  set, against MongoDB.

Not done yet, on purpose: the real agents (Phase 4), a screen for the operator
to add clients or change a plan, password reset, and deployment (HTTPS, an
object store for files, backups).

## Rules the code follows

- **Two confirmations before anything is published.** The client confirms the
  product page, then the images. Only then is the product written to Odoo and
  published. The allowed moves between statuses are in
  `shared/product-schema.ts` (`JOB_TRANSITIONS`). The server refuses any other
  move.
- **Facts are never guessed.** If the client's file does not state something,
  the field stays empty and a question is raised. Only a missing product name
  stops a product at that point.
- **The client chooses how images are made.** "Create images for me", or "Use
  my photos as they are". Own photos still get a short confirmation: main
  image and order.
- **Redos are unlimited for now.** `REDO_LIMIT` (in `server/src/jobs/service.ts`
  for the server, `client/src/config.ts` for the mock) is the setting to
  change when a limit is decided.
- **Accounts are by invitation.** There is a sign-in page and no public
  sign-up. A new client sets a password from a one-time link.
- **Clients and the operator see different things.** Costs, and the
  technical side of each agent, are for the operator only. The server does
  not send a product's cost to a client's browser at all.
- **Costs are never stored twice.** A product's cost, and every total, is the
  sum of its usage events.
- **Plain words for clients.** Status labels and hints live in
  `client/src/lib/status.ts`, and each agent's client-facing role and wording
  in `client/src/lib/agents.ts`.
- **Clients watch the agents work.** The Live screen shows who is busy across
  all products, and each product has its own graph of the agents. Clients see
  what each agent does, did, reads and writes. They never see its tools, its
  model or what it cost: the Cost tab and every cost figure are for the
  operator only.
- **Motion means work.** On the Live screen something moves only while an
  agent is working. It all stops under the reduced-motion setting, and with
  the Pause button.
- **Page text is shown safely.** Only `<strong>` and `<em>` are allowed in
  page text; everything else is escaped (`client/src/lib/html.ts`).
- **Design tokens.** Colours, font and radii are defined once in
  `client/src/index.css`. Components use the tokens, not raw values.

## Status

Phases 1 and 2 (the web app on sample data) are done. Phase 3 (the server) is
built: sign-in, stores, uploads, the job API, the queue and orchestrator, the
usage cap, connection tests, and the web app wired to it. Phase 4 has
started: the model providers, the Intake agent, the Content agent, the
Catalog agent, the Publisher and the QA agent's check of the page are built
(tasks A1, A2, A4, A3, A8 and A7). The images, and any check of them, are
simulated. Nothing is written to Odoo unless
`ODOO_WRITES` is on, or to a website unless `WEBSITE_WRITES` is on as well.

Not yet verified, and worth knowing:

- **The Publisher has written to a staging copy of Novafield's site only**, on
  2026-12-30: one product through the app, and one with two variants. It has
  not yet met a draft made by the store's own Odoo sync, or a live site.
- **The Catalog agent has written to one real Odoo: a test copy of
  Novafield's (Odoo 19, JSON-2 API), on 2026-12-13**, through `try-odoo`.
  Lookups by SKU and by name worked, and a simple product and a product with
  two variants were created; the variant product kept its own SKU and the
  variants their different prices. Still unknown, and only the live Odoo can
  show it: whether the store's sync makes the website draft from a product
  the agent creates, and whether the live plan allows API access (the copy
  ran as a trial). The older Odoo API is tested against a stand-in only.
- **The Content agent has written two pages with a real model**, both from
  one Novafield Word file with Claude, on 2026-12-13 (about 12 cents and a
  minute each, with the reading). The second was right. Its last small
  instruction change, other files, PDFs and the other providers are untried.

- **Only Claude has answered real calls**, and only from the command line.
  On 2026-12-11 the founder ran `check-models` and then `read-file` on a real
  Novafield Word file with a real Anthropic key. The first try failed
  (Anthropic refused the answer's shape as too large); with a smaller shape
  the file was read in 16 seconds for $0.03. Nothing was invented: the
  missing price, SKU, size, weight, material and warranty came back as
  questions. One part was filed as a material and three listed features were
  skipped; the instructions were tightened for both, and a further real run
  confirmed the fix (every table row and feature recorded, $0.035). That is
  one file, of one kind: no PDF has been read for real, and a real file has
  not yet gone through the app itself.
- **OpenAI and Gemini have never been called for real.** Their adapters are
  tested against stand-in servers that answer the way each provider's
  documentation (read on 2026-12-11) says it does. `check-models` with their
  keys is the first real test of each.
- **The whole app on MongoDB.** The MongoDB store passes all its contract
  tests against a real MongoDB (run on 2026-12-11), so every read and write
  it makes is checked. What has not been done is a click-through of the app
  with `npm run dev:mongo`; the browser walkthrough was run on the in-memory
  store.
- **Real Odoo and WooCommerce.** The connection tests pass against stand-in
  servers that answer the way the real ones are documented to. They have not
  been pointed at a real store.

Client screens: sign-in, invitation, first-run setup, products (grid, list,
search), live, upload, the product screen with its agent graph and both
confirmations, waiting list, activity, plan and usage, settings.

Operator screens: stores (add a client, renew an invitation, change a plan, set the house rules), live (all stores or one), agents, runs (all stores
or one), run detail, costs. Every cost figure is a sum of the same usage
events, so the breakdowns always add up to the total.

Accessibility: every screen passed an automated audit (axe, WCAG 2.1 A and
AA) at desktop and phone width, with keyboard checks for the skip link, focus
on moving between screens, and dialogs. It has not been tested with a real
screen reader.

Deferred: the walkthrough with a real product file. The app does not read
uploaded files yet, so it waits until the Intake agent does (Phase 4).
