# Open Public API for the Calendar

Status: accepted

The songhealth website and the unauthenticated schedule page both show the Public View: the title, dates, times and location of every Confirmed Task. The Public API serves exactly that, without a key and without a limit on how far back or ahead a caller may read. It is protected by its shape and not by a credential: its own query that names each public column, whole-month ranges of at most 12 months, cached answers that are cleared when a Task changes, and a rate limit per IP address.

## Considered Options

- **Open, versioned and read-only (Selected):** The data is public by design, and the schedule page must read it from a browser, where a key cannot be kept secret.
- **An API key for each consumer:** Identifies the caller, but the same data stays readable through the schedule page, and a refused request still counts against the account's daily request allowance.
- **Limit the range to a few months:** What the Legacy System does. It hides nothing that is sensitive, and an indexed query keeps a wide range fast.

## Consequences

- A column is public only when the public query names it. A test fails when a field outside the list appears in a response.
- A Draft Task and a Cancelled Task never appear, and the identifier a Task shows here is random, not its internal number.
- The songhealth website calls the Public API from its server and keeps its own copy for 5 minutes, so its visitors do not reach this system.
- The application runs on `workers.dev` on the Workers Free plan, which has no firewall rule in front of the Worker. The daily request allowance is an accepted limit: the response is to move to the paid plan, and to a custom domain if that is not enough.
- A key is added when another system needs data outside the Public View.
