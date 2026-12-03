-- Conversions health: "Mark reviewed".
--
-- When someone with the replay permission has looked at the recent errors on
-- the health panel, they mark them as reviewed. One row per workspace keeps
-- the latest moment that has been reviewed, so older errors stop counting as
-- new and anything newer still shows up. The CMS never moves the moment back
-- (it stores the later of the saved and the given time) and refuses a time in
-- the future, so nobody can hide errors that have not happened yet.
--
--   reviewed_through  errors up to and including this moment are reviewed
--   reviewed_by       who last pressed "Mark reviewed"
--   reviewed_at       when they pressed it
--   row_version       goes up by one on every save
--
-- Both times are canonical UTC text exactly like 2026-11-29T10:00:00.000Z
-- (what JavaScript's toISOString() writes), so text order is time order.
-- Additive and seedless.
PRAGMA foreign_keys = ON;

CREATE TABLE conversion_health_reviews (
  workspace_id TEXT PRIMARY KEY NOT NULL COLLATE BINARY
    REFERENCES conversion_workspaces(workspace_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  reviewed_through TEXT NOT NULL COLLATE BINARY
    CHECK(length(reviewed_through)=24
      AND reviewed_through GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9].[0-9][0-9][0-9]Z'),
  reviewed_by TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  reviewed_at TEXT NOT NULL COLLATE BINARY
    CHECK(length(reviewed_at)=24
      AND reviewed_at GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9].[0-9][0-9][0-9]Z'),
  row_version INTEGER NOT NULL CHECK(row_version BETWEEN 1 AND 2147483647)
) STRICT;
