-- 0002: 上架设置（配送/付款/发货地等）以单 JSON 列存放（方案 A）
ALTER TABLE products ADD COLUMN listing_settings TEXT
  CHECK (listing_settings IS NULL OR json_valid(listing_settings));
