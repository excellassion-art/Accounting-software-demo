const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, '../../data.sqlite');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ══════════════════════════════════════════════════════
// SCHEMA — created automatically on first run
// ══════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'company_admin',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT UNIQUE,
  business_type TEXT DEFAULT 'Trading',
  financial_year INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'PKR',
  address TEXT,
  phone TEXT,
  email TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_companies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'company_admin',
  UNIQUE(user_id, company_id)
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  account_group TEXT NOT NULL,
  account_type TEXT NOT NULL,
  nature TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  PRIMARY KEY (id, company_id)
);

CREATE TABLE IF NOT EXISTS brokers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  party_type TEXT NOT NULL DEFAULT 'Customer',
  phone TEXT,
  whatsapp TEXT,
  email TEXT,
  address TEXT,
  ntn TEXT,
  strn TEXT,
  credit_limit REAL,
  payment_terms TEXT,
  broker_id TEXT,
  brokerage_type TEXT,
  brokerage_rate REAL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT DEFAULT 'Metre',
  default_rate REAL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_title TEXT NOT NULL,
  account_number TEXT,
  iban TEXT,
  branch TEXT,
  opening_balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS opening_balances (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  account_name TEXT,
  balance REAL NOT NULL DEFAULT 0,
  financial_year INTEGER NOT NULL,
  UNIQUE(company_id, account_id, financial_year)
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  txn_type TEXT NOT NULL,
  date TEXT NOT NULL,
  amount REAL,
  invoice_no TEXT,
  party_id TEXT,
  bank_id TEXT,
  to_bank_id TEXT,
  payment_medium TEXT DEFAULT 'cash',
  expense_account_id TEXT,
  metres REAL,
  narration TEXT,
  status TEXT NOT NULL DEFAULT 'posted',
  posted_by TEXT,
  journal_lines TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  date TEXT NOT NULL,
  account_id TEXT NOT NULL,
  account_name TEXT NOT NULL,
  ledger_type TEXT NOT NULL DEFAULT 'account',
  party_id TEXT,
  bank_id TEXT,
  broker_id TEXT,
  debit REAL NOT NULL DEFAULT 0,
  credit REAL NOT NULL DEFAULT 0,
  invoice_no TEXT,
  narration TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  message TEXT,
  dismissed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ══════════════════════════════════════════════════════
-- WHATSAPP GROUP MAPPING (per company)
-- System matches by group_id ONLY, never by group name.
-- ══════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS whatsapp_groups (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  group_type TEXT NOT NULL,
  group_id TEXT NOT NULL,
  label TEXT,
  connected_number TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  last_message_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(company_id, group_type)
);

CREATE TABLE IF NOT EXISTS whatsapp_settings (
  company_id TEXT PRIMARY KEY,
  business_number TEXT,
  provider TEXT DEFAULT 'meta_cloud_api',
  webhook_verify_token TEXT,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS whatsapp_messages_log (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  group_id TEXT,
  group_type TEXT,
  direction TEXT NOT NULL DEFAULT 'inbound',
  message_summary TEXT,
  matched INTEGER NOT NULL DEFAULT 0,
  raw_payload TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_je_company ON journal_entries(company_id);
CREATE INDEX IF NOT EXISTS idx_je_account ON journal_entries(company_id, account_id);
CREATE INDEX IF NOT EXISTS idx_je_party ON journal_entries(party_id);
CREATE INDEX IF NOT EXISTS idx_je_bank ON journal_entries(bank_id);
CREATE INDEX IF NOT EXISTS idx_txn_company ON transactions(company_id);
CREATE INDEX IF NOT EXISTS idx_parties_company ON parties(company_id);
CREATE INDEX IF NOT EXISTS idx_notif_company ON notifications(company_id, dismissed);
CREATE INDEX IF NOT EXISTS idx_wag_company ON whatsapp_groups(company_id);
CREATE INDEX IF NOT EXISTS idx_wag_groupid ON whatsapp_groups(group_id);
CREATE INDEX IF NOT EXISTS idx_wamsg_company ON whatsapp_messages_log(company_id);
`);

// Seed default super admin (only if not exists)
const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@system.com');
if (!existingAdmin) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT INTO users (id, name, email, password_hash, role) VALUES (?,?,?,?,?)')
    .run('u_admin', 'Super Admin', 'admin@system.com', hash, 'super_admin');
  console.log('✅ Default Super Admin created: admin@system.com / admin123');
}

module.exports = db;
