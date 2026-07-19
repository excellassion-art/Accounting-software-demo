/**
 * AI ACCOUNTING AUTOMATION SYSTEM
 * Main server — Node.js + Express + SQLite (zero-config database)
 * Run: npm start
 * Then open: http://localhost:4000 in ANY browser
 */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Initialize database (creates data.sqlite on first run)
require('./db/database');

// API routes
// NOTE: order matters. Express mounts are prefix-matched, and masters/whatsapp
// are mounted at the bare '/api/:companyId' prefix, so they act as a catch-all
// for anything under a company. The more specific routers (transactions,
// reports, ai/*) are registered first so they get matched directly instead of
// first falling through masters' and whatsapp's auth/access-check middleware.
app.use('/api/auth', require('./routes/auth'));
app.use('/api/companies', require('./routes/companies'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/:companyId/transactions', require('./routes/transactions'));
app.use('/api/:companyId/reports', require('./routes/reports'));

// ══════════════════════════════════════════════════════════════
// WHATSAPP WEBHOOK — public endpoint, no auth (Meta/Twilio call this directly)
// One URL handles every company; the correct company is found by matching
// the incoming group_id against the whatsapp_groups table.
//
// NOTE FOR WHEN YOU DEPLOY: Meta's official WhatsApp Business Cloud API does
// NOT expose group messages — it is built for 1:1 business conversations only.
// This endpoint is real and ready, but to actually receive WhatsApp Group
// messages you will need either:
//   (a) restructure input as 1:1 messages to your business number, or
//   (b) an unofficial library (e.g. Baileys) that reads groups directly,
//       which carries a risk of the number being banned by WhatsApp.
// The verification handshake below follows Meta's official spec exactly,
// so this endpoint is ready the moment you choose a path.
// ══════════════════════════════════════════════════════════════
const db = require('./db/database');

// Meta calls this with GET once, to verify you own the endpoint
app.get('/api/webhook/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expected = process.env.WHATSAPP_VERIFY_TOKEN || 'change_this_verify_token';
  if (mode === 'subscribe' && token === expected) {
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
});

// Meta/Twilio POST every incoming message here
app.post('/api/webhook/whatsapp', express.json(), (req, res) => {
  try {
    const payload = req.body;
    // Exact field extraction depends on which provider you choose (Meta Cloud API,
    // Twilio, or an unofficial library) — this looks for common shapes and falls
    // back to logging the raw payload so nothing is lost while you wire it up.
    const groupId = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.from
      || payload?.groupId || payload?.group_id || payload?.From || null;

    let matched = 0, companyId = null, groupType = null;
    if (groupId) {
      const mapping = db.prepare('SELECT * FROM whatsapp_groups WHERE group_id = ? AND status = ?').get(groupId, 'active');
      if (mapping) {
        matched = 1; companyId = mapping.company_id; groupType = mapping.group_type;
        db.prepare('UPDATE whatsapp_groups SET last_message_at = datetime(\'now\') WHERE id = ?').run(mapping.id);
        db.prepare('INSERT INTO notifications (id, company_id, type, title, message) VALUES (?,?,?,?,?)')
          .run('notif_' + Date.now(), companyId, 'info', 'Document received via WhatsApp',
            `New message on "${groupType}" group. Document AI processing is not yet wired to this webhook — open Document AI to upload it manually for now.`);
      }
    }
    const { v4: uuidv4 } = require('uuid');
    db.prepare('INSERT INTO whatsapp_messages_log (id, company_id, group_id, group_type, matched, raw_payload) VALUES (?,?,?,?,?,?)')
      .run(uuidv4(), companyId, groupId, groupType, matched, JSON.stringify(payload).slice(0, 5000));

    res.sendStatus(200); // Meta requires a fast 200 regardless of what you did with the message
  } catch (e) {
    console.error('Webhook error:', e);
    res.sendStatus(200); // still 200 — Meta disables webhooks that error too often
  }
});

// ══════════════════════════════════════════════════════════════
// GROQ API HELPER (console.groq.com)
// Both AI features (Document extraction + Explore Assistant chat) go through
// this one function. The key can come from the UI (Sidebar → AI Key, saved
// to the database) or from GROQ_API_KEY in backend/.env as a fallback.
// Get a free key at https://console.groq.com/keys
// ══════════════════════════════════════════════════════════════
function getGroqApiKey() {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'groq_api_key'").get();
  return (row && row.value) || process.env.GROQ_API_KEY || '';
}

async function callGroq(body) {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    const err = new Error('AI is not configured yet. Add your Groq API key from the sidebar (bottom-left → AI Key) or set GROQ_API_KEY in backend/.env.');
    err.code = 'NO_API_KEY';
    throw err;
  }
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (data.error) {
    const err = new Error(data.error.message || 'Groq API error');
    err.status = response.status;
    throw err;
  }
  return data;
}

// AI Document extraction — proxies to Groq's vision model
app.post('/api/:companyId/ai/extract', require('./middleware/auth'), async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body;
    if (!imageBase64) return res.status(400).json({ error: 'Image data required' });

    const data = await callGroq({
      model: 'qwen/qwen3.6-27b',
      response_format: { type: 'json_object' },
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'You are an accounting document OCR system. Extract fields and return ONLY a raw JSON object, no markdown, no backticks. Fields: {"documentType":"sales_invoice|purchase_invoice|receipt|payment|expense|sales_return|purchase_return|unknown","confidence":0-100,"partyName":null,"invoiceNo":null,"date":"YYYY-MM-DD or null","amount":null,"metres":null,"narration":"brief description","paymentMedium":"cash|bank|null","missingFields":[],"notes":""}' },
          { type: 'image_url', image_url: { url: `data:${mimeType || 'image/jpeg'};base64,${imageBase64}` } }
        ]
      }]
    });
    const txt = data.choices?.[0]?.message?.content || '';
    let parsed;
    try { parsed = JSON.parse(txt.replace(/```json|```/g, '').trim()); }
    catch { parsed = { documentType: 'unknown', confidence: 0, notes: txt.substr(0, 200) }; }
    res.json(parsed);
  } catch (e) {
    res.status(e.code === 'NO_API_KEY' ? 503 : (e.status || 500)).json({ error: e.message });
  }
});

// AI Explore Assistant — proxies to Groq's chat model (was previously called
// directly from the browser, which had no API key and would also be blocked by CORS)
app.post('/api/:companyId/ai/chat', require('./middleware/auth'), async (req, res) => {
  try {
    const { system, messages } = req.body;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages array is required' });
    }
    const data = await callGroq({
      model: 'openai/gpt-oss-120b',
      max_tokens: 500,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        ...messages,
      ],
    });
    res.json({ text: data.choices?.[0]?.message?.content || 'No response.' });
  } catch (e) {
    res.status(e.code === 'NO_API_KEY' ? 503 : (e.status || 500)).json({ error: e.message });
  }
});

// Generic per-company routers — mounted last since they act as a catch-all
// for '/api/:companyId/*' and would otherwise intercept every request above.
app.use('/api/:companyId', require('./routes/masters'));
app.use('/api/:companyId', require('./routes/whatsapp'));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '1.0.0', database: 'sqlite', timestamp: new Date().toISOString() });
});

// Serve frontend (same-origin — no content:// or CORS issues)
app.use(express.static(path.join(__dirname, '../../frontend')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../../frontend/index.html'));
});

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║   AI ACCOUNTING AUTOMATION SYSTEM             ║');
  console.log('  ║   Server running on port ' + PORT + '                  ║');
  console.log('  ║                                                ║');
  console.log('  ║   Open in browser:                            ║');
  console.log('  ║   http://localhost:' + PORT + '                       ║');
  console.log('  ║                                                ║');
  console.log('  ║   Login: admin@system.com / admin123          ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
});
