# Store Management Agent

A client uploads a product file and photos. Agents read the file, write the
product page and make the images. The client confirms the page, then the
images, and only then is the product written to Odoo and published on the
WooCommerce store.

Stack: MongoDB, Express, React, Node (MERN), with TypeScript and Tailwind.
The frontend is built first, on sample data. The backend comes in Phase 3.

## Run it

You need Node 20 or newer.

```bash
npm run setup   # installs the client's packages (first time only)
npm run dev     # starts the app, then open the address it prints
```

Other commands:

```bash
npm run typecheck   # checks the TypeScript types
npm test            # runs the tests
npm run build       # builds the production bundle into client/dist
```

## Try the flow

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
client/                 React app (Vite, TypeScript, Tailwind)
  src/
    api/
      types.ts          The contract between screens and data (StoreAgentApi)
      index.ts          Chooses the implementation. Today: the mock
      mock/             In-memory sample data that follows the job rules
    auth/               Who is signed in, and guards by sign-in and by role
    components/
      form/             Text fields, select, file drop area
      layout/           The shared frame, the client's shell, the operator's shell
      agents/           The agent graph for one product
      live/             The Live screen: simple flow, advanced graph, drawer, numbers, queue, feed
      product/          Steps, page preview, the two confirmations, card and row
      setup/            Connection form, store profile, "set it up for me"
      ui/               Button, Badge, Card, Modal, Alert, empty/loading/error states
    hooks/              Loading helpers, live refresh, page titles
    lib/                Status wording, client steps, agent roster, the Live screen's state, formatting, safe page text
    pages/              One file per client screen
      operator/         Stores, live, agents, runs, run detail, costs
    types/              Product schema, job states, store and usage types
    config.ts           App name, upload limits, redo limit
    index.css           Design tokens (colours, font, radii)
server/                 Empty until Phase 3
```

## Sample data, and how to replace it

Every screen gets its data from `api` in `client/src/api/index.ts`. Right now
that is `createMockApi()`: invented products held in memory, with a short
artificial delay. Nothing reaches a real store, and a page reload resets it.
The app shows a "Sample data" note while this is on (`USING_MOCK_API` in
`client/src/config.ts`).

To connect a real backend:

1. Write a new implementation of `StoreAgentApi` that calls the server.
2. Export it as `api` in `client/src/api/index.ts` in place of the mock.
3. Set `USING_MOCK_API` to `false`, and remove the sample accounts box from
   `client/src/pages/SignInPage.tsx`.

No other screen needs to change.

## Rules the code follows

- **Two confirmations before anything is published.** The client confirms the
  product page, then the images. Only then is the product written to Odoo and
  published. The allowed moves between statuses are in
  `client/src/types/product-schema.ts` (`JOB_TRANSITIONS`).
- **Facts are never guessed.** If the client's file does not state something,
  the field stays empty and a question is raised. Only a missing product name
  stops a product.
- **The client chooses how images are made.** "Create images for me", or "Use
  my photos as they are". Own photos still get a short confirmation: main
  image and order.
- **Redos are unlimited for now.** `REDO_LIMIT` in `client/src/config.ts` is
  the one setting to change when a limit is decided.
- **Accounts are by invitation.** There is a sign-in page and no public
  sign-up. A new client sets a password from a one-time link.
- **Clients and the operator see different things.** Costs, and the
  technical side of each agent, are for the operator only.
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

Phase 1 (frontend foundation) and Phase 2 (MVP screens on sample data) are
done. Every screen runs on the mock API; nothing is connected to a real
backend, model, Odoo or WooCommerce yet. That starts in Phase 3.

Client screens: sign-in, invitation, first-run setup, products (grid, list,
search), live, upload, the product screen with its agent graph and both
confirmations, waiting list, activity, plan and usage, settings.

Operator screens: stores, live (all stores or one), agents, runs (all stores
or one), run detail, costs. Every cost figure is a sum of the same usage
events, so the breakdowns always add up to the total.

Accessibility: every screen passed an automated audit (axe, WCAG 2.1 A and
AA) at desktop and phone width, with keyboard checks for the skip link, focus
on moving between screens, and dialogs. It has not been tested with a real
screen reader.

Deferred: the walkthrough with a real product file. The app does not read
uploaded files yet, so it waits until the Intake agent does (Phase 4).
