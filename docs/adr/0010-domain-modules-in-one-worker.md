# Domain Modules in One Worker

Status: accepted

The template keeps every API route in one file and every repository in one folder, which suits a sample but not a system with Staff, Tasks, Leave Requests and the Daily Summary, each with its own rules. We keep the single Worker of [ADR-0001](./0001-single-worker-static-assets.md) and divide its code into modules by domain. Each module owns its tables and offers one entry point, and the Verification Gate rejects an import that reaches past it.

## Considered Options

- **Domain modules inside one Worker (Selected):** A change to Leave Requests stays inside one folder, a rule has one home, and the system still deploys as one unit with one database transaction available to every module.
- **The template's layout, grouped by layer:** Nothing to set up, but routes, SQL and rules for unrelated domains would sit side by side, and any code could query any table.
- **One Worker per domain:** The strongest separation, but every call between domains becomes a network request, an action that spans domains loses its single transaction, and there are several deployments to keep in step for a system this size.

## Consequences

- The modules are Staff, sign-in, permissions, audit history, Tasks, the Public API, Leave Requests, the Daily Summary and the import from the Legacy System. Each spec names the module that owns each table it introduces.
- A module never reads or writes another module's tables. It calls a function the owner offers, so the Public API reads Tasks through a query the Tasks module keeps for that purpose alone.
- Staff, sign-in, permissions and audit history never import the modules built on them, and no two modules import each other. An action that must change two modules' tables at once is composed by the module that depends on both.
- LINE and Google Drive are reached only through an adapter each, which is where tests substitute a fake.
- The boundaries are lint rules of the same kind that already separate client, Worker and shared code, so they need no new dependency. `CODING_STANDARDS.md` holds the rules.
- The template's sample feature does not follow this layout. It is removed when the first real module lands.
