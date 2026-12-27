# Schedule in D1 with a Single Cutover

Status: accepted

The Legacy System keeps Tasks and Leave Requests in Notion and everything else in a Google Sheet, and its Daily Summary reads both. This system keeps all of it in D1 as the only source: the legacy data is imported once, nothing syncs back, and the whole system replaces the Legacy System on one Cutover day. Each part is built and tested on Staging beforehand.

## Considered Options

- **One import and one Cutover for the whole system (Selected):** With about ten Staff and a few hundred Tasks, a rehearsed import is small, and no code has to exist only to keep two systems in step.
- **Move one part at a time with a bridge:** Lower risk on each day, but the Daily Summary would have to read Tasks from one system and Leave Requests from the other, and that bridge would be written, tested and then thrown away.
- **Keep Notion as the schedule and sync it:** Staff keep an editor they know, but every read stays as slow as Notion's API and the permission rules of this system could not be enforced there.

## Consequences

- The import must be safe to run again, so that it can be rehearsed on Staging and repeated on the Cutover day. Imported rows keep their legacy identifiers.
- An Imported Task has no Creator, because Notion does not record one. Only a Schedule Manager can edit it.
- On the Cutover day the LIFF endpoints, the LINE webhook and the songhealth website's calendar all move to this system. The Legacy System stays readable for 30 days.
- Until the Cutover the songhealth website keeps reading the Legacy System's API.
