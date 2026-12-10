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

## What is here

```
client/                 React app (Vite, TypeScript, Tailwind)
  src/
    api/
      types.ts          The contract between screens and data (StoreAgentApi)
      index.ts          Chooses the implementation. Today: the mock
      mock/             In-memory sample data that follows the job rules
    components/
      layout/           App shell: sidebar and page frame
      ui/               Button, Badge, Card, Modal, empty/loading/error states
    hooks/              useAsync: loading, error and data for a request
    lib/                Status wording, formatting helpers
    pages/              One file per screen
    types/              Product schema, job states, store and usage types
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
3. Set `USING_MOCK_API` to `false`.

No screen needs to change.

## Rules the code follows

- **Job states.** A product moves through fixed statuses, listed with the
  allowed moves in `client/src/types/product-schema.ts` (`JOB_TRANSITIONS`).
  Both client confirmations come before anything is written to Odoo or the
  website.
- **Facts are never guessed.** If the client's file does not state something,
  the field stays empty and a question is raised.
- **Plain words for clients.** Status labels and hints live in
  `client/src/lib/status.ts`. Agent names and internal terms stay out of the
  client's screens.
- **Design tokens.** Colours, font and radii are defined once in
  `client/src/index.css`. Components use the tokens, not raw values.

## Status

Phase 1 (frontend foundation) is done: app shell, navigation, base
components, shared types, and the mock API with tests. The Products screen is
real; the other screens are placeholders until Phase 2.
