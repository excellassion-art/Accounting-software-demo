const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const auth = require('../middleware/auth');
const RE = require('../services/ruleEngine');
const router = express.Router({ mergeParams: true });

function checkAccess(req, res, next) {
  if (req.user.role === 'super_admin') return next();
  const link = db.prepare('SELECT id FROM user_companies WHERE user_id = ? AND company_id = ?').get(req.user.id, req.params.companyId);
  if (!link) return res.status(403).json({ error: 'Access denied to this company' });
  next();
}
router.use(auth, checkAccess);

router.get('/', (req, res) => {
  const { limit = 100, type, dateFrom, dateTo, partyId } = req.query;
  let q = `SELECT t.*, p.name as party_name FROM transactions t LEFT JOIN parties p ON t.party_id = p.id WHERE t.company_id = ?`;
  const params = [req.params.companyId];
  if (type) { q += ' AND t.txn_type = ?'; params.push(type); }
  if (dateFrom) { q += ' AND t.date >= ?'; params.push(dateFrom); }
  if (dateTo) { q += ' AND t.date <= ?'; params.push(dateTo); }
  if (partyId) { q += ' AND t.party_id = ?'; params.push(partyId); }
  q += ' ORDER BY t.date DESC, t.created_at DESC LIMIT ?';
  params.push(+limit);
  res.json(db.prepare(q).all(...params));
});

router.post('/', (req, res) => {
  const txn = req.body;
  const companyId = req.params.companyId;

  const masters = {
    parties: db.prepare("SELECT * FROM parties WHERE company_id = ? AND status = 'active'").all(companyId),
    banks: db.prepare("SELECT * FROM bank_accounts WHERE company_id = ? AND status = 'active'").all(companyId),
    accounts: db.prepare('SELECT * FROM accounts WHERE company_id = ?').all(companyId),
    brokers: db.prepare("SELECT * FROM brokers WHERE company_id = ? AND status = 'active'").all(companyId),
  };

  const errors = RE.validate(txn, masters);
  if (errors.length > 0) return res.status(400).json({ error: errors.join(', '), errors });

  const txnId = uuidv4();
  let ref, entries;

  const tx = db.transaction(() => {
    // Count + ref generation happens inside the same transaction as the
    // insert so it's atomic with respect to other posts of the same type.
    const txnCount = db.prepare('SELECT COUNT(*) as c FROM transactions WHERE company_id = ? AND txn_type = ?').get(companyId, txn.txn_type).c;
    ({ entries, ref } = RE.post({ ...txn, id: txnId }, masters, txnCount));

    db.prepare(`INSERT INTO transactions (id,company_id,ref,txn_type,date,amount,invoice_no,party_id,bank_id,to_bank_id,payment_medium,expense_account_id,metres,narration,posted_by,journal_lines)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      txnId, companyId, ref, txn.txn_type, txn.date, txn.amount || null, txn.invoice_no || null,
      txn.party_id || null, txn.bank_id || null, txn.to_bank_id || null, txn.payment_medium || 'cash',
      txn.expense_account_id || null, txn.metres || null, txn.narration || null, req.user.id,
      txn.journal_lines ? JSON.stringify(txn.journal_lines) : null
    );

    const insEntry = db.prepare(`INSERT INTO journal_entries (id,company_id,transaction_id,ref,date,account_id,account_name,ledger_type,party_id,bank_id,broker_id,debit,credit,invoice_no,narration)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const e of entries) {
      insEntry.run(e.id, companyId, txnId, ref, txn.date, e.account_id, e.account_name, e.ledger_type, e.party_id || null, e.bank_id || null, e.broker_id || null, e.debit, e.credit, txn.invoice_no || null, txn.narration || null);
    }

    db.prepare('INSERT INTO audit_log (id,company_id,user_id,action,entity_type,entity_id,details) VALUES (?,?,?,?,?,?,?)')
      .run(uuidv4(), companyId, req.user.id, 'POST_TRANSACTION', 'transaction', txnId, JSON.stringify({ ref, type: txn.txn_type, amount: txn.amount }));
  });

  try {
    tx();
    res.status(201).json({ ref, entries });
  } catch (e) {
    console.error('Transaction post error:', e);
    res.status(500).json({ error: e.message });
  }
});

router.get('/journal-entries', (req, res) => {
  const { accountId, dateFrom, dateTo, search, limit = 500 } = req.query;
  let q = 'SELECT * FROM journal_entries WHERE company_id = ?';
  const params = [req.params.companyId];
  if (accountId) { q += ' AND account_id = ?'; params.push(accountId); }
  if (dateFrom) { q += ' AND date >= ?'; params.push(dateFrom); }
  if (dateTo) { q += ' AND date <= ?'; params.push(dateTo); }
  if (search) { q += ' AND (account_name LIKE ? OR ref LIKE ? OR narration LIKE ?)'; const s = '%' + search + '%'; params.push(s, s, s); }
  q += ' ORDER BY date DESC, timestamp DESC LIMIT ?';
  params.push(+limit);
  res.json(db.prepare(q).all(...params));
});

module.exports = router;
