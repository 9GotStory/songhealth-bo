# Task Attachments on Google Drive

Status: accepted

A Task can carry Attachments, and the System Owner decided that the files live in Google Drive, in the organization's own Google account, and not in Cloudflare storage. The account is a consumer Gmail account, so the Worker reaches Drive with an OAuth refresh token of the account's owner, limited to the `drive.file` scope and a dedicated Google Cloud project and folder. D1 holds only the list of files, the files stay private in Drive, and the Worker checks that the caller is a Staff before it returns one.

## Considered Options

- **Google Drive through the owner's OAuth token (Selected):** The files stay in an account the organization already owns and can open without this system, and the approach is one the organization already operates.
- **Cloudflare R2:** The native choice for a Worker, with a binding and no token to keep. Not chosen: the files would live only inside the Cloudflare account.
- **A Google service account:** Needs no refresh token, but a service account has no storage quota in a consumer account and cannot own files there. It would need a Shared Drive, which a consumer account does not have.

## Consequences

- The OAuth application must be published. While it is in testing, Google expires its refresh token after 7 days.
- The refresh token is a Worker secret and never reaches the browser. With `drive.file` it opens only the files this application created.
- Images are reduced in the browser before upload, so Drive never holds the original.
- Removing an Attachment or deleting its Task moves the file to Drive's trash.
- The weekly database export is stored in the same Drive folder.
