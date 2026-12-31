-- Links that open one Attachment without a session for five minutes (docs/adr/0007).
-- The reasons for each rule are in docs/discovery/schema-draft.md.

CREATE TABLE attachment_links (
  token_hash         TEXT    PRIMARY KEY CHECK (length(token_hash) = 64),  -- SHA-256 of the end of the address
  -- Without these two, a link would keep people from signing out, and a file from being cleaned up.
  session_token_hash TEXT    NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  attachment_id      INTEGER NOT NULL REFERENCES task_attachments(id) ON DELETE CASCADE,
  expires_at         TEXT    NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX attachment_links_by_session    ON attachment_links(session_token_hash);
CREATE INDEX attachment_links_by_attachment ON attachment_links(attachment_id);
CREATE INDEX attachment_links_by_expiry     ON attachment_links(expires_at);
