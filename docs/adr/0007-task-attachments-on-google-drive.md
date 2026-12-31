# Task Attachments on Google Drive

Status: accepted

A Task can carry Attachments, and the System Owner decided that the files live in Google Drive, in the System Owner's own Google account, and not in Cloudflare storage. The account is a consumer Gmail account, so the Worker reaches Drive with an OAuth refresh token of the account's owner, limited to the `drive.file` scope and a dedicated Google Cloud project and folder. The OAuth application is of Google's External type, published (In production). D1 holds only the list of files, the files stay private in Drive, and the Worker checks that the caller is a Staff before it returns one. An Attachment Link is the one exception, described below.

## Considered Options

- **Google Drive through the owner's OAuth token (Selected):** The account already exists, its owner can open the files without this system, and the approach is one the organization already operates.
- **Cloudflare R2:** The native choice for a Worker, with a binding and no token to keep. Not chosen: the files would live only inside the Cloudflare account.
- **A Google service account:** Needs no refresh token, but a service account has no storage quota in a consumer account and cannot own files there. It would need a Shared Drive, which a consumer account does not have.

For the type of the OAuth application, compared in Google's documents on 29 December 2026:

- **External, published (Selected):** The organization already runs an application this way, and the System Owner chose to set this one up alike, in a project they create and name themselves. Its refresh token has no 7-day limit once published. Google asks a published application for links to a home page and a privacy policy.
- **Personal:** Made for an application with one user, its creator. No other account can authorize it, and it needs neither publishing nor a home page. This record chose it for a few hours on the same day. Not kept: Google offers it only for a project that its own setup page creates, so it could not be used in the project that the System Owner had created.

## Exception: Attachment Links

The LINE app, where most Staff open the system, drops every download, and the phone's own browser holds no session. The System Owner decided on 31 December 2026, after trying each way on a phone, to accept a link that opens one file without a session, rather than make Staff sign in again in that browser.

- Whoever holds the link can open the file, but only that file and for five minutes. The lasting address of the file still needs a session.
- Only a signed-in Staff who sees the Task gets one, from the app's own page, and never for a picture, which opens in the page.
- The link belongs to the session that asked for it. Each time it is opened, the Worker checks the session, the Staff, the Task and the file again, so signing out, ending a LINE Binding or taking the file out ends it at once.
- D1 holds only a hash of it. A link that is over gets the same answer as one that never was, without the name of the file or the Task.
- Asking for one and opening one leaves no history, as opening a file never did.

Not chosen: a plain link without `download`, which opened no file in the LINE app.

## Consequences

- The files belong to one person's account and use its storage. If that person can no longer sign in, the organization cannot open the files in Drive itself, and if the account or its token stops working, neither can this system. The System Owner accepted this risk for Staging and Production. Moving to an account of the organization is manual work, so the time to do it is before Production holds files.
- The application must stay In production. Back in Testing, a refresh token stops working after 7 days.
- Any Google account can authorize the application. That gives the application access to that account's own files, and gives that account no access to the files of this system.
- The home page, privacy policy and terms live in `google-oauth-site/` and are published with GitHub Pages for Staging and Production alike. They say what the application does with Google data, so a change to that, such as storing the database export in Drive, changes them first.
- To replace the client secret or the refresh token, create a new client in the same project and delete the old client afterwards. Google's documents do not say whether the application still sees its files after the account's owner removes its access, so do not remove it (`docs/secret-rotation.md`).
- The refresh token is a Worker secret and never reaches the browser. With `drive.file` it opens only the files this application created.
- Images are reduced in the browser before upload, so Drive never holds the original.
- Removing an Attachment or deleting its Task moves the file to Drive's trash. The system keeps the entry of a Removed Attachment and takes the file out of the trash when someone restores it within 30 days.
- The weekly database export is stored in the same Drive folder.
