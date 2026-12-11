# Server

The API and the workers. How to run it, its settings and what it guarantees
are in the README at the top of the repository.

Quick reference:

```bash
npm run dev          # start, restarting on changes (reads .env)
npm run seed -- you@example.com                 # create the operator account
npm run invite -- client@example.com "Store" 30 # add a client from a terminal (the Stores screen does the same)
npm test             # all tests
npm run test:mongo   # the data-store tests against MongoDB (set MONGODB_URI)
```
