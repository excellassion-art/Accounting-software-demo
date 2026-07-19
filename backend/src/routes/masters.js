const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const auth = require('../middleware/auth');
const router = express.Router({ mergeParams: true });

function checkAccess(req, res, next) {
  const companyId = req.params.companyId;
  if (req.user.role === 'super_admin') return next();
  const link = db.prepare('SELECT id FROM user_companies WHERE user_id = ? AND company_id = ?').get(req.user.id, companyId);
  if (!link) return res.status(403).json({ error: 'Access denied to this company' });
  next();
}
router.use(auth, checkAccess);

// ── PARTIES ──────────────────────────────────
router.get('/parties', (req, res) => {
  const rows = db.prepare(`SELECT p.*, b.name as broker_name FROM parties p LEFT JOIN brokers b ON p.broker_id = b.id WHERE p.company_id = ? ORDER BY p.name`).all(req.params.companyId);
  res.json(rows);
});
router.post('/parties', (req, res) => {
  const { name, party_type, phone, whatsapp, email, address, broker_id, brokerage_type, brokerage_rate } = req.body;
  if (!name) return res.status(400).json({ error: 'Party name required' });
  const id = 'pty_' + uuidv4().split('-')[0];
  db.prepare(`INSERT INTO parties (id,company_id,name,party_type,phone,whatsapp,email,address,broker_id,brokerage_type,brokerage_rate)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, req.params.companyId, name, party_type || 'Customer', phone || null, whatsapp || null, email || null, address || null, broker_id || null, brokerage_type || null, brokerage_rate || null);
  res.status(201).json(db.prepare('SELECT * FROM parties WHERE id = ?').get(id));
});
router.put('/parties/:id', (req, res) => {
  const { name, party_type, phone, email, address, broker_id, brokerage_type, brokerage_rate, status } = req.body;
  db.prepare(`UPDATE parties SET name=?,party_type=?,phone=?,email=?,address=?,broker_id=?,brokerage_type=?,brokerage_rate=?,status=? WHERE id=? AND company_id=?`)
    .run(name, party_type, phone || null, email || null, address || null, broker_id || null, brokerage_type || null, brokerage_rate || null, status || 'active', req.params.id, req.params.companyId);
  res.json(db.prepare('SELECT * FROM parties WHERE id = ?').get(req.params.id));
});
router.delete('/parties/:id', (req, res) => {
  db.prepare('UPDATE parties SET status = ? WHERE id = ? AND company_id = ?').run('inactive', req.params.id, req.params.companyId);
  res.json({ message: 'Party deactivated' });
});

// ── ITEMS ──────────────────────────────────
router.get('/items', (req, res) => res.json(db.prepare('SELECT * FROM items WHERE company_id = ? ORDER BY name').all(req.params.companyId)));
router.post('/items', (req, res) => {
  const { name, unit, default_rate } = req.body;
  if (!name) return res.status(400).json({ error: 'Name required' });
  const id = 'itm_' + uuidv4().split('-')[0];
  db.prepare('INSERT INTO items (id,company_id,name,unit,default_rate) VALUES (?,?,?,?,?)').run(id, req.params.companyId, name, unit || 'Metre', default_rate || null);
  res.status(201).json(db.prepare('SELECT * FROM items WHERE id = ?').get(id));
});

// ── BROKERS ──────────────────────────────────
router.get('/brokers', (req, res) => {
  const rows = db.prepare(`SELECT b.*, COALESCE((SELECT SUM(credit - debit) FROM journal_entries je WHERE je.broker_id = b.id), 0) as outstanding FROM brokers b WHERE b.company_id = ? ORDER BY b.name`).all(req.params.companyId);
  res.json(rows);
});
router.post('/brokers', (req, res) => {
  const { name, phone, email, address } = req.body;
  if (!name) return res.status(400).json({ error: 'Name required' });
  const id = 'brk_' + uuidv4().split('-')[0];
  db.prepare('INSERT INTO brokers (id,company_id,name,phone,email,address) VALUES (?,?,?,?,?,?)').run(id, req.params.companyId, name, phone || null, email || null, address || null);
  res.status(201).json(db.prepare('SELECT * FROM brokers WHERE id = ?').get(id));
});

// ── BANKS ──────────────────────────────────
router.get('/banks', (req, res) => res.json(db.prepare("SELECT * FROM bank_accounts WHERE company_id = ? AND status = 'active' ORDER BY bank_name").all(req.params.companyId)));
router.post('/banks', (req, res) => {
  const { bank_name, account_title, account_number, iban, branch, opening_balance } = req.body;
  if (!bank_name) return res.status(400).json({ error: 'Bank name required' });
  const id = 'bank_' + uuidv4().split('-')[0];
  db.prepare('INSERT INTO bank_accounts (id,company_id,bank_name,account_title,account_number,iban,branch,opening_balance) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, req.params.companyId, bank_name, account_title || '', account_number || null, iban || null, branch || null, opening_balance || 0);
  res.status(201).json(db.prepare('SELECT * FROM bank_accounts WHERE id = ?').get(id));
});

// ── CHART OF ACCOUNTS ──────────────────────────────────
router.get('/accounts', (req, res) => res.json(db.prepare('SELECT * FROM accounts WHERE company_id = ? ORDER BY code').all(req.params.companyId)));
router.post('/accounts', (req, res) => {
  const { code, name, account_group, account_type, nature } = req.body;
  if (!name || !code) return res.status(400).json({ error: 'Code and name required' });
  const id = 'cust_' + uuidv4().split('-')[0];
  db.prepare('INSERT INTO accounts (id,company_id,code,name,account_group,account_type,nature,is_system) VALUES (?,?,?,?,?,?,?,0)')
    .run(id, req.params.companyId, code, name, account_group || 'Other', account_type || 'Expenses', nature || 'DR');
  res.status(201).json(db.prepare('SELECT * FROM accounts WHERE id = ? AND company_id = ?').get(id, req.params.companyId));
});

// ── NOTIFICATIONS ──────────────────────────────────
router.get('/notifications', (req, res) => {
  const { all } = req.query;
  let q = 'SELECT * FROM notifications WHERE company_id = ?';
  if (!all) q += ' AND dismissed = 0';
  q += ' ORDER BY created_at DESC LIMIT 100';
  res.json(db.prepare(q).all(req.params.companyId));
});
router.post('/notifications/:id/dismiss', (req, res) => {
  db.prepare('UPDATE notifications SET dismissed = 1 WHERE id = ? AND company_id = ?').run(req.params.id, req.params.companyId);
  res.json({ message: 'Dismissed' });
});
router.post('/notifications/dismiss-all', (req, res) => {
  db.prepare('UPDATE notifications SET dismissed = 1 WHERE company_id = ? AND dismissed = 0').run(req.params.companyId);
  res.json({ message: 'All dismissed' });
});

module.exports = router;
