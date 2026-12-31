/* 开发种子：向默认 userData 库写入 dev_ 前缀的类目参数、商品与档案，仅用于本地自证，不自动执行。 */
const { mkdirSync } = require('node:fs')
const { join } = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const userData = join(process.env.APPDATA || process.env.HOME || '.', 'Allegro Workbench')
const dbPath = join(userData, 'allegro.sqlite')
const cleanOnly = process.argv.includes('--clean')
const force = process.argv.includes('--force')
const now = new Date().toISOString()

mkdirSync(userData, { recursive: true })
const db = new DatabaseSync(dbPath)
db.exec('PRAGMA foreign_keys = ON')

function hasNonDevData() {
  const row = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM products WHERE product_id NOT LIKE 'dev_%')
        + (SELECT COUNT(*) FROM manufacturer_profiles WHERE profile_id NOT LIKE 'dev_%')
        + (SELECT COUNT(*) FROM category_param_defs WHERE param_id NOT LIKE 'dev_%') AS count`,
    )
    .get()
  return Number(row.count) > 0
}

function cleanDev() {
  db.exec('BEGIN')
  try {
    db.exec("DELETE FROM change_logs WHERE entity_id LIKE 'dev_%'")
    db.exec("DELETE FROM assets WHERE product_id LIKE 'dev_%'")
    db.exec("DELETE FROM products WHERE product_id LIKE 'dev_%'")
    db.exec("DELETE FROM manufacturer_profiles WHERE profile_id LIKE 'dev_%'")
    db.exec("DELETE FROM responsible_person_profiles WHERE profile_id LIKE 'dev_%'")
    db.exec("DELETE FROM category_param_defs WHERE param_id LIKE 'dev_%'")
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

cleanDev()
if (cleanOnly) {
  console.log(`已清理 dev_ 数据：${dbPath}`)
  db.close()
  process.exit(0)
}

if (hasNonDevData() && !force) {
  console.error('检测到非 dev_ 数据；如需继续请加 --force')
  db.close()
  process.exit(1)
}

db.exec('BEGIN')
try {
  const insertParam = db.prepare(
    `INSERT INTO category_param_defs (param_id, category_id, label_pl, label_zh, value_type, required, allowed_values, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertParam.run(
    'dev_material',
    '259497',
    'Materiał',
    '材质',
    'multi_enum',
    1,
    JSON.stringify(['drewno', 'pianka', 'guma', 'plastik']),
    0,
  )
  insertParam.run('dev_color', '259497', 'Kolor', '颜色', 'string', 0, null, 1)

  db.prepare(
    `INSERT INTO manufacturer_profiles (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
     VALUES ('dev_m1', 'Dev Producent', 'ul. Testowa 1', '00-001 Warszawa', 'PL', 'dev@example.com', '123', ?, ?)`,
  ).run(now, now)
  db.prepare(
    `INSERT INTO responsible_person_profiles (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
     VALUES ('dev_r1', 'Dev Osoba', 'ul. Testowa 2', '00-002 Warszawa', 'PL', 'dev2@example.com', '456', ?, ?)`,
  ).run(now, now)

  const insertProduct = db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, name, category_id, category_path, brand, price_minor, stock,
       description, safety_info, safety_info_confirmed, manufacturer_profile_id, responsible_person_profile_id,
       category_params, product_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertProduct.run(
    'dev_p1',
    'DEV-000001',
    'Dev Zabawka antystresowa',
    '259497',
    'Dziecko - Zabawki - Antystresowe',
    'bez marki',
    1999,
    3,
    'Opis testowy',
    'Informacje o bezpieczeństwie',
    1,
    'dev_m1',
    'dev_r1',
    JSON.stringify({ dev_material: ['drewno', 'guma'], dev_color: 'czerwony' }),
    'draft',
    now,
    now,
  )
  insertProduct.run(
    'dev_p2',
    'DEV-000002',
    'Dev Kubek ceramiczny',
    '259497',
    null,
    'DevBrand',
    null,
    0,
    null,
    null,
    0,
    null,
    null,
    JSON.stringify({}),
    'draft',
    now,
    now,
  )

  db.exec('COMMIT')
} catch (error) {
  db.exec('ROLLBACK')
  throw error
}

console.log(`已写入 dev_ 样例数据：${dbPath}`)
console.log('清理：pnpm --filter @allegro/desktop seed:dev -- --clean')
db.close()
