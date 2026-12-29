# Task Attachments on Google Drive

Status: accepted

A Task can carry Attachments, and the System Owner decided that the files live in Google Drive, in the System Owner's own Google account, and not in Cloudflare storage. The account is a consumer Gmail account, so the Worker reaches Drive with an OAuth refresh token of the account's owner, limited to the `drive.file` scope and a dedicated Google Cloud project and folder. The OAuth application is of Google's Personal type, which only the account that created it can authorize. D1 holds only the list of files, the files stay private in Drive, and the Worker checks that the caller is a Staff before it returns one.

## Considered Options

- **Google Drive through the owner's OAuth token (Selected):** The account already exists, its owner can open the files without this system, and the approach is one the organization already operates.
- **Cloudflare R2:** The native choice for a Worker, with a binding and no token to keep. Not chosen: the files would live only inside the Cloudflare account.
- **A Google service account:** Needs no refresh token, but a service account has no storage quota in a consumer account and cannot own files there. It would need a Shared Drive, which a consumer account does not have.

For the type of the OAuth application, compared in Google's documents on 29 December 2026:

- **Personal (Selected):** Made for an application with one user, its creator. Its refresh token has no 7-day limit, no other account can authorize it, and it needs neither verification nor a home page and privacy policy.
- **External, published:** The first choice of this record. It also has no 7-day limit once published, but any Google account can authorize it, Google asks published applications for links to a home page and a privacy policy, and forgetting to publish brings the 7-day limit back.

## Consequences

- The files belong to one person's account and use its storage. If that person can no longer sign in, the organization cannot open the files in Drive itself, and if the account or its token stops working, neither can this system. The System Owner accepted this risk for Staging and Production. Moving to an account of the organization is manual work, so the time to do it is before Production holds files.
- The Personal type is chosen once: a project cannot change to it or from it. Moving to another Google account, or letting a second account authorize, needs a new project, and with `drive.file` a new project may not see the files of the old one.
- To replace the client secret or the refresh token, create a new client in the same project and delete the old client afterwards. Google's documents do not say whether the application still sees its files after the account's owner removes its access, so do not remove it (`docs/secret-rotation.md`).
- The refresh token is a Worker secret and never reaches the browser. With `drive.file` it opens only the files this application created.
- Images are reduced in the browser before upload, so Drive never holds the original.
- Removing an Attachment or deleting its Task moves the file to Drive's trash.
- The weekly database export is stored in the same Drive folder.
