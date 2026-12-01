import Database from 'better-sqlite3'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataDir = path.join(__dirname, '..', '..', 'data')

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true })
}

const dbPath = process.env.DB_PATH || path.join(dataDir, 'iroas.db')

export const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT,
    password_hash TEXT NOT NULL,
    google_id TEXT UNIQUE,
    role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'specialist')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS restaurants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT,
    cuisine TEXT,
    description TEXT,
    phone TEXT,
    website TEXT,
    email TEXT,
    city TEXT,
    country TEXT,
    timezone TEXT,
    address TEXT,
    operating_hours TEXT,
    subdomain TEXT,
    custom_domain TEXT,
    domain_suffix TEXT DEFAULT 'iroas.com',
    logo_data_url TEXT,
    primary_color TEXT DEFAULT '#F97316',
    secondary_color TEXT DEFAULT '#F0F72A',
    accent_color TEXT DEFAULT '#BDB8A4',
    font TEXT DEFAULT 'Plus Jakarta Sans',
    theme TEXT DEFAULT 'modern',
    status TEXT NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding', 'pending_approval', 'live', 'rejected', 'deleted')),
    plan TEXT NOT NULL DEFAULT 'Starter',
    settings_json TEXT,
    launched_at TEXT,
    submitted_at TEXT,
    rejection_reason TEXT,
    rejected_at TEXT,
    reviewed_at TEXT,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    deleted_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS menu_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'draft', 'archived')),
    tint TEXT DEFAULT 'tint-green',
    image_data_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS menu_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    price REAL NOT NULL DEFAULT 0,
    veg INTEGER NOT NULL DEFAULT 1,
    tag TEXT,
    prep_minutes INTEGER DEFAULT 15,
    stock_status TEXT NOT NULL DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock', 'low', 'out')),
    stock_count INTEGER,
    status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'draft', 'archived')),
    image_data_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`)

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_menu_categories_restaurant ON menu_categories(restaurant_id, sort_order);
  CREATE INDEX IF NOT EXISTS idx_menu_items_restaurant ON menu_items(restaurant_id, category_id, sort_order);
`)

db.exec(`
  CREATE TABLE IF NOT EXISTS reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    guest_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    guests INTEGER NOT NULL DEFAULT 2,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    author TEXT NOT NULL,
    rating INTEGER NOT NULL DEFAULT 5 CHECK (rating >= 1 AND rating <= 5),
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_reservations_restaurant ON reservations(restaurant_id, date, time);
  CREATE INDEX IF NOT EXISTS idx_reviews_restaurant ON reviews(restaurant_id, status);
`)

// Migration: older databases created before settings_json / domain_suffix existed.
const restaurantColumns = db.prepare('PRAGMA table_info(restaurants)').all()
if (!restaurantColumns.some((col) => col.name === 'settings_json')) {
  db.exec('ALTER TABLE restaurants ADD COLUMN settings_json TEXT')
}
if (!restaurantColumns.some((col) => col.name === 'domain_suffix')) {
  db.exec(`ALTER TABLE restaurants ADD COLUMN domain_suffix TEXT DEFAULT 'iroas.com'`)
}
if (!restaurantColumns.some((col) => col.name === 'submitted_at')) {
  db.exec('ALTER TABLE restaurants ADD COLUMN submitted_at TEXT')
}
if (!restaurantColumns.some((col) => col.name === 'operating_exceptions')) {
  db.exec('ALTER TABLE restaurants ADD COLUMN operating_exceptions TEXT')
}

const userColumns = db.prepare('PRAGMA table_info(users)').all()
if (!userColumns.some((col) => col.name === 'google_id')) {
  db.exec('ALTER TABLE users ADD COLUMN google_id TEXT')
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL')
  } catch {
    // ignore if index already exists / SQLite variant
  }
}

// SQLite cannot alter a CHECK constraint, so rebuild users to allow 'specialist'.
{
  const usersSql = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'`).get()?.sql || ''
  if (usersSql && !usersSql.includes("'specialist'")) {
    const known = ['id', 'name', 'email', 'phone', 'password_hash', 'google_id', 'role', 'created_at']
    const shared = db
      .prepare('PRAGMA table_info(users)')
      .all()
      .map((col) => col.name)
      .filter((name) => known.includes(name))
    db.pragma('foreign_keys = OFF')
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE users__role_mig (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            phone TEXT,
            password_hash TEXT NOT NULL,
            google_id TEXT UNIQUE,
            role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'specialist')),
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          )
        `)
        db.exec(`INSERT INTO users__role_mig (${shared.join(', ')}) SELECT ${shared.join(', ')} FROM users`)
        db.exec('DROP TABLE users')
        db.exec('ALTER TABLE users__role_mig RENAME TO users')
      })()
    } finally {
      db.pragma('foreign_keys = ON')
    }
  }
}

const restaurantTableSql =
  db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'restaurants'`).get()
    ?.sql || ''
if (restaurantTableSql && !restaurantTableSql.includes('pending_approval')) {
  const existingCols = db.prepare('PRAGMA table_info(restaurants)').all().map((col) => col.name)
  db.pragma('foreign_keys = OFF')
  const migrateStatus = db.transaction(() => {
    db.exec(`
      CREATE TABLE restaurants__status_mig (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT,
        cuisine TEXT,
        description TEXT,
        phone TEXT,
        website TEXT,
        email TEXT,
        city TEXT,
        country TEXT,
        timezone TEXT,
        address TEXT,
        operating_hours TEXT,
        subdomain TEXT,
        custom_domain TEXT,
        domain_suffix TEXT DEFAULT 'iroas.com',
        logo_data_url TEXT,
        primary_color TEXT DEFAULT '#F97316',
        secondary_color TEXT DEFAULT '#F0F72A',
        accent_color TEXT DEFAULT '#BDB8A4',
        font TEXT DEFAULT 'Plus Jakarta Sans',
        theme TEXT DEFAULT 'modern',
        status TEXT NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding', 'pending_approval', 'live', 'rejected', 'deleted')),
        plan TEXT NOT NULL DEFAULT 'Starter',
        settings_json TEXT,
        launched_at TEXT,
        submitted_at TEXT,
        rejection_reason TEXT,
        rejected_at TEXT,
        reviewed_at TEXT,
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        deleted_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    const nextCols = db
      .prepare('PRAGMA table_info(restaurants__status_mig)')
      .all()
      .map((col) => col.name)
    const shared = nextCols.filter((col) => existingCols.includes(col))
    db.exec(
      `INSERT INTO restaurants__status_mig (${shared.join(', ')}) SELECT ${shared.join(', ')} FROM restaurants`,
    )
    db.exec('DROP TABLE restaurants')
    db.exec('ALTER TABLE restaurants__status_mig RENAME TO restaurants')
  })
  migrateStatus()
  db.pragma('foreign_keys = ON')
}

const restaurantSqlAfterStatus =
  db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'restaurants'`).get()
    ?.sql || ''
if (restaurantSqlAfterStatus && !restaurantSqlAfterStatus.includes("'rejected'")) {
  const existingCols = db.prepare('PRAGMA table_info(restaurants)').all().map((col) => col.name)
  db.pragma('foreign_keys = OFF')
  const migrateReview = db.transaction(() => {
    db.exec(`
      CREATE TABLE restaurants__review_mig (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT,
        cuisine TEXT,
        description TEXT,
        phone TEXT,
        website TEXT,
        email TEXT,
        city TEXT,
        country TEXT,
        timezone TEXT,
        address TEXT,
        operating_hours TEXT,
        subdomain TEXT,
        custom_domain TEXT,
        domain_suffix TEXT DEFAULT 'iroas.com',
        logo_data_url TEXT,
        primary_color TEXT DEFAULT '#F97316',
        secondary_color TEXT DEFAULT '#F0F72A',
        accent_color TEXT DEFAULT '#BDB8A4',
        font TEXT DEFAULT 'Plus Jakarta Sans',
        theme TEXT DEFAULT 'modern',
        status TEXT NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding', 'pending_approval', 'live', 'rejected', 'deleted')),
        plan TEXT NOT NULL DEFAULT 'Starter',
        settings_json TEXT,
        launched_at TEXT,
        submitted_at TEXT,
        rejection_reason TEXT,
        rejected_at TEXT,
        reviewed_at TEXT,
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        deleted_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    const nextCols = db
      .prepare('PRAGMA table_info(restaurants__review_mig)')
      .all()
      .map((col) => col.name)
    const shared = nextCols.filter((col) => existingCols.includes(col))
    db.exec(
      `INSERT INTO restaurants__review_mig (${shared.join(', ')}) SELECT ${shared.join(', ')} FROM restaurants`,
    )
    db.exec('DROP TABLE restaurants')
    db.exec('ALTER TABLE restaurants__review_mig RENAME TO restaurants')
  })
  migrateReview()
  db.pragma('foreign_keys = ON')
}

db.exec(`
  CREATE TABLE IF NOT EXISTS tenant_review_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    previous_status TEXT,
    new_status TEXT,
    note TEXT,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_tenant_review_events_restaurant
    ON tenant_review_events(restaurant_id, created_at);
`)

db.exec(`
  CREATE TABLE IF NOT EXISTS digital_identities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    reference_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'draft'
      CHECK (status IN ('draft', 'submitted', 'under_review', 'needs_info', 'approved', 'rejected', 'completed')),
    business_name TEXT,
    category TEXT,
    category_other TEXT,
    business_type TEXT,
    description TEXT,
    year_established TEXT,
    contact_person TEXT,
    phone TEXT,
    email TEXT,
    website TEXT,
    address TEXT,
    city TEXT,
    state TEXT,
    country TEXT,
    postal_code TEXT,
    brand_name TEXT,
    primary_brand_info TEXT,
    logo_data_url TEXT,
    social_json TEXT,
    online_presence_json TEXT,
    vertical_fields_json TEXT,
    admin_notes TEXT,
    assets_json TEXT,
    submitted_at TEXT,
    reviewed_at TEXT,
    approved_at TEXT,
    completed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS digital_identity_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity_id INTEGER NOT NULL REFERENCES digital_identities(id) ON DELETE CASCADE,
    previous_status TEXT,
    new_status TEXT NOT NULL,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS product_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity_id INTEGER NOT NULL REFERENCES digital_identities(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_type TEXT NOT NULL
      CHECK (product_type IN ('website', 'digital_business_card', 'mobile_app')),
    status TEXT NOT NULL DEFAULT 'not_started',
    payload_json TEXT,
    admin_notes TEXT,
    submitted_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (identity_id, product_type)
  );

  CREATE TABLE IF NOT EXISTS product_request_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES product_requests(id) ON DELETE CASCADE,
    previous_status TEXT,
    new_status TEXT NOT NULL,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'identity',
    title TEXT NOT NULL,
    body TEXT,
    meta_json TEXT,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS email_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    identity_id INTEGER REFERENCES digital_identities(id) ON DELETE SET NULL,
    product_id INTEGER REFERENCES product_requests(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_digital_identities_status ON digital_identities(status);
  CREATE INDEX IF NOT EXISTS idx_digital_identities_category ON digital_identities(category);
  CREATE INDEX IF NOT EXISTS idx_digital_identity_events_identity ON digital_identity_events(identity_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_product_requests_user ON product_requests(user_id, product_type);
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
`)

// Reservation messaging + guest email + dining tables (M2-T04/T06)
const reservationColumns = db.prepare('PRAGMA table_info(reservations)').all()
if (!reservationColumns.some((col) => col.name === 'guest_email')) {
  db.exec('ALTER TABLE reservations ADD COLUMN guest_email TEXT')
}
if (!reservationColumns.some((col) => col.name === 'table_id')) {
  db.exec('ALTER TABLE reservations ADD COLUMN table_id INTEGER')
}
if (!reservationColumns.some((col) => col.name === 'cancel_token')) {
  db.exec('ALTER TABLE reservations ADD COLUMN cancel_token TEXT')
}

// SQLite cannot alter a CHECK, so widen the status list by rebuilding the table once.
if (!db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'reservations'`).get().sql.includes('no_show')) {
  db.pragma('foreign_keys = OFF')
  db.transaction(() => {
    db.exec(`
      CREATE TABLE reservations_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        guest_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        guests INTEGER NOT NULL DEFAULT 2,
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'seated', 'completed', 'no_show', 'cancelled')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        guest_email TEXT,
        table_id INTEGER,
        cancel_token TEXT
      );
      INSERT INTO reservations_new
        (id, restaurant_id, guest_name, phone, guests, date, time, notes, status, created_at, guest_email, table_id, cancel_token)
        SELECT id, restaurant_id, guest_name, phone, guests, date, time, notes, status, created_at, guest_email, table_id, cancel_token
        FROM reservations;
      DROP TABLE reservations;
      ALTER TABLE reservations_new RENAME TO reservations;
      CREATE INDEX IF NOT EXISTS idx_reservations_restaurant ON reservations(restaurant_id, date, time);
    `)
  })()
  db.pragma('foreign_keys = ON')
}
db.exec('CREATE INDEX IF NOT EXISTS idx_reservations_cancel_token ON reservations(cancel_token)')

db.exec(`
  CREATE TABLE IF NOT EXISTS enquiries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_enquiries_restaurant ON enquiries(restaurant_id, created_at);

  CREATE TABLE IF NOT EXISTS link_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('view', 'click')),
    dest_key TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_link_events_restaurant ON link_events(restaurant_id, created_at);

  CREATE TABLE IF NOT EXISTS guests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    phone_key TEXT NOT NULL,
    phone TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    email TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (restaurant_id, phone_key)
  );
`)

db.exec(`
  CREATE TABLE IF NOT EXISTS message_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    reservation_id INTEGER REFERENCES reservations(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'email',
    to_address TEXT,
    subject TEXT,
    body TEXT NOT NULL,
    send_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'cancelled', 'failed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    sent_at TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_message_jobs_due
    ON message_jobs(status, send_at);

  CREATE TABLE IF NOT EXISTS dining_tables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    seats INTEGER NOT NULL DEFAULT 2,
    zone TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    public_code TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_dining_tables_restaurant
    ON dining_tables(restaurant_id, sort_order);

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    public_code TEXT NOT NULL,
    service_mode TEXT NOT NULL DEFAULT 'pickup'
      CHECK (service_mode IN ('dinein', 'pickup', 'delivery')),
    dining_table_id INTEGER REFERENCES dining_tables(id) ON DELETE SET NULL,
    guest_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    address_json TEXT,
    status TEXT NOT NULL DEFAULT 'new'
      CHECK (status IN ('new', 'accepted', 'preparing', 'ready', 'completed', 'cancelled')),
    payment_method TEXT NOT NULL DEFAULT 'cash'
      CHECK (payment_method IN ('upi', 'cash', 'cod')),
    payment_status TEXT NOT NULL DEFAULT 'payment_pending'
      CHECK (payment_status IN ('payment_pending', 'paid', 'failed', 'refunded')),
    payment_timing TEXT NOT NULL DEFAULT 'bill_now',
    subtotal REAL NOT NULL DEFAULT 0,
    tax REAL NOT NULL DEFAULT 0,
    fees REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    notes TEXT,
    eta_minutes INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    paid_at TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_public_code
    ON orders(restaurant_id, public_code);
  CREATE INDEX IF NOT EXISTS idx_orders_restaurant_status
    ON orders(restaurant_id, status, created_at DESC);

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id INTEGER,
    name TEXT NOT NULL,
    unit_price REAL NOT NULL DEFAULT 0,
    qty INTEGER NOT NULL DEFAULT 1,
    extras_json TEXT
  );
`)

// Migration: dining_tables.public_code for table QR ordering
{
  const cols = db.prepare('PRAGMA table_info(dining_tables)').all()
  if (!cols.some((c) => c.name === 'public_code')) {
    db.exec('ALTER TABLE dining_tables ADD COLUMN public_code TEXT')
  }
  const missing = db
    .prepare(
      `SELECT id FROM dining_tables WHERE public_code IS NULL OR TRIM(public_code) = ''`,
    )
    .all()
  const update = db.prepare('UPDATE dining_tables SET public_code = ? WHERE id = ?')
  for (const row of missing) {
    update.run(`t${row.id}${Math.random().toString(36).slice(2, 6)}`, row.id)
  }
  db.exec(
    `  CREATE INDEX IF NOT EXISTS idx_dining_tables_public_code
     ON dining_tables(restaurant_id, public_code)`,
  )
}

// Migration: message_jobs.order_id for order confirmations
{
  const cols = db.prepare('PRAGMA table_info(message_jobs)').all()
  if (!cols.some((c) => c.name === 'order_id')) {
    db.exec('ALTER TABLE message_jobs ADD COLUMN order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE')
  }
}

// External POS mapping: one row per (restaurant, provider). The external
// restaurant is set server-side only and is the tenant boundary for all
// POS reads — never taken from the browser.
db.exec(`
  CREATE TABLE IF NOT EXISTS restaurant_integrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('ury')),
    external_restaurant TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (restaurant_id, provider)
  );

`)

// Migration: per-tenant URY identity. credential_ref names server-side env
// vars (URY_CRED_<ref>_*); secrets are never stored here. verified_user is the
// URY user last verified for the mapping (non-secret, for audit/uniqueness).
{
  const cols = db.prepare('PRAGMA table_info(restaurant_integrations)').all()
  for (const name of [
    'ury_branch',
    'ury_pos_profile',
    'ury_self_ordering_profile',
    'credential_ref',
    'ury_base_url',
    'ury_site_name',
    'verified_user',
    'verified_at',
  ]) {
    if (!cols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE restaurant_integrations ADD COLUMN ${name} TEXT`)
    }
  }
  // Demo switches: which public features read from URY instead of local records.
  for (const name of ['feature_hours', 'feature_contact', 'feature_menu', 'feature_guest_ordering']) {
    if (!cols.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE restaurant_integrations ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`)
    }
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_integrations_credential
      ON restaurant_integrations(provider, credential_ref) WHERE credential_ref IS NOT NULL;
    -- unique per URY site, not globally (each customer has its own site)
    DROP INDEX IF EXISTS idx_restaurant_integrations_verified_user;
    DROP INDEX IF EXISTS idx_restaurant_integrations_external;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ri_site_verified_user
      ON restaurant_integrations(provider, COALESCE(ury_base_url, ''), COALESCE(ury_site_name, ''), verified_user)
      WHERE verified_user IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ri_site_external
      ON restaurant_integrations(provider, COALESCE(ury_base_url, ''), COALESCE(ury_site_name, ''), external_restaurant);
  `)
}

// Guest orders submitted to URY self-ordering. The order itself lives in URY
// (POS Invoice); this row only tracks the IROAS submission id for safe retries,
// the server-side URY ordering session, and guest contact that URY's
// self-ordering API cannot store yet. ury_session is never sent to the browser.
db.exec(`
  CREATE TABLE IF NOT EXISTS ury_guest_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    submission_id TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('submitting', 'placed', 'rejected', 'unknown', 'failed')),
    ury_session TEXT,
    invoice TEXT,
    response_json TEXT,
    error_code TEXT,
    error_message TEXT,
    guest_name TEXT,
    guest_phone TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (restaurant_id, submission_id)
  );
`)

// Migration: URY table for QR dine-in submissions (NULL = pickup) + linked Customer id.
{
  const cols = db.prepare('PRAGMA table_info(ury_guest_orders)').all()
  if (!cols.some((c) => c.name === 'ury_table')) db.exec('ALTER TABLE ury_guest_orders ADD COLUMN ury_table TEXT')
  if (!cols.some((c) => c.name === 'ury_customer')) db.exec('ALTER TABLE ury_guest_orders ADD COLUMN ury_customer TEXT')
  if (!cols.some((c) => c.name === 'guest_email')) db.exec('ALTER TABLE ury_guest_orders ADD COLUMN guest_email TEXT')
}

// Account security: token_version invalidates older sessions, two_factor = email code at sign-in.
{
  const cols = db.prepare('PRAGMA table_info(users)').all()
  if (!cols.some((c) => c.name === 'token_version')) db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0')
  if (!cols.some((c) => c.name === 'two_factor')) db.exec('ALTER TABLE users ADD COLUMN two_factor INTEGER NOT NULL DEFAULT 0')
  if (!cols.some((c) => c.name === 'password_changed_at')) db.exec('ALTER TABLE users ADD COLUMN password_changed_at TEXT')
  if (!cols.some((c) => c.name === 'disabled')) db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0')
}
db.exec(`
  CREATE TABLE IF NOT EXISTS login_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    email TEXT,
    method TEXT NOT NULL,
    success INTEGER NOT NULL,
    reason TEXT,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_login_events_user ON login_events(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS login_challenges (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tenant_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    area TEXT,
    detail TEXT,
    ip TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_tenant_audit_restaurant ON tenant_audit(restaurant_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS restaurant_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('manager', 'accountant')),
    status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'disabled')),
    invite_token_hash TEXT,
    invite_expires_at TEXT,
    invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (restaurant_id, user_id),
    UNIQUE (user_id)
  );
`)

// Extra URY branches of a restaurant (the primary branch stays in restaurant_integrations).
// Each has its own URY login (sealed in credential_enc) because URY ties a user to one branch.
db.exec(`
  CREATE TABLE IF NOT EXISTS restaurant_branches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    ury_branch TEXT NOT NULL,
    external_restaurant TEXT NOT NULL,
    ury_pos_profile TEXT NOT NULL,
    ury_self_ordering_profile TEXT,
    warehouses_json TEXT NOT NULL DEFAULT '[]',
    integration_user TEXT NOT NULL,
    credential_enc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (restaurant_id, ury_branch)
  );
`)

// Owner-managed integrations (payment gateways, delivery partners, directories, own email/WhatsApp).
// Secrets are sealed with secretBox; webhook_token identifies inbound partner calls.
db.exec(`
  CREATE TABLE IF NOT EXISTS tenant_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    provider TEXT NOT NULL,
    label TEXT,
    config_json TEXT NOT NULL DEFAULT '{}',
    secret_enc TEXT,
    status TEXT NOT NULL DEFAULT 'saved',
    enabled INTEGER NOT NULL DEFAULT 1,
    webhook_token TEXT UNIQUE,
    last_event_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (restaurant_id, kind, provider)
  );

  CREATE TABLE IF NOT EXISTS delivery_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    connection_id INTEGER NOT NULL REFERENCES tenant_connections(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    status TEXT NOT NULL,
    invoice TEXT,
    payload_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (connection_id, external_id)
  );
`)

// Staff-advanced kitchen lane for URY invoices (payment lane stays on POS Invoice.status).
db.exec(`
  CREATE TABLE IF NOT EXISTS ury_order_kitchen (
    restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    invoice_id TEXT NOT NULL,
    step TEXT NOT NULL CHECK (step IN ('received', 'accepted', 'preparing', 'ready', 'completed')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (restaurant_id, invoice_id)
  );
`)

// Migration: orders.payment_timing (bill_now | pay_later)
{
  const cols = db.prepare('PRAGMA table_info(orders)').all()
  if (cols.length && !cols.some((c) => c.name === 'payment_timing')) {
    db.exec(
      `ALTER TABLE orders ADD COLUMN payment_timing TEXT NOT NULL DEFAULT 'bill_now'`,
    )
  }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS platform_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS platform_plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    tagline TEXT,
    price_zar REAL NOT NULL DEFAULT 0,
    billing TEXT NOT NULL DEFAULT 'one-time launch',
    popular INTEGER NOT NULL DEFAULT 0,
    features_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS feature_flags (
    key TEXT PRIMARY KEY,
    description TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS platform_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id TEXT,
    detail TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_platform_audit_created ON platform_audit(created_at DESC);
`)

// Seed default platform plans
{
  const count = db.prepare('SELECT COUNT(*) AS n FROM platform_plans').get().n
  if (count === 0) {
    const insert = db.prepare(
      `INSERT INTO platform_plans (id, name, tagline, price_zar, billing, popular, features_json, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    insert.run(
      'starter',
      'Starter',
      'Launch your digital storefront',
      999,
      'one-time launch',
      0,
      JSON.stringify([
        'Guest website & menu',
        'Business ID QR card',
        'Reservations (basic)',
        'Email notifications',
        'Single location',
      ]),
      1,
    )
    insert.run(
      'growth',
      'Growth',
      'Scale orders and marketing',
      2499,
      'one-time launch',
      1,
      JSON.stringify([
        'Everything in Starter',
        'Incoming orders & KDS',
        'Table QR ordering',
        'Reviews & One Link hub',
        'Priority onboarding review',
      ]),
      2,
    )
    insert.run(
      'enterprise',
      'Enterprise',
      'Multi-site and custom rollout',
      4999,
      'one-time launch',
      0,
      JSON.stringify([
        'Everything in Growth',
        'Multi-location ready',
        'POS integration support',
        'Dedicated success contact',
        'Custom domain assist',
      ]),
      3,
    )
  }
}

// Allow status 'suspended' by rebuilding restaurants from its own current schema (keeps every column and index).
{
  const current = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'restaurants'`).get()?.sql || ''
  const list = "'onboarding', 'pending_approval', 'live', 'rejected', 'deleted'"
  if (current.includes(list) && !current.includes("'suspended'")) {
    const indexes = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'restaurants' AND sql IS NOT NULL`)
      .all()
      .map((r) => r.sql)
    const cols = db.prepare('PRAGMA table_info(restaurants)').all().map((c) => `"${c.name}"`).join(', ')
    const next = current
      .replace(list, `${list}, 'suspended'`)
      .replace(/^CREATE TABLE\s+("?restaurants"?)/i, 'CREATE TABLE restaurants__suspend_mig')
    db.pragma('foreign_keys = OFF')
    db.transaction(() => {
      db.exec(next)
      db.exec(`INSERT INTO restaurants__suspend_mig (${cols}) SELECT ${cols} FROM restaurants`)
      db.exec('DROP TABLE restaurants')
      db.exec('ALTER TABLE restaurants__suspend_mig RENAME TO restaurants')
      for (const sql of indexes) db.exec(sql)
    })()
    db.pragma('foreign_keys = ON')
  }
}

// Seed default feature flags
{
  const count = db.prepare('SELECT COUNT(*) AS n FROM feature_flags').get().n
  if (count === 0) {
    const insert = db.prepare(
      `INSERT INTO feature_flags (key, description, enabled) VALUES (?, ?, ?)`,
    )
    insert.run('kds_v2', 'New kitchen display layout', 1)
    insert.run('ai_menu_copy', 'AI-written dish descriptions · Beta cohort', 1)
    insert.run('table_merge', 'Merge & split tables on the floor · All tenants', 1)
    insert.run('loyalty_wallet', 'Stored-value customer wallet · Internal only', 0)
    insert.run('whatsapp_alerts', 'Order updates over WhatsApp', 0)
  }
}

export default db
