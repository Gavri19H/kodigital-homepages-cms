-- Part B (L8): every ad platform can be approved for sending, not only Meta.
-- Widens three CHECKs:
--   * versions: adapter_type also allows 'generic_https';
--   * releases: adapter_type allows every platform, and release_mode gains
--     'provider_test' (at most 1 day) and 'provider_live' (at most 366 days) for
--     non-Meta platforms; Meta keeps 'meta_test_event' (1 hour) / 'meta_live';
--   * change audit: action also allows 'provider_configure'.
--
-- SQLite cannot alter a CHECK in place. These tables are parents of each other
-- (versions <- heads, releases, audit; releases <- audit), and dropping a parent
-- that still has child rows fails even with deferred foreign keys (the deferred
-- counter is never cleared). So every row is first copied into plain stash
-- tables, the four tables are dropped children-first, recreated parents-first
-- under their final names (identical to 0043/0044/0065 except the widened
-- CHECKs), refilled from the stash, and the stash is dropped. Indexes and
-- triggers are recreated verbatim. No row is added, changed or removed.

CREATE TABLE l8_stash_audit AS SELECT * FROM conversion_provider_change_audit;
CREATE TABLE l8_stash_releases AS SELECT * FROM conversion_provider_execution_releases;
CREATE TABLE l8_stash_heads AS SELECT * FROM conversion_provider_connection_heads;
CREATE TABLE l8_stash_versions AS SELECT * FROM conversion_provider_connection_versions;

DROP TABLE conversion_provider_change_audit;
DROP TABLE conversion_provider_execution_releases;
DROP TABLE conversion_provider_connection_heads;
DROP TABLE conversion_provider_connection_versions;

-- 1. Versions: adapter_type gains 'generic_https'.
CREATE TABLE conversion_provider_connection_versions (
  workspace_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_workspaces(workspace_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  destination_connection_id TEXT NOT NULL COLLATE BINARY,
  config_version INTEGER NOT NULL CHECK(config_version BETWEEN 1 AND 2147483647),
  adapter_type TEXT NOT NULL COLLATE BINARY
    CHECK(adapter_type IN ('meta','google_data_manager','newsbreak','outbrain','taboola','generic_https')),
  account_public_id TEXT NOT NULL COLLATE BINARY
    CHECK(length(CAST(account_public_id AS BLOB)) BETWEEN 1 AND 256
      AND account_public_id NOT GLOB '*[^!-~]*'),
  snapshot_json TEXT NOT NULL COLLATE BINARY
    CHECK(json_valid(snapshot_json) AND json_type(snapshot_json)='object'),
  snapshot_sha256 BLOB NOT NULL CHECK(length(snapshot_sha256)=32),
  credential_alias_id TEXT COLLATE BINARY,
  credential_purpose TEXT COLLATE BINARY,
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  created_by_principal_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  PRIMARY KEY(destination_connection_id,config_version),
  UNIQUE(destination_connection_id,config_version,snapshot_sha256,workspace_id),
  CHECK((credential_alias_id IS NULL)=(credential_purpose IS NULL)),
  CHECK(
    (credential_alias_id IS NULL AND credential_purpose IS NULL) OR
    (adapter_type='meta' AND credential_purpose='meta_access_token') OR
    (adapter_type='google_data_manager' AND credential_purpose='google_oauth_access_token')
  ),
  CHECK(adapter_type IN ('meta','google_data_manager') OR credential_alias_id IS NULL),
  FOREIGN KEY(credential_alias_id,workspace_id,destination_connection_id,adapter_type,credential_purpose)
    REFERENCES conversion_provider_credential_aliases(
      credential_alias_id,workspace_id,destination_connection_id,adapter_type,purpose
    ) ON UPDATE RESTRICT ON DELETE RESTRICT
) STRICT;

INSERT INTO conversion_provider_connection_versions(
  workspace_id,destination_connection_id,config_version,adapter_type,account_public_id,snapshot_json,
  snapshot_sha256,credential_alias_id,credential_purpose,created_at,created_by_principal_id
)
SELECT workspace_id,destination_connection_id,config_version,adapter_type,account_public_id,snapshot_json,
  snapshot_sha256,credential_alias_id,credential_purpose,created_at,created_by_principal_id
FROM l8_stash_versions;

-- 2. Heads: unchanged (as in 0065); rebuilt only because they reference versions.
CREATE TABLE conversion_provider_connection_heads (
  destination_connection_id TEXT PRIMARY KEY NOT NULL COLLATE BINARY,
  workspace_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_workspaces(workspace_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  current_config_version INTEGER NOT NULL CHECK(current_config_version BETWEEN 1 AND 2147483647),
  current_snapshot_sha256 BLOB NOT NULL CHECK(length(current_snapshot_sha256)=32),
  status TEXT NOT NULL COLLATE BINARY CHECK(status IN ('disabled','test_only','live')),
  updated_at INTEGER NOT NULL CHECK(updated_at>=0),
  row_version INTEGER NOT NULL CHECK(row_version BETWEEN 1 AND 2147483647),
  UNIQUE(destination_connection_id,workspace_id),
  FOREIGN KEY(destination_connection_id,current_config_version,current_snapshot_sha256,workspace_id)
    REFERENCES conversion_provider_connection_versions(
      destination_connection_id,config_version,snapshot_sha256,workspace_id
    ) ON UPDATE RESTRICT ON DELETE RESTRICT
) STRICT;

INSERT INTO conversion_provider_connection_heads(
  destination_connection_id,workspace_id,current_config_version,current_snapshot_sha256,
  status,updated_at,row_version
)
SELECT destination_connection_id,workspace_id,current_config_version,current_snapshot_sha256,
  status,updated_at,row_version
FROM l8_stash_heads;

-- 3. Releases: every platform; each mode belongs to Meta or to the others.
CREATE TABLE conversion_provider_execution_releases (
  release_id TEXT PRIMARY KEY NOT NULL COLLATE BINARY
    CHECK(length(release_id)=36 AND release_id=lower(release_id)
      AND substr(release_id,9,1)='-' AND substr(release_id,14,1)='-'
      AND substr(release_id,15,1)='7' AND substr(release_id,19,1)='-'
      AND substr(release_id,20,1) IN ('8','9','a','b') AND substr(release_id,24,1)='-'
      AND length(replace(release_id,'-',''))=32
      AND replace(release_id,'-','') NOT GLOB '*[^0-9a-f]*'),
  workspace_id TEXT NOT NULL COLLATE BINARY,
  destination_connection_id TEXT NOT NULL COLLATE BINARY,
  config_version INTEGER NOT NULL CHECK(config_version BETWEEN 1 AND 2147483647),
  source_snapshot_sha256 BLOB NOT NULL CHECK(length(source_snapshot_sha256)=32),
  adapter_type TEXT NOT NULL COLLATE BINARY
    CHECK(adapter_type IN ('meta','google_data_manager','newsbreak','outbrain','taboola','generic_https')),
  account_public_id TEXT NOT NULL COLLATE BINARY
    CHECK(length(CAST(account_public_id AS BLOB)) BETWEEN 1 AND 256
      AND account_public_id NOT GLOB '*[^!-~]*'),
  release_mode TEXT NOT NULL COLLATE BINARY
    CHECK(release_mode IN ('meta_test_event','meta_live','provider_test','provider_live')),
  approval_packet_sha256 BLOB NOT NULL CHECK(length(approval_packet_sha256)=32),
  status TEXT NOT NULL COLLATE BINARY CHECK(status IN ('active','revoked','expired')),
  activated_at INTEGER NOT NULL CHECK(activated_at>=0),
  expires_at INTEGER NOT NULL,
  activated_by_principal_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  updated_at INTEGER NOT NULL CHECK(updated_at>=activated_at),
  updated_by_principal_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  row_version INTEGER NOT NULL CHECK(row_version BETWEEN 1 AND 2147483647),
  UNIQUE(release_id,destination_connection_id),
  CHECK(expires_at>activated_at AND (
    (adapter_type='meta' AND release_mode='meta_test_event' AND expires_at-activated_at<=3600) OR
    (adapter_type='meta' AND release_mode='meta_live' AND expires_at-activated_at<=31622400) OR
    (adapter_type!='meta' AND release_mode='provider_test' AND expires_at-activated_at<=86400) OR
    (adapter_type!='meta' AND release_mode='provider_live' AND expires_at-activated_at<=31622400)
  )),
  FOREIGN KEY(destination_connection_id,config_version,source_snapshot_sha256,workspace_id)
    REFERENCES conversion_provider_connection_versions(
      destination_connection_id,config_version,snapshot_sha256,workspace_id
    ) ON UPDATE RESTRICT ON DELETE RESTRICT
) STRICT;

INSERT INTO conversion_provider_execution_releases(
  release_id,workspace_id,destination_connection_id,config_version,source_snapshot_sha256,
  adapter_type,account_public_id,release_mode,approval_packet_sha256,status,
  activated_at,expires_at,activated_by_principal_id,updated_at,updated_by_principal_id,row_version
)
SELECT release_id,workspace_id,destination_connection_id,config_version,source_snapshot_sha256,
  adapter_type,account_public_id,release_mode,approval_packet_sha256,status,
  activated_at,expires_at,activated_by_principal_id,updated_at,updated_by_principal_id,row_version
FROM l8_stash_releases;

-- 4. Change audit: action gains 'provider_configure'.
CREATE TABLE conversion_provider_change_audit (
  audit_id TEXT PRIMARY KEY NOT NULL COLLATE BINARY
    CHECK(length(audit_id)=36 AND audit_id=lower(audit_id)
      AND substr(audit_id,9,1)='-' AND substr(audit_id,14,1)='-'
      AND substr(audit_id,15,1)='7' AND substr(audit_id,19,1)='-'
      AND substr(audit_id,20,1) IN ('8','9','a','b') AND substr(audit_id,24,1)='-'
      AND length(replace(audit_id,'-',''))=32
      AND replace(audit_id,'-','') NOT GLOB '*[^0-9a-f]*'),
  workspace_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_workspaces(workspace_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  destination_connection_id TEXT NOT NULL COLLATE BINARY,
  principal_id TEXT NOT NULL COLLATE BINARY
    REFERENCES conversion_admin_principals(principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  action TEXT NOT NULL COLLATE BINARY CHECK(action IN ('meta_configure','provider_configure')),
  from_status TEXT COLLATE BINARY
    CHECK(from_status IS NULL OR from_status IN ('disabled','test_only','live')),
  to_status TEXT NOT NULL COLLATE BINARY CHECK(to_status IN ('disabled','test_only','live')),
  config_version INTEGER NOT NULL CHECK(config_version BETWEEN 1 AND 2147483647),
  release_id TEXT COLLATE BINARY,
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  FOREIGN KEY(destination_connection_id,config_version)
    REFERENCES conversion_provider_connection_versions(destination_connection_id,config_version)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(release_id,destination_connection_id)
    REFERENCES conversion_provider_execution_releases(release_id,destination_connection_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) STRICT;

INSERT INTO conversion_provider_change_audit(
  audit_id,workspace_id,destination_connection_id,principal_id,action,from_status,to_status,
  config_version,release_id,created_at
)
SELECT audit_id,workspace_id,destination_connection_id,principal_id,action,from_status,to_status,
  config_version,release_id,created_at
FROM l8_stash_audit;

DROP TABLE l8_stash_audit;
DROP TABLE l8_stash_releases;
DROP TABLE l8_stash_heads;
DROP TABLE l8_stash_versions;

-- Indexes, verbatim from 0043, 0044 and 0065.
CREATE INDEX idx_conversion_provider_versions_workspace_provider_account_version
  ON conversion_provider_connection_versions(workspace_id,adapter_type,account_public_id,config_version);
CREATE INDEX idx_conversion_provider_heads_workspace_status_destination
  ON conversion_provider_connection_heads(workspace_id,status,destination_connection_id);
CREATE UNIQUE INDEX uq_conversion_provider_release_one_active_destination
  ON conversion_provider_execution_releases(destination_connection_id)
  WHERE status='active';
CREATE INDEX idx_conversion_provider_releases_active_expiry
  ON conversion_provider_execution_releases(status,expires_at,destination_connection_id);
CREATE INDEX idx_conversion_provider_releases_approval
  ON conversion_provider_execution_releases(approval_packet_sha256,release_id);
CREATE INDEX idx_conversion_provider_change_audit_destination_created
  ON conversion_provider_change_audit(workspace_id,destination_connection_id,created_at);

-- Triggers, verbatim from 0043, 0044 and 0065.
CREATE TRIGGER trg_conversion_provider_version_immutable_update
BEFORE UPDATE ON conversion_provider_connection_versions
BEGIN SELECT RAISE(ABORT,'conversion_provider_version_immutable'); END;

CREATE TRIGGER trg_conversion_provider_version_immutable_delete
BEFORE DELETE ON conversion_provider_connection_versions
BEGIN SELECT RAISE(ABORT,'conversion_provider_version_immutable'); END;

CREATE TRIGGER trg_conversion_provider_head_identity_immutable
BEFORE UPDATE OF destination_connection_id,workspace_id ON conversion_provider_connection_heads
WHEN NEW.destination_connection_id IS NOT OLD.destination_connection_id
  OR NEW.workspace_id IS NOT OLD.workspace_id
BEGIN SELECT RAISE(ABORT,'conversion_provider_head_identity_immutable'); END;

CREATE TRIGGER trg_conversion_provider_head_protected_delete
BEFORE DELETE ON conversion_provider_connection_heads
BEGIN SELECT RAISE(ABORT,'conversion_provider_head_protected'); END;

CREATE TRIGGER trg_conversion_provider_release_identity_immutable
BEFORE UPDATE OF release_id,workspace_id,destination_connection_id,config_version,
  source_snapshot_sha256,adapter_type,account_public_id,release_mode,
  approval_packet_sha256,activated_at,expires_at,activated_by_principal_id
  ON conversion_provider_execution_releases
WHEN NEW.release_id IS NOT OLD.release_id
  OR NEW.workspace_id IS NOT OLD.workspace_id
  OR NEW.destination_connection_id IS NOT OLD.destination_connection_id
  OR NEW.config_version IS NOT OLD.config_version
  OR NEW.source_snapshot_sha256 IS NOT OLD.source_snapshot_sha256
  OR NEW.adapter_type IS NOT OLD.adapter_type
  OR NEW.account_public_id IS NOT OLD.account_public_id
  OR NEW.release_mode IS NOT OLD.release_mode
  OR NEW.approval_packet_sha256 IS NOT OLD.approval_packet_sha256
  OR NEW.activated_at IS NOT OLD.activated_at
  OR NEW.expires_at IS NOT OLD.expires_at
  OR NEW.activated_by_principal_id IS NOT OLD.activated_by_principal_id
BEGIN SELECT RAISE(ABORT,'conversion_provider_release_identity_immutable'); END;

CREATE TRIGGER trg_conversion_provider_release_cas_transition
BEFORE UPDATE OF status,updated_at,updated_by_principal_id,row_version
  ON conversion_provider_execution_releases
WHEN OLD.status!='active'
  OR NEW.status NOT IN ('revoked','expired')
  OR NEW.row_version!=OLD.row_version+1
  OR NEW.updated_at<OLD.updated_at
  OR NEW.updated_by_principal_id IS NULL
BEGIN SELECT RAISE(ABORT,'conversion_provider_release_cas_invalid'); END;

CREATE TRIGGER trg_conversion_provider_release_protected_delete
BEFORE DELETE ON conversion_provider_execution_releases
BEGIN SELECT RAISE(ABORT,'conversion_provider_release_protected'); END;

CREATE TRIGGER trg_conversion_provider_change_audit_no_update
BEFORE UPDATE ON conversion_provider_change_audit
BEGIN SELECT RAISE(ABORT,'conversion_provider_change_audit_append_only'); END;

CREATE TRIGGER trg_conversion_provider_change_audit_no_delete
BEFORE DELETE ON conversion_provider_change_audit
BEGIN SELECT RAISE(ABORT,'conversion_provider_change_audit_append_only'); END;
