const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const auth = require('../middleware/auth');
const router = express.Router();

router.post('/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase().trim());
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  if (!bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ error: 'Invalid credentials' });
  if (user.status !== 'active') return res.status(403).json({ error: 'Account suspended' });

  const token = jwt.sign({ userId: user.id, role: user.role }, process.env.JWT_SECRET || 'dev_secret_change_me', { expiresIn: '30d' });

  let companies;
  if (user.role === 'super_admin') {
    companies = db.prepare('SELECT * FROM companies ORDER BY created_at DESC').all();
  } else {
    companies = db.prepare(`SELECT c.* FROM companies c JOIN user_companies uc ON c.id = uc.company_id WHERE uc.user_id = ?`).all(user.id);
  }
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role }, companies });
});

router.post('/register', auth, (req, res) => {
  if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Super admin only' });
  const { name, email, password, role = 'company_admin' } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email, password required' });
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (existing) return res.status(409).json({ error: 'Email already exists' });
  const id = 'u_' + uuidv4().split('-')[0];
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users (id, name, email, password_hash, role) VALUES (?,?,?,?,?)').run(id, name, email.toLowerCase(), hash, role);
  res.status(201).json({ id, name, email, role });
});

router.get('/me', auth, (req, res) => {
  let companies;
  if (req.user.role === 'super_admin') {
    companies = db.prepare('SELECT * FROM companies ORDER BY created_at DESC').all();
  } else {
    companies = db.prepare(`SELECT c.* FROM companies c JOIN user_companies uc ON c.id = uc.company_id WHERE uc.user_id = ?`).all(req.user.id);
  }
  res.json({ user: req.user, companies });
});

module.exports = router;
