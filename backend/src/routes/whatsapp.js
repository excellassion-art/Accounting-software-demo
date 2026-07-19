const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const auth = require('../middleware/auth');
const router = express.Router({ mergeParams: true });

// Standard group types per specification — matched by group_id only, never by name
const GROUP_TYPES = [
  'Sales', 'Purchases', 'Receipts', 'Payments',
  'Sales Returns', 'Purchase Returns', 'Brokerage',
  'Expenses', 'Manual Entries', 'Adjustment Entries',
];

function checkAccess(req, res, next) {
  if (req.user.role === 'super_admin') return next();
  const link = db.prepare('SELECT id FROM user_companies WHERE user_id = ? AND company_id = ?').get(req.user.id, req.params.companyId);
  if (!link) return res.status(403).json({ error: 'Access denied to this company' });
  next();
}
router.use(auth, checkAccess);

// GET all group mappings for a company (always returns all 10 types, mapped or not)
router.get('/whatsapp-groups', (req, res) => {
  const rows = db.prepare('SELECT * FROM whatsapp_groups WHERE company_id = ?').all(req.params.companyId);
  const byType = {};
  rows.forEach(r => { byType[r.group_type] = r; });
  const result = GROUP_TYPES.map(type => byType[type] || { group_type: type, group_id: '', status: 'unmapped', id: null });
  res.json(result);
});

// POST — create or update a group mapping (upsert by company_id + group_type)
router.post('/whatsapp-groups', (req, res) => {
  const { group_type, group_id, label } = req.body;
  if (!group_type || !GROUP_TYPES.includes(group_type)) return res.status(400).json({ error: 'Valid group_type is required' });
  if (!group_id || !group_id.trim()) return res.status(400).json({ error: 'Group ID is required' });

  const existing = db.prepare('SELECT id FROM whatsapp_groups WHERE company_id = ? AND group_type = ?').get(req.params.companyId, group_type);
  if (existing) {
    db.prepare('UPDATE whatsapp_groups SET group_id = ?, label = ?, status = ? WHERE id = ?')
      .run(group_id.trim(), label || '', 'active', existing.id);
    return res.json(db.prepare('SELECT * FROM whatsapp_groups WHERE id = ?').get(existing.id));
  }
  const id = 'wag_' + uuidv4().split('-')[0];
  db.prepare('INSERT INTO whatsapp_groups (id, company_id, group_type, group_id, label, status) VALUES (?,?,?,?,?,?)')
    .run(id, req.params.companyId, group_type, group_id.trim(), label || '', 'active');
  res.status(201).json(db.prepare('SELECT * FROM whatsapp_groups WHERE id = ?').get(id));
});

// DELETE — unmap a group
router.delete('/whatsapp-groups/:id', (req, res) => {
  db.prepare('DELETE FROM whatsapp_groups WHERE id = ? AND company_id = ?').run(req.params.id, req.params.companyId);
  res.json({ message: 'Group mapping removed' });
});

// GET / POST whatsapp settings (business number, provider choice)
router.get('/whatsapp-settings', (req, res) => {
  const row = db.prepare('SELECT * FROM whatsapp_settings WHERE company_id = ?').get(req.params.companyId);
  res.json(row || { company_id: req.params.companyId, business_number: '', provider: 'meta_cloud_api', reminder_enabled: 1 });
});
router.post('/whatsapp-settings', (req, res) => {
  const { business_number, provider } = req.body;
  const existing = db.prepare('SELECT company_id FROM whatsapp_settings WHERE company_id = ?').get(req.params.companyId);
  if (existing) {
    db.prepare('UPDATE whatsapp_settings SET business_number = ?, provider = ?, updated_at = datetime(\'now\') WHERE company_id = ?')
      .run(business_number || '', provider || 'meta_cloud_api', req.params.companyId);
  } else {
    db.prepare('INSERT INTO whatsapp_settings (company_id, business_number, provider) VALUES (?,?,?)')
      .run(req.params.companyId, business_number || '', provider || 'meta_cloud_api');
  }
  res.json(db.prepare('SELECT * FROM whatsapp_settings WHERE company_id = ?').get(req.params.companyId));
});

// Recent message log for this company (populated once webhook is live)
router.get('/whatsapp-log', (req, res) => {
  const rows = db.prepare('SELECT * FROM whatsapp_messages_log WHERE company_id = ? ORDER BY created_at DESC LIMIT 50').all(req.params.companyId);
  res.json(rows);
});

module.exports = router;
module.exports.GROUP_TYPES = GROUP_TYPES;
