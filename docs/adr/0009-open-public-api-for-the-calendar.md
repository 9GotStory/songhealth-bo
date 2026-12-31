# Open Public API for the Calendar

Status: accepted

The songhealth website, once its calendar is built, and the unauthenticated schedule page both show the Public View: the title, dates, times and location of every Confirmed Task. The Public API serves exactly that, without a key and without a limit on how far back or ahead a caller may read. It is protected by its shape and not by a credential: its own query that names each public column, whole-month ranges of at most 12 months, a limit on the rows of one answer, and a rate limit per IP address.

## Considered Options

- **Open, versioned and read-only (Selected):** The data is public by design, and the schedule page must read it from a browser, where a key cannot be kept secret.
- **An API key for each consumer:** Identifies the caller, but the same data stays readable through the schedule page, and a refused request is still billed.
- **Limit the range to a few months:** What the Legacy System does. It hides nothing that is sensitive, and an indexed query keeps a wide range fast.
- **Cached answers that are cleared when a Task changes:** Planned at first. Each answer is one indexed query with a row limit, and a failed clearing would keep a Cancelled Task public. A cache can be added later without a change for the callers.

## Consequences

- A column is public only when the public query names it. A test fails when a field outside the list appears in a response.
- A Draft Task and a Cancelled Task never appear, and the identifier a Task shows here is random, not its internal number.
- Every answer is read from the database, so a Task that is cancelled is gone from the next one.
- The songhealth website is to call the Public API from its server and keep its own copy for 5 minutes, so its visitors do not reach this system.
- `v1` may gain fields, but never loses one or changes what one means. Anything else needs a new version.
- The application runs on `workers.dev`, which has no firewall rule in front of the Worker. On the paid plan a flood of requests costs money instead of stopping the system: the response is to move to a custom domain.
- A key is added when another system needs data outside the Public View.
