# Building with Modules

How to add a feature to a `Connected Project`. Every feature is a `Module`: one domain, such as `customers`, with the same name in each runtime. The reasons are in [ADR-0005](./adr/0005-feature-modules.md).

## Layout

`auth` is the reference `Module` for the shared and Worker code, and `staff` for the client. Copy their shape:

```text
src/shared/schemas/auth.ts           # Zod schemas and types for requests and responses
src/worker/modules/auth/
├── routes.ts                        # HTTP only: validate, call, respond
├── repository.ts                    # The only file with SQL
├── session.ts                       # The Module's own logic: issues and checks the session
└── auth.test.ts                     # API tests against a real in-memory D1
src/client/modules/staff/
├── queries.ts                       # Query options and mutation hooks
├── profile-page.tsx                 # Page and its private components
└── profile-page.test.tsx
```

Add these files only when they are needed:

| File         | Add it when                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------- |
| `service.ts` | A business rule needs more than one repository call, or is worth testing without HTTP             |
| `index.ts`   | Another `Module` needs something from this one. Export only that, and nothing else becomes public |

Code that belongs to no domain goes in `src/worker/lib/`, `src/client/lib/` or `src/client/components/`.

## Rules

| Rule                                                                             | Checked by |
| -------------------------------------------------------------------------------- | ---------- |
| A `Module` imports another only through its `index.ts`, as in `../customers`     | ESLint     |
| `lib/` and `components/` never import a `Module`                                 | ESLint     |
| SQL lives only in a `repository.ts`, with `?1` placeholders and no built strings | ESLint     |
| Every promise is awaited, returned, or passed to `c.executionCtx.waitUntil()`    | ESLint     |
| A table belongs to one `Module`; others ask that `Module` for its data           | Review     |
| Routes hold no business rules or SQL                                             | Review     |
| Two `Modules` never import each other; move the shared part into a third         | Review     |

Do not turn a rule off to make a change pass. If a rule blocks a sound design, change the rule in its own pull request.

## Add a Module

For a `Module` named `customers`:

1. **Migration**: create the next numbered file in `migrations/`, with an index for each column that lists filter or sort by.
2. **Schemas**: create `src/shared/schemas/customers.ts` for the request and response bodies.
3. **Repository**: create `src/worker/modules/customers/repository.ts`. Map rows to the shared types, and limit every list query. Put `recordChange` from the `audit` `Module` directly after each write that a Staff makes, in the same `db.batch`.
4. **Routes**: create `src/worker/modules/customers/routes.ts`. Chain the handlers and validate input with `zValidator('json', schema, rejectInvalid)`.
5. **Mount** the routes in `src/worker/app.ts` with `.route('/customers', customersRoutes)`, inside the existing chain. Every route then needs a session, and `c.get('staff')` tells who is asking. When only some Staff may use it, add a row to the rules in the `permissions` `Module` and put `requirePermission` before the route. When the rule depends on the item, such as who created it, check `can` in `service.ts` once the item is read, as the `tasks` `Module` does. For a route that must work without a session, add its path to `PUBLIC_ROUTES` in the same file and to the list in `app.test.ts`.
6. **Client**: create `queries.ts` and the page in `src/client/modules/customers/`, then add the route and its menu item in `src/client/App.tsx`. Throw `apiErrorFrom(response)` when a request fails and show `failureAdvice(error)`, because the API's own messages are English. An ended session needs no code: `useSession` leads to the sign-in page.
7. **Tests**: cover the success, invalid input and response schema cases in the Worker, and the loading error and main action on the page. `src/client/test/api.ts` stands in for the API on a page. `src/worker/test/` has helpers that add a Staff (`addStaff`), sign in (`signInAs`) and send requests as the app's own page does (`get`, `sendJson`).
8. Run `pnpm verify`.

To remove a `Module`, delete its files, its lines in `app.ts` and `App.tsx`, and drop its table in a later release.
