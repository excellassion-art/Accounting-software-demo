const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const auth = require('../middleware/auth');
const router = express.Router();

// Default Chart of Accounts — includes corrected Sales/Purchase Discount & Claims
const DEFAULT_COA = [
  ['a_cash','1001','Cash in Hand','Current Assets','Assets','DR'],
  ['a_debtors','1003','Trade Debtors','Current Assets','Assets','DR'],
  ['a_stock','1004','Stock in Trade','Current Assets','Assets','DR'],
  ['a_advances','1005','Advances','Current Assets','Assets','DR'],
  ['l_creditors','2001','Trade Creditors','Current Liabilities','Liabilities','CR'],
  ['l_brok_pay','2002','Brokerage Payable','Current Liabilities','Liabilities','CR'],
  ['l_exp_pay','2003','Outstanding Expenses','Current Liabilities','Liabilities','CR'],
  ['eq_capital','3001','Capital Account','Capital','Capital','CR'],
  ['eq_drawings','3002','Drawings','Capital','Capital','DR'],
  ['i_sales','4001','Sales','Income','Income','CR'],
  ['i_sales_ret','4002','Sales Return','Income','Income','DR'],
  ['i_disc_recv','4003','Discount Received','Income','Income','CR'],
  ['i_other','4004','Other Income','Income','Income','CR'],
  ['i_sales_discount','4005','Sales Discount','Income','Income','DR'],
  ['i_sales_claim','4006','Sales Claim','Income','Income','DR'],
  ['e_purchases','5001','Purchases','Cost of Goods','Expenses','DR'],
  ['e_purch_ret','5002','Purchase Return','Cost of Goods','Expenses','CR'],
  ['e_brokerage','5003','Brokerage Expense','Operating Expenses','Expenses','DR'],
  ['e_salary','5004','Salaries','Operating Expenses','Expenses','DR'],
  ['e_rent','5005','Rent','Operating Expenses','Expenses','DR'],
  ['e_electricity','5006','Electricity','Operating Expenses','Expenses','DR'],
  ['e_fuel','5007','Fuel','Operating Expenses','Expenses','DR'],
  ['e_freight','5008','Freight','Operating Expenses','Expenses','DR'],
  ['e_disc_allow','5009','Discount Allowed','Operating Expenses','Expenses','DR'],
  ['e_claims','5010','Claims','Operating Expenses','Expenses','DR'],
  ['e_stationery','5011','Stationery','Operating Expenses','Expenses','DR'],
  ['e_telephone','5012','Telephone & Internet','Operating Expenses','Expenses','DR'],
  ['e_repair','5013','Repair & Maintenance','Operating Expenses','Expenses','DR'],
  ['e_packing','5014','Packing','Operating Expenses','Expenses','DR'],
  ['e_misc','5015','Miscellaneous','Operating Expenses','Expenses','DR'],
  ['e_purch_discount','5016','Purchase Discount','Cost of Goods','Expenses','CR'],
  ['e_purch_claims','5017','Purchase Claims','Cost of Goods','Expenses','CR'],
];

router.get('/', auth, (req, res) => {
  let rows;
  if (req.user.role === 'super_admin') {
    rows = db.prepare('SELECT * FROM companies ORDER BY created_at DESC').all();
  } else {
    rows = db.prepare(`SELECT c.* FROM companies c JOIN user_companies uc ON c.id = uc.company_id WHERE uc.user_id = ?`).all(req.user.id);
  }
  res.json(rows);
});

router.post('/', auth, (req, res) => {
  const { name, businessType, financialYear, currency, address, phone, email, openingCash, openingCapital, banks, parties, brokers } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Company name required' });

  const coId = 'co_' + uuidv4().split('-')[0];
  const coCode = 'CO-' + Date.now().toString().slice(-6);
  const fy = +financialYear || new Date().getFullYear();

  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO companies (id,name,code,business_type,financial_year,currency,address,phone,email,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(coId, name.trim(), coCode, businessType || 'Trading', fy, currency || 'PKR', address || '', phone || '', email || '', req.user.id);

    db.prepare('INSERT INTO user_companies (id,user_id,company_id,role) VALUES (?,?,?,?)')
      .run(uuidv4(), req.user.id, coId, req.user.role);

    const insAcc = db.prepare('INSERT INTO accounts (id,company_id,code,name,account_group,account_type,nature,is_system) VALUES (?,?,?,?,?,?,?,1)');
    for (const [id, code, aname, grp, type, nature] of DEFAULT_COA) {
      insAcc.run(id, coId, code, aname, grp, type, nature);
    }

    if (+openingCash > 0) {
      db.prepare('INSERT INTO opening_balances (id,company_id,account_id,account_name,balance,financial_year) VALUES (?,?,?,?,?,?)')
        .run(uuidv4(), coId, 'a_cash', 'Cash in Hand', +openingCash, fy);
    }
    if (+openingCapital > 0) {
      db.prepare('INSERT INTO opening_balances (id,company_id,account_id,account_name,balance,financial_year) VALUES (?,?,?,?,?,?)')
        .run(uuidv4(), coId, 'eq_capital', 'Capital Account', -(+openingCapital), fy);
    }

    // Wizard banks
    const insBank = db.prepare('INSERT INTO bank_accounts (id,company_id,bank_name,account_title,account_number,opening_balance) VALUES (?,?,?,?,?,?)');
    (banks || []).forEach(b => {
      insBank.run('bank_' + uuidv4().split('-')[0], coId, b.name || b.bank_name || '', b.accountTitle || b.account_title || '', b.accountNumber || b.account_number || '', +(b.openingBalance || b.opening_balance || 0));
    });

    // Wizard brokers
    const insBroker = db.prepare('INSERT INTO brokers (id,company_id,name,phone,email) VALUES (?,?,?,?,?)');
    (brokers || []).forEach(b => {
      insBroker.run('brk_' + uuidv4().split('-')[0], coId, b.name || '', b.phone || '', b.email || '');
    });

    // Wizard parties
    const insParty = db.prepare('INSERT INTO parties (id,company_id,name,party_type,phone) VALUES (?,?,?,?,?)');
    (parties || []).forEach(p => {
      insParty.run('pty_' + uuidv4().split('-')[0], coId, p.name || '', p.type || p.party_type || 'Customer', p.phone || '');
    });
  });
  tx();

  const co = db.prepare('SELECT * FROM companies WHERE id = ?').get(coId);
  res.status(201).json(co);
});

router.get('/:id/summary', auth, (req, res) => {
  const co = db.prepare('SELECT * FROM companies WHERE id = ?').get(req.params.id);
  if (!co) return res.status(404).json({ error: 'Not found' });
  const txnCount = db.prepare('SELECT COUNT(*) as c FROM transactions WHERE company_id = ?').get(req.params.id).c;
  const partyCount = db.prepare('SELECT COUNT(*) as c FROM parties WHERE company_id = ?').get(req.params.id).c;
  res.json({ ...co, txn_count: txnCount, party_count: partyCount });
});

module.exports = router;
