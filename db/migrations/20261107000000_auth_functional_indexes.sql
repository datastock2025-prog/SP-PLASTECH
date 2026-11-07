-- migrate:up
CREATE INDEX IF NOT EXISTS idx_users_lower_username ON "user" (lower(username));
CREATE INDEX IF NOT EXISTS idx_users_lower_email ON "user" (lower(email));
CREATE INDEX IF NOT EXISTS idx_session_token ON "session" (token);
CREATE INDEX IF NOT EXISTS idx_session_user_token ON "session" ("userId", token);

-- migrate:down
DROP INDEX IF EXISTS idx_session_user_token;
DROP INDEX IF EXISTS idx_session_token;
DROP INDEX IF EXISTS idx_users_lower_email;
DROP INDEX IF EXISTS idx_users_lower_username;

