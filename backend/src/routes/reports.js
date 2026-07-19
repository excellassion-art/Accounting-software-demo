const express = require('express');
const db = require('../db/database');
const auth = require('../middleware/auth');
const router = express.Router({ mergeParams: true });

function checkAccess(req, res, next) {
  if (req.user.role === 'super_admin') return next();
  const link = db.prepare('SELECT id FROM user_companies WHERE user_id = ? AND company_id = ?').get(req.user.id, req.params.companyId);
  if (!link) return res.status(403).json({ error: 'Access denied' });
  next();
}
router.use(auth, checkAccess);

function getEntries(companyId, dateFrom, dateTo) {
  let q = 'SELECT * FROM journal_entries WHERE company_id = ?';
  const p = [companyId];
  if (dateFrom) { q += ' AND date >= ?'; p.push(dateFrom); }
  if (dateTo) { q += ' AND date <= ?'; p.push(dateTo); }
  return db.prepare(q).all(...p);
}
function getOpeningBalances(companyId, year) {
  const rows = db.prepare('SELECT * FROM opening_balances WHERE company_id = ? AND financial_year = ?').all(companyId, year);
  const ob = {};
  rows.forEach(r => { ob[r.account_id] = r.balance; });
  return ob;
}
function buildTB(entries, ob) {
  const tb = {};
  Object.entries(ob).forEach(([id, bal]) => {
    if (!tb[id]) tb[id] = { dr: 0, cr: 0, name: id };
    if (bal >= 0) tb[id].dr += bal; else tb[id].cr += Math.abs(bal);
  });
  entries.forEach(e => {
    if (!tb[e.account_id]) tb[e.account_id] = { dr: 0, cr: 0, name: e.account_name };
    tb[e.account_id].dr += e.debit;
    tb[e.account_id].cr += e.credit;
    if (e.account_name) tb[e.account_id].name = e.account_name;
  });
  return tb;
}

router.get('/trial-balance', (req, res) => {
  const year = req.query.year || db.prepare('SELECT financial_year FROM companies WHERE id = ?').get(req.params.companyId)?.financial_year;
  const entries = getEntries(req.params.companyId, req.query.dateFrom, req.query.dateTo);
  const ob = getOpeningBalances(req.params.companyId, year);
  const accounts = db.prepare('SELECT * FROM accounts WHERE company_id = ? ORDER BY code').all(req.params.companyId);
  const tb = buildTB(entries, ob);
  const rows = [];
  let totDr = 0, totCr = 0;
  Object.entries(tb).forEach(([id, d]) => {
    if (d.dr === 0 && d.cr === 0) return;
    const acct = accounts.find(a => a.id === id);
    rows.push({ id, code: acct?.code || '', name: d.name, account_type: acct?.account_type || '', dr: d.dr, cr: d.cr });
    totDr += d.dr; totCr += d.cr;
  });
  rows.sort((a, b) => (a.code || '').localeCompare(b.code || ''));
  res.json({ rows, totDr, totCr, balanced: Math.abs(totDr - totCr) < 0.01 });
});

router.get('/income-statement', (req, res) => {
  const year = req.query.year || db.prepare('SELECT financial_year FROM companies WHERE id = ?').get(req.params.companyId)?.financial_year;
  const entries = getEntries(req.params.companyId, req.query.dateFrom, req.query.dateTo);
  const ob = getOpeningBalances(req.params.companyId, year);
  const accounts = db.prepare('SELECT * FROM accounts WHERE company_id = ?').all(req.params.companyId);
  const tb = buildTB(entries, ob);
  const g = id => { const a = tb[id]; return a ? (a.dr - a.cr) : 0; };

  const sales = -g('i_sales'), sRet = g('i_sales_ret'), sDis = g('i_sales_discount'), sClaim = g('i_sales_claim');
  const netSales = sales - sRet - sDis - sClaim;
  const purchases = g('e_purchases'), pRet = -g('e_purch_ret'), pDis = -g('e_purch_discount'), pClaim = -g('e_purch_claims');
  const netPurchases = purchases - pRet - pDis - pClaim;
  const grossProfit = netSales - netPurchases;

  const expAccounts = accounts.filter(a => a.account_type === 'Expenses' && !['e_purchases','e_purch_ret','e_purch_discount','e_purch_claims'].includes(a.id));
  const expenses = expAccounts.map(a => ({ id: a.id, name: a.name, amount: Math.max(0, g(a.id)) })).filter(x => x.amount > 0);
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const netProfit = grossProfit - totalExpenses;

  res.json({ sales, sRet, salesDiscount: sDis, salesClaim: sClaim, netSales, purchases, pRet, purchDiscount: pDis, purchClaims: pClaim, netPurchases, grossProfit, expenses, totalExpenses, netProfit });
});

router.get('/balance-sheet', (req, res) => {
  const year = req.query.year || db.prepare('SELECT financial_year FROM companies WHERE id = ?').get(req.params.companyId)?.financial_year;
  const entries = getEntries(req.params.companyId);
  const ob = getOpeningBalances(req.params.companyId, year);
  const accounts = db.prepare('SELECT * FROM accounts WHERE company_id = ?').all(req.params.companyId);
  const tb = buildTB(entries, ob);
  const g = id => { const a = tb[id]; return a ? (a.dr - a.cr) : 0; };

  const banks = db.prepare('SELECT * FROM bank_accounts WHERE company_id = ?').all(req.params.companyId);
  const bankEntries = entries.filter(e => e.ledger_type === 'bank');
  const bankBal = banks.reduce((sum, bk) => {
    const be = bankEntries.filter(e => e.bank_id === bk.id);
    return sum + bk.opening_balance + be.reduce((s, e) => s + e.debit - e.credit, 0);
  }, 0);

  const partyEntries = entries.filter(e => e.ledger_type === 'party');
  const partyBals = {};
  partyEntries.forEach(e => {
    if (!partyBals[e.account_id]) partyBals[e.account_id] = { name: e.account_name, net: 0 };
    partyBals[e.account_id].net += e.debit - e.credit;
  });
  const debtors = Object.values(partyBals).filter(p => p.net > 0).reduce((s, p) => s + p.net, 0);
  const creditors = Object.values(partyBals).filter(p => p.net < 0).reduce((s, p) => s + Math.abs(p.net), 0);

  const brokerBals = {};
  entries.filter(e => e.ledger_type === 'broker').forEach(e => {
    if (!brokerBals[e.account_id]) brokerBals[e.account_id] = 0;
    brokerBals[e.account_id] += e.credit - e.debit;
  });
  const brokeragePay = Math.max(0, Object.values(brokerBals).reduce((s, v) => s + v, 0));

  const sales = -g('i_sales'), sRet = g('i_sales_ret'), sDis = g('i_sales_discount'), sClaim = g('i_sales_claim');
  const purch = g('e_purchases'), pRet = -g('e_purch_ret'), pDis = -g('e_purch_discount'), pClaim = -g('e_purch_claims');
  const grossP = (sales - sRet - sDis - sClaim) - (purch - pRet - pDis - pClaim);
  const expAccts = accounts.filter(a => a.account_type === 'Expenses' && !['e_purchases','e_purch_ret','e_purch_discount','e_purch_claims'].includes(a.id));
  const totExp = expAccts.reduce((s, a) => s + Math.max(0, g(a.id)), 0);
  const netProfit = grossP - totExp;

  const cash = Math.max(0, (ob['a_cash'] || 0) + entries.filter(e => e.account_id === 'a_cash').reduce((s, e) => s + e.debit - e.credit, 0));
  const capital = -g('eq_capital'), drawings = g('eq_drawings');

  res.json({
    assets: { cash, banks: Math.max(0, bankBal), debtors, stock: Math.max(0, g('a_stock')), advances: Math.max(0, g('a_advances')) },
    liabilities: { creditors, brokeragePay, outstandingExp: Math.max(0, -g('l_exp_pay')) },
    capital: { opening: capital, drawings, profit: netProfit, closing: capital - drawings + netProfit },
  });
});

router.get('/ledger/:accountId', (req, res) => {
  const { accountId } = req.params;
  const { dateFrom, dateTo } = req.query;
  let q = 'SELECT * FROM journal_entries WHERE company_id = ? AND account_id = ?';
  const p = [req.params.companyId, accountId];
  if (dateFrom) { q += ' AND date >= ?'; p.push(dateFrom); }
  if (dateTo) { q += ' AND date <= ?'; p.push(dateTo); }
  q += ' ORDER BY date, timestamp';
  const rows = db.prepare(q).all(...p);
  const year = db.prepare('SELECT financial_year FROM companies WHERE id = ?').get(req.params.companyId)?.financial_year;
  const obRow = db.prepare('SELECT balance FROM opening_balances WHERE company_id = ? AND account_id = ? AND financial_year = ?').get(req.params.companyId, accountId, year);
  let runBal = obRow ? obRow.balance : 0;
  const entries = rows.map(e => { runBal += e.debit - e.credit; return { ...e, running_balance: runBal }; });
  res.json({ entries, closing_balance: runBal });
});

router.get('/money-flow', (req, res) => {
  const { dateFrom, dateTo } = req.query;
  let q = `SELECT je.*, ba.bank_name FROM journal_entries je LEFT JOIN bank_accounts ba ON je.bank_id = ba.id WHERE je.company_id = ? AND (je.account_id = 'a_cash' OR je.ledger_type = 'bank')`;
  const p = [req.params.companyId];
  if (dateFrom) { q += ' AND je.date >= ?'; p.push(dateFrom); }
  if (dateTo) { q += ' AND je.date <= ?'; p.push(dateTo); }
  q += ' ORDER BY je.date, je.timestamp';
  const rows = db.prepare(q).all(...p);

  const ob = db.prepare('SELECT * FROM opening_balances WHERE company_id = ?').all(req.params.companyId);
  const banks = db.prepare('SELECT * FROM bank_accounts WHERE company_id = ?').all(req.params.companyId);
  let openingTotal = 0;
  ob.forEach(o => { if (o.account_id === 'a_cash') openingTotal += o.balance; });
  banks.forEach(b => { openingTotal += b.opening_balance; });

  let runBal = openingTotal;
  const withBal = rows.map(e => { runBal += e.debit - e.credit; return { ...e, running_balance: runBal }; });
  const totIn = rows.reduce((s, e) => s + e.debit, 0);
  const totOut = rows.reduce((s, e) => s + e.credit, 0);
  res.json({ rows: withBal.reverse(), totIn, totOut, openingTotal, closingBal: runBal });
});

router.get('/party-balances', (req, res) => {
  const parties = db.prepare("SELECT * FROM parties WHERE company_id = ? AND status = 'active' ORDER BY name").all(req.params.companyId);
  const entries = db.prepare("SELECT * FROM journal_entries WHERE company_id = ? AND ledger_type = 'party'").all(req.params.companyId);
  const bals = {};
  entries.forEach(e => {
    if (!bals[e.account_id]) bals[e.account_id] = { total_dr: 0, total_cr: 0 };
    bals[e.account_id].total_dr += e.debit;
    bals[e.account_id].total_cr += e.credit;
  });
  const result = parties.map(p => ({
    ...p,
    total_dr: bals[p.id]?.total_dr || 0,
    total_cr: bals[p.id]?.total_cr || 0,
    net: (bals[p.id]?.total_dr || 0) - (bals[p.id]?.total_cr || 0),
  }));
  res.json(result);
});

router.get('/bank-balances', (req, res) => {
  const banks = db.prepare('SELECT * FROM bank_accounts WHERE company_id = ?').all(req.params.companyId);
  const result = banks.map(bk => {
    const be = db.prepare('SELECT * FROM journal_entries WHERE bank_id = ? AND company_id = ?').all(bk.id, req.params.companyId);
    const bal = bk.opening_balance + be.reduce((s, e) => s + e.debit - e.credit, 0);
    return { ...bk, balance: bal };
  });
  res.json(result);
});

module.exports = router;
