# Server

The API and the workers. How to run it, its settings and what it guarantees
are in the README at the top of the repository.

Quick reference:

```bash
npm run dev          # start, restarting on changes (reads .env)
npm run seed -- you@example.com                 # create the operator account
npm run invite -- client@example.com "Store" 30 # add a client from a terminal (the Stores screen does the same)
npm run check-models                            # one tiny paid call per AI model key: does it work?
npm run read-file -- /path/to/product.pdf       # run the Intake agent on a file and print what it read
npm run write-page -- /path/to/product.docx     # read the file, then write its page, and print the page
npm run check-page -- /path/to/product.docx     # the same, then check the page against the file (--plant puts known mistakes in)
npm run try-odoo -- look                        # try the Catalog agent on the test Odoo in .env (look and find only read)
npm test             # all tests
npm run test:mongo   # the data-store tests against MongoDB (set MONGODB_URI)
```
