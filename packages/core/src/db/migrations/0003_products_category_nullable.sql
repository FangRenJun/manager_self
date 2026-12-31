-- 0003: products.category_id 可空（CSV 导入空类目落 NULL，去掉 uncategorized 占位）
-- SQLite 无法直接改列可空性：按官方做法重建表（新表 → 复制数据 → 删旧表 → 改名 → 重建索引）。
-- 迁移期间 `PRAGMA foreign_keys=OFF`（由 DDL runner 在事务外切换），提交前用 `PRAGMA foreign_key_check` 自检。
CREATE TABLE products_new (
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

INSERT INTO products_new (
  product_id, sygnatura, sygnatura_manual_override, name, category_id, category_path,
  offer_product_mode, gtin, brand, condition, manufacturer_code, package_condition, price_minor,
  stock, description, description_language, safety_info, safety_info_confirmed,
  manufacturer_profile_id, manufacturer_snapshot, responsible_person_profile_id,
  responsible_person_snapshot, category_params, listing_settings, product_status, deleted_at,
  created_at, updated_at
)
SELECT
  product_id, sygnatura, sygnatura_manual_override, name, category_id, category_path,
  offer_product_mode, gtin, brand, condition, manufacturer_code, package_condition, price_minor,
  stock, description, description_language, safety_info, safety_info_confirmed,
  manufacturer_profile_id, manufacturer_snapshot, responsible_person_profile_id,
  responsible_person_snapshot, category_params, listing_settings, product_status, deleted_at,
  created_at, updated_at
FROM products;

DROP TABLE products;
ALTER TABLE products_new RENAME TO products;

CREATE INDEX idx_products_status   ON products (product_status);
CREATE INDEX idx_products_category ON products (category_id);
CREATE INDEX idx_products_updated  ON products (updated_at);
CREATE INDEX idx_products_name     ON products (name);
CREATE INDEX idx_products_deleted  ON products (deleted_at);
