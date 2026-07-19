/**
 * ══════════════════════════════════════════════════════════════
 * UNIVERSAL RULE ENGINE
 * ══════════════════════════════════════════════════════════════
 * THE ONLY MODULE THAT CREATES ACCOUNTING ENTRIES.
 * AI Engine NEVER posts. It only reads and suggests.
 *
 * Transaction types (16 total):
 *   Sales:    sales_invoice, sales_return, sales_discount, sales_claim
 *   Purchase: purchase_invoice, purchase_return, purchase_discount, purchase_claims
 *   Cash/Bank: receipt, payment, bank_transfer
 *   Other:     expense, drawings, capital, journal
 *
 * IMPORTANT ACCOUNTING RULE (per specification):
 *   Sales Discount & Sales Claim → SAME NATURE as Sales Return
 *     (DR the Sales Discount/Claim account, CR the Party)
 *   Purchase Discount & Purchase Claims → SAME NATURE as Purchase Return
 *     (DR the Party, CR the Purchase Discount/Claims account)
 * ══════════════════════════════════════════════════════════════
 */
const { v4: uuidv4 } = require('uuid');

const PREFIX = {
  sales_invoice: 'SAL', sales_return: 'SRT', sales_discount: 'SDS', sales_claim: 'SCL',
  purchase_invoice: 'PUR', purchase_return: 'PRT', purchase_discount: 'PDS', purchase_claims: 'PCL',
  receipt: 'RCP', payment: 'PMT', bank_transfer: 'BNK',
  expense: 'EXP', drawings: 'DRW', capital: 'CAP', journal: 'JNL',
};

const NEEDS_PARTY = [
  'sales_invoice','sales_return','sales_discount','sales_claim',
  'purchase_invoice','purchase_return','purchase_discount','purchase_claims',
  'receipt','payment',
];
const NEEDS_INVOICE = ['sales_invoice','purchase_invoice'];

function makeRef(type, count) {
  return `${PREFIX[type] || 'TXN'}-${String(count + 1).padStart(5, '0')}`;
}

function validate(txn, m) {
  const errors = [];
  if (!txn.date) errors.push('Date is required');
  if (txn.txn_type !== 'journal' && (!txn.amount || +txn.amount <= 0))
    errors.push('Amount must be greater than zero');
  if (NEEDS_PARTY.includes(txn.txn_type) && !txn.party_id)
    errors.push('Party is required for this transaction type');
  if (NEEDS_INVOICE.includes(txn.txn_type) && !txn.invoice_no)
    errors.push('Invoice number is required');
  if (txn.txn_type === 'expense' && !txn.expense_account_id)
    errors.push('Expense account is required');
  if (txn.txn_type === 'bank_transfer') {
    if (!txn.bank_id || !txn.to_bank_id) errors.push('Both From and To bank accounts are required');
    if (txn.bank_id === txn.to_bank_id) errors.push('From and To bank cannot be the same');
  }
  if (['receipt','payment','expense','drawings','capital'].includes(txn.txn_type) &&
      txn.payment_medium === 'bank' && !txn.bank_id) {
    errors.push('Bank account is required when payment medium is Bank');
  }
  if (txn.txn_type === 'journal') {
    const lines = txn.journal_lines || [];
    if (lines.length < 2) errors.push('Journal needs at least 2 lines');
    const totDr = lines.reduce((s, l) => s + (+l.debit || 0), 0);
    const totCr = lines.reduce((s, l) => s + (+l.credit || 0), 0);
    if (Math.abs(totDr - totCr) > 0.01)
      errors.push(`Journal not balanced — Debit ${totDr.toFixed(2)} vs Credit ${totCr.toFixed(2)}`);
    if (totDr === 0) errors.push('Journal has no amounts entered');
  }
  return errors;
}

function post(txn, m, txnCount) {
  const ref = makeRef(txn.txn_type, txnCount);
  const entries = [];
  const ts = new Date().toISOString();
  const base = { date: txn.date, ref, invoice_no: txn.invoice_no || '', narration: txn.narration || '', timestamp: ts };

  const party = (m.parties || []).find(p => p.id === txn.party_id);
  const bank = (m.banks || []).find(b => b.id === txn.bank_id);
  const toBank = (m.banks || []).find(b => b.id === txn.to_bank_id);
  const isBank = txn.payment_medium === 'bank';
  const cbId = isBank ? (txn.bank_id || 'a_cash') : 'a_cash';
  const cbName = isBank ? (bank?.bank_name || 'Bank') : 'Cash in Hand';
  const lt = isBank ? 'bank' : 'account';
  const bkId = isBank ? txn.bank_id : null;
  const amt = +txn.amount || 0;

  const E = (accountId, accountName, debit, credit, ledgerType, bankId, brokerId, partyId) => ({
    id: uuidv4(), ...base,
    account_id: accountId, account_name: accountName,
    debit: +debit || 0, credit: +credit || 0,
    ledger_type: ledgerType || 'account',
    bank_id: bankId || null, broker_id: brokerId || null, party_id: partyId || null,
  });

  switch (txn.txn_type) {
    case 'sales_invoice':
      entries.push(E(txn.party_id, party?.name || '', amt, 0, 'party', null, null, txn.party_id));
      entries.push(E('i_sales', 'Sales', 0, amt));
      if (party?.broker_id && party?.brokerage_type) {
        const bAmt = party.brokerage_type === 'percentage'
          ? amt * ((+party.brokerage_rate || 0) / 100)
          : (+txn.metres || 0) * (+party.brokerage_rate || 0);
        if (bAmt > 0.001) {
          const broker = (m.brokers || []).find(b => b.id === party.broker_id);
          entries.push(E('e_brokerage', 'Brokerage Expense', bAmt, 0));
          entries.push(E('brok_' + party.broker_id, (broker?.name || 'Broker') + ' Payable', 0, bAmt, 'broker', null, party.broker_id));
        }
      }
      break;
    // Sales side — Return, Discount, Claim all reduce customer balance the SAME way
    case 'sales_return':
      entries.push(E('i_sales_ret', 'Sales Return', amt, 0));
      entries.push(E(txn.party_id, party?.name || '', 0, amt, 'party', null, null, txn.party_id));
      break;
    case 'sales_discount':
      entries.push(E('i_sales_discount', 'Sales Discount', amt, 0));
      entries.push(E(txn.party_id, party?.name || '', 0, amt, 'party', null, null, txn.party_id));
      break;
    case 'sales_claim':
      entries.push(E('i_sales_claim', 'Sales Claim', amt, 0));
      entries.push(E(txn.party_id, party?.name || '', 0, amt, 'party', null, null, txn.party_id));
      break;
    // Purchase side
    case 'purchase_invoice':
      entries.push(E('e_purchases', 'Purchases', amt, 0));
      entries.push(E(txn.party_id, party?.name || '', 0, amt, 'party', null, null, txn.party_id));
      break;
    case 'purchase_return':
      entries.push(E(txn.party_id, party?.name || '', amt, 0, 'party', null, null, txn.party_id));
      entries.push(E('e_purch_ret', 'Purchase Return', 0, amt));
      break;
    case 'purchase_discount':
      entries.push(E(txn.party_id, party?.name || '', amt, 0, 'party', null, null, txn.party_id));
      entries.push(E('e_purch_discount', 'Purchase Discount', 0, amt));
      break;
    case 'purchase_claims':
      entries.push(E(txn.party_id, party?.name || '', amt, 0, 'party', null, null, txn.party_id));
      entries.push(E('e_purch_claims', 'Purchase Claims', 0, amt));
      break;
    case 'receipt':
      entries.push(E(cbId, cbName, amt, 0, lt, bkId));
      entries.push(E(txn.party_id, party?.name || '', 0, amt, 'party', null, null, txn.party_id));
      break;
    case 'payment':
      entries.push(E(txn.party_id, party?.name || '', amt, 0, 'party', null, null, txn.party_id));
      entries.push(E(cbId, cbName, 0, amt, lt, bkId));
      break;
    case 'expense': {
      const ea = (m.accounts || []).find(a => a.id === txn.expense_account_id);
      entries.push(E(txn.expense_account_id, ea?.name || 'Expense', amt, 0));
      entries.push(E(cbId, cbName, 0, amt, lt, bkId));
      break;
    }
    case 'drawings':
      entries.push(E('eq_drawings', 'Drawings', amt, 0));
      entries.push(E(cbId, cbName, 0, amt, lt, bkId));
      break;
    case 'capital':
      entries.push(E(cbId, cbName, amt, 0, lt, bkId));
      entries.push(E('eq_capital', 'Capital Account', 0, amt));
      break;
    case 'bank_transfer':
      entries.push(E(txn.to_bank_id, toBank?.bank_name || 'To Bank', amt, 0, 'bank', txn.to_bank_id));
      entries.push(E(txn.bank_id, bank?.bank_name || 'From Bank', 0, amt, 'bank', txn.bank_id));
      break;
    case 'journal':
      (txn.journal_lines || []).forEach(line => {
        const acct = (m.accounts || []).find(a => a.id === line.account_id);
        entries.push(E(line.account_id, acct?.name || '', +line.debit || 0, +line.credit || 0));
      });
      break;
  }
  return { entries, ref };
}

module.exports = { validate, post, makeRef };
