PRAGMA foreign_keys = ON;

CREATE TABLE manufacturer_profiles (
  profile_id   TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  address_line TEXT NOT NULL DEFAULT '',
  postal_city  TEXT NOT NULL DEFAULT '',
  country      TEXT NOT NULL DEFAULT 'PL',
  email        TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE responsible_person_profiles (
  profile_id   TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  address_line TEXT NOT NULL DEFAULT '',
  postal_city  TEXT NOT NULL DEFAULT '',
  country      TEXT NOT NULL DEFAULT 'PL',
  email        TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE safety_info_templates (
  template_id             TEXT PRIMARY KEY,
  name                    TEXT NOT NULL,
  category_scope          TEXT,
  content_pl              TEXT NOT NULL,
  requires_manual_confirm INTEGER NOT NULL DEFAULT 1
                          CHECK (requires_manual_confirm IN (0,1)),
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);

CREATE TABLE category_param_defs (
  param_id       TEXT NOT NULL,
  category_id    TEXT NOT NULL,
  label_pl       TEXT NOT NULL,
  label_zh       TEXT,
  value_type     TEXT NOT NULL
                 CHECK (value_type IN ('string','number','enum','multi_enum','boolean')),
  required       INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0,1)),
  allowed_values TEXT CHECK (allowed_values IS NULL OR json_valid(allowed_values)),
  sort_order     INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  PRIMARY KEY (category_id, param_id),
  CHECK (value_type NOT IN ('enum','multi_enum')
         OR (allowed_values IS NOT NULL AND json_array_length(allowed_values) > 0)),
  CHECK (value_type IN ('enum','multi_enum') OR allowed_values IS NULL)
);
CREATE INDEX idx_category_param_defs_category
  ON category_param_defs (category_id, sort_order);

CREATE TABLE product_templates (
  template_id                   TEXT PRIMARY KEY,
  name                          TEXT NOT NULL,
  template_type                 TEXT NOT NULL DEFAULT 'global'
                                CHECK (template_type IN ('manufacturer','category','global')),
  priority                      INTEGER NOT NULL DEFAULT 0 CHECK (priority >= 0),
  match_rules                   TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(match_rules)),
  defaults                      TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(defaults)),
  category_defaults             TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(category_defaults)),
  field_policies                TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(field_policies)),
  manufacturer_profile_id       TEXT REFERENCES manufacturer_profiles (profile_id),
  responsible_person_profile_id TEXT REFERENCES responsible_person_profiles (profile_id),
  safety_info_template_id       TEXT REFERENCES safety_info_templates (template_id),
  version                       INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at                    TEXT NOT NULL,
  updated_at                    TEXT NOT NULL
);
CREATE INDEX idx_product_templates_ordering
  ON product_templates (template_type, priority);

CREATE TABLE products (
  product_id                    TEXT PRIMARY KEY,
  sygnatura                     TEXT NOT NULL UNIQUE,
  sygnatura_manual_override     INTEGER NOT NULL DEFAULT 0
                                CHECK (sygnatura_manual_override IN (0,1)),
  name                          TEXT NOT NULL,
  category_id                   TEXT,
  category_path                 TEXT,
  offer_product_mode            TEXT NOT NULL DEFAULT 'single'
                                CHECK (offer_product_mode IN ('single','multi')),
  gtin                          TEXT,
  brand                         TEXT NOT NULL DEFAULT 'bez marki',
  condition                     TEXT NOT NULL DEFAULT 'new'
                                CHECK (condition IN ('new','used','refurbished','damaged')),
  manufacturer_code             TEXT,
  package_condition             TEXT
                                CHECK (package_condition IS NULL
                                       OR package_condition IN ('original','damaged','missing')),
  price_minor                   INTEGER,
  stock                         INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  description                   TEXT,
  description_language          TEXT NOT NULL DEFAULT 'polski'
                                CHECK (description_language IN ('polski')),
  safety_info                   TEXT,
  safety_info_confirmed         INTEGER NOT NULL DEFAULT 0
                                CHECK (safety_info_confirmed IN (0,1)),
  manufacturer_profile_id       TEXT REFERENCES manufacturer_profiles (profile_id),
  manufacturer_snapshot         TEXT CHECK (manufacturer_snapshot IS NULL
                                            OR json_valid(manufacturer_snapshot)),
  responsible_person_profile_id TEXT REFERENCES responsible_person_profiles (profile_id),
  responsible_person_snapshot   TEXT CHECK (responsible_person_snapshot IS NULL
                                            OR json_valid(responsible_person_snapshot)),
  category_params               TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(category_params)),
  listing_settings              TEXT CHECK (listing_settings IS NULL OR json_valid(listing_settings)),
  product_status                TEXT NOT NULL DEFAULT 'draft'
                                CHECK (product_status IN ('draft','ready','exported','archived')),
  deleted_at                    TEXT,
  created_at                    TEXT NOT NULL,
  updated_at                    TEXT NOT NULL,
  CHECK (length(name) <= 75),
  CHECK (length(sygnatura) <= 100),
  CHECK (manufacturer_code IS NULL OR length(manufacturer_code) <= 45),
  CHECK (price_minor IS NULL OR price_minor > 0)
);
CREATE INDEX idx_products_status   ON products (product_status);
CREATE INDEX idx_products_category ON products (category_id);
CREATE INDEX idx_products_updated  ON products (updated_at);
CREATE INDEX idx_products_name     ON products (name);
CREATE INDEX idx_products_deleted  ON products (deleted_at);

CREATE TABLE assets (
  asset_id           TEXT PRIMARY KEY,
  product_id         TEXT NOT NULL REFERENCES products (product_id) ON DELETE CASCADE,
  file_path          TEXT,
  url                TEXT,
  checksum           TEXT,
  size               INTEGER CHECK (size IS NULL OR size >= 0),
  sort_order         INTEGER NOT NULL CHECK (sort_order >= 0),
  is_thumbnail       INTEGER NOT NULL DEFAULT 0 CHECK (is_thumbnail IN (0,1)),
  is_ai_generated    INTEGER NOT NULL DEFAULT 0 CHECK (is_ai_generated IN (0,1)),
  needs_ai_watermark INTEGER NOT NULL DEFAULT 0 CHECK (needs_ai_watermark IN (0,1)),
  deleted_at         TEXT,
  created_at         TEXT NOT NULL,
  UNIQUE (product_id, sort_order),
  CHECK (file_path IS NOT NULL OR url IS NOT NULL)
);
CREATE UNIQUE INDEX ux_assets_single_thumbnail
  ON assets (product_id) WHERE is_thumbnail = 1 AND deleted_at IS NULL;
CREATE INDEX idx_assets_product ON assets (product_id, sort_order);
CREATE INDEX idx_assets_deleted ON assets (deleted_at);

CREATE TABLE code_counters (
  template_id  TEXT NOT NULL DEFAULT '',
  scope        TEXT NOT NULL CHECK (scope IN ('template','manufacturer','global')),
  scope_ref_id TEXT NOT NULL DEFAULT '',
  prefix       TEXT NOT NULL DEFAULT '',
  current_seq  INTEGER NOT NULL DEFAULT 0 CHECK (current_seq >= 0),
  digits       INTEGER NOT NULL DEFAULT 6 CHECK (digits BETWEEN 1 AND 10),
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (template_id, scope, scope_ref_id, prefix),
  CHECK (
    (scope = 'global' AND scope_ref_id = '') OR
    (scope = 'template' AND template_id <> '' AND scope_ref_id = template_id) OR
    (scope = 'manufacturer' AND scope_ref_id <> '')
  )
);

CREATE TABLE change_logs (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  change_id   TEXT NOT NULL UNIQUE,
  device_id   TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN (
                'product','asset','manufacturer_profile',
                'responsible_person_profile','safety_info_template','product_template')),
  entity_id   TEXT NOT NULL,
  field       TEXT NOT NULL,
  action      TEXT NOT NULL CHECK (action IN ('create','update','delete')),
  old_value   TEXT,
  new_value   TEXT,
  source      TEXT NOT NULL CHECK (source IN ('desktop','mobile','import','pack','remote')),
  changed_at  TEXT NOT NULL
);
CREATE INDEX idx_change_logs_entity ON change_logs (entity_type, entity_id, seq);
CREATE INDEX idx_change_logs_seq    ON change_logs (seq);

-- 字段级共识快照：每个 peer 的 base
CREATE TABLE entity_field_snapshots (
  entity_type    TEXT NOT NULL CHECK (entity_type IN (
                   'product','asset','manufacturer_profile',
                   'responsible_person_profile','safety_info_template','product_template')),
  entity_id      TEXT NOT NULL,
  field          TEXT NOT NULL,
  peer_device_id TEXT NOT NULL,
  base_value     TEXT,
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id, field, peer_device_id)
);
CREATE INDEX idx_entity_field_snapshots_entity
  ON entity_field_snapshots (entity_type, entity_id);

CREATE TABLE conflict_logs (
  conflict_id       TEXT PRIMARY KEY,
  entity_type       TEXT NOT NULL CHECK (entity_type IN (
                      'product','asset','manufacturer_profile',
                      'responsible_person_profile','safety_info_template','product_template')),
  entity_id         TEXT NOT NULL,
  field             TEXT NOT NULL,
  base_value        TEXT,
  local_value       TEXT,
  remote_value      TEXT,
  local_changed_at  TEXT,
  remote_changed_at TEXT,
  local_device_id   TEXT NOT NULL,
  remote_device_id  TEXT NOT NULL,
  local_seq         INTEGER,
  remote_seq        INTEGER,
  status            TEXT NOT NULL DEFAULT 'unresolved'
                    CHECK (status IN ('unresolved','resolved')),
  resolution        TEXT
                    CHECK (resolution IS NULL
                           OR resolution IN ('keep_local','keep_remote','manual')),
  resolved_value    TEXT,
  resolved_at       TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  CHECK (status <> 'resolved' OR (resolution IS NOT NULL AND resolved_at IS NOT NULL)),
  CHECK (status <> 'unresolved' OR resolution IS NULL)
);
CREATE UNIQUE INDEX ux_conflict_unresolved
  ON conflict_logs (entity_type, entity_id, field, local_device_id, remote_device_id)
  WHERE status = 'unresolved';
CREATE INDEX idx_conflict_logs_status ON conflict_logs (status);
CREATE INDEX idx_conflict_logs_entity ON conflict_logs (entity_type, entity_id);

CREATE TABLE sync_state (
  peer_device_id    TEXT PRIMARY KEY,
  peer_name         TEXT NOT NULL DEFAULT '',
  peer_token        TEXT,
  last_sent_seq     INTEGER NOT NULL DEFAULT 0 CHECK (last_sent_seq >= 0),
  last_received_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_received_seq >= 0),
  last_sync_at      TEXT,
  sync_status       TEXT NOT NULL DEFAULT 'idle'
                    CHECK (sync_status IN
                           ('idle','running','blocked_by_conflict','success','failed')),
  updated_at        TEXT NOT NULL
);

CREATE TABLE change_log_peer_state (
  change_id      TEXT NOT NULL REFERENCES change_logs (change_id) ON DELETE CASCADE,
  peer_device_id TEXT NOT NULL REFERENCES sync_state (peer_device_id) ON DELETE CASCADE,
  synced         INTEGER NOT NULL DEFAULT 0 CHECK (synced IN (0,1)),
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (change_id, peer_device_id)
);
CREATE INDEX idx_change_log_peer_state_pending
  ON change_log_peer_state (peer_device_id, synced);

CREATE TABLE export_jobs (
  job_id              TEXT PRIMARY KEY,
  file_name           TEXT NOT NULL,
  file_path           TEXT NOT NULL DEFAULT '',
  template_id         TEXT REFERENCES product_templates (template_id),
  template_version    INTEGER,
  selected_count      INTEGER NOT NULL DEFAULT 0 CHECK (selected_count >= 0),
  warnings_count      INTEGER NOT NULL DEFAULT 0 CHECK (warnings_count >= 0),
  status              TEXT NOT NULL DEFAULT 'queued'
                      CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
  error_message       TEXT,
  validation_snapshot TEXT CHECK (validation_snapshot IS NULL
                                  OR json_valid(validation_snapshot)),
  created_at          TEXT NOT NULL,
  finished_at         TEXT,
  CHECK (status <> 'succeeded' OR finished_at IS NOT NULL)
);
CREATE INDEX idx_export_jobs_created ON export_jobs (created_at);
CREATE INDEX idx_export_jobs_status  ON export_jobs (status);

CREATE TABLE import_mappings (
  mapping_id       TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  encoding         TEXT NOT NULL DEFAULT 'utf-8'
                   CHECK (encoding IN ('utf-8','utf-8-bom')),
  delimiter        TEXT NOT NULL DEFAULT ','
                   CHECK (delimiter IN (',',';')),
  header_signature TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(header_signature)),
  field_map        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(field_map)),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL CHECK (json_valid(value)),
  updated_at TEXT NOT NULL
);
