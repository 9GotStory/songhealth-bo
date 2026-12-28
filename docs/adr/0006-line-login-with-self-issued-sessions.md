# LINE Login with Self-Issued Sessions

Status: accepted

Staff already use LINE Login, LIFF and the Messaging API in the Legacy System, and each LINE Binding ties a LINE account to one Staff. We keep LINE as the only identity provider: the Worker verifies the LINE token with LINE once at login, takes the LINE user ID from LINE's answer, and then issues its own session, a random value in an `HttpOnly` cookie whose hash is stored in D1 for 7 days. Authorization is read from D1 on every request and never from the cookie.

## Considered Options

- **LINE Login with an opaque session stored in D1 (Selected):** Staff keep the accounts and the LIFF entry points they have, a request costs two short D1 reads and no call to LINE, and deleting the row ends the session at once.
- **Verify the LINE token with LINE on every request:** What the Legacy System does. It needs no session storage, but every request waits on two calls to LINE and fails whenever LINE does.
- **A signed token (JWT) as the session:** Needs no D1 read, but cannot be withdrawn before it expires, so a Staff set to inactive would keep access.
- **Cloudflare Access or Google Sign-in, the template's recipes:** Would require every Staff to hold and bind a second account, and LINE user IDs would still be needed to send messages.

## Consequences

- The LINE channels must stay under the Legacy System's LINE provider, because a LINE user ID is the same only across channels of one provider. The Staging environment's channels belong under that provider too.
- Setting a Staff to inactive or revoking a LINE Binding must delete that Staff's sessions.
- Requests that change data must come from the application's own origin, since the session is a cookie.
- There is no shared emergency password. The System Owner restores an Admin with a command against D1.
