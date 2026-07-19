const express = require('express');
const db = require('../db/database');
const auth = require('../middleware/auth');
const router = express.Router();

// The Groq API key can live in two places: the app_settings table (set from
// the UI, takes priority) or backend/.env as a fallback for people who prefer
// to configure it that way. getGroqApiKey() in server.js checks both.

function superAdminOnly(req, res, next) {
  if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Super admin only' });
  next();
}

router.get('/ai-key', auth, (req, res) => {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'groq_api_key'").get();
  const dbKey = row?.value || '';
  const envKey = process.env.GROQ_API_KEY || '';
  const active = dbKey || envKey;
  res.json({
    configured: !!active,
    last4: active ? active.slice(-4) : null,
    source: dbKey ? 'app' : (envKey ? 'env' : 'none'),
  });
});

router.post('/ai-key', auth, superAdminOnly, (req, res) => {
  const { api_key } = req.body;
  if (!api_key || !api_key.trim()) return res.status(400).json({ error: 'API key is required' });
  const key = api_key.trim();
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES ('groq_api_key', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`).run(key);
  res.json({ configured: true, last4: key.slice(-4), source: 'app' });
});

router.delete('/ai-key', auth, superAdminOnly, (req, res) => {
  db.prepare("DELETE FROM app_settings WHERE key = 'groq_api_key'").run();
  const envKey = process.env.GROQ_API_KEY || '';
  res.json({ configured: !!envKey, last4: envKey ? envKey.slice(-4) : null, source: envKey ? 'env' : 'none' });
});

module.exports = router;
