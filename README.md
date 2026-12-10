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
two sample accounts:

- **A store with products.** Products at every step: one waiting for its page
  to be confirmed, one waiting for its images, one blocked on a question, one
  that failed at publishing, and two that are live.
- **A new store, not set up yet.** Goes through first-run setup: name the
  store, connect Odoo and WooCommerce (an address containing `fail` shows a
  refused connection), or ask for the setup to be done for you.

A product you upload moves through the steps by itself every few seconds,
standing in for the agents' work, until it is your turn to confirm.

## What is here

```
client/                 React app (Vite, TypeScript, Tailwind)
  src/
    api/
      types.ts          The contract between screens and data (StoreAgentApi)
      index.ts          Chooses the implementation. Today: the mock
      mock/             In-memory sample data that follows the job rules
    auth/               Who is signed in, and the guard around signed-in screens
    components/
      form/             Text fields, select, file drop area
      layout/           App shell: sidebar and page frame
      product/          Steps, page preview, the two confirmations, product card
      setup/            Connection form, store profile, "set it up for me"
      ui/               Button, Badge, Card, Modal, Alert, empty/loading/error states
    hooks/              Loading helpers, and live refresh of products
    lib/                Status wording, client steps, formatting, safe page text
    pages/              One file per screen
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
  sign-up.
- **Plain words for clients.** Status labels and hints live in
  `client/src/lib/status.ts`. Agent names and internal terms stay out of the
  client's screens.
- **Page text is shown safely.** Only `<strong>` and `<em>` are allowed in
  page text; everything else is escaped (`client/src/lib/html.ts`).
- **Design tokens.** Colours, font and radii are defined once in
  `client/src/index.css`. Components use the tokens, not raw values.

## Status

Phase 1 (frontend foundation) is done.

Phase 2 (MVP screens on sample data) is mostly built: sign-in, first-run
setup, upload, the product screen with both confirmations, waiting list,
activity, plan and usage, and settings.

Not built yet: the invitation screen where a new client sets a password, a
list view and search on the Products screen, and the operator screens (agents,
run detail, costs). Keyboard-only and screen-reader use have not been tested
end to end.
