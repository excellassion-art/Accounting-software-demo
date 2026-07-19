# AI Accounting Automation System
### Complete Full-Stack Application — Backend + Frontend + Database, all included

---

## ⚡ WHY YOUR PREVIOUS FILE SHOWED A BLANK SCREEN

Opening an HTML file directly from your phone's Downloads app uses the `content://` link
type. Android blocks that link type from loading outside code (like the design library),
so the page never finished loading.

**The fix:** this version is a real backend + frontend. You run one command, it starts a
real web address (`http://...`), and you open that address in your browser — exactly like
opening any real website. This works on your computer, and — once deployed — from your phone
too.

---

## 📦 WHAT'S IN THIS FOLDER

```
├── START.sh                  ← Double-click on Mac/Linux to run everything
├── START.bat                 ← Double-click on Windows to run everything
├── backend/
│   ├── src/
│   │   ├── server.js         ← Main server (Express)
│   │   ├── db/database.js    ← Database — creates itself automatically, zero setup
│   │   ├── services/ruleEngine.js  ← THE BRAIN — all accounting logic
│   │   ├── routes/           ← All API endpoints
│   │   └── middleware/auth.js
│   ├── package.json
│   └── .env                  ← Settings (already filled in with safe defaults)
└── frontend/
    └── index.html            ← The entire user interface
```

**Database:** Uses SQLite — a zero-configuration database that's just a single file
(`data.sqlite`). No installation, no separate server, no passwords to configure. It creates
itself automatically the first time you start the app.

---

## 🤖 SETTING UP THE AI FEATURES (Document AI + Explore Assistant)

Both AI features run on **Groq** (fast, has a free tier). You need one API key:

1. Get a free key at **https://console.groq.com/keys**
2. Log into the app, then in the **sidebar, bottom-left, click "AI Key"**, paste it in, and click Save.
   (Only a Super Admin can set this. No restart needed — it takes effect immediately.)

Alternatively, you can set `GROQ_API_KEY` in `backend/.env` instead — the in-app key takes
priority if both are set.

Until a key is configured, Document AI and the Explore Assistant will show a clear
"AI is not configured yet" message instead of failing silently.

---

## 🚀 HOW TO RUN IT (3 steps, ~2 minutes)

### Step 1 — Install Node.js (one-time only, skip if already installed)
Download from **https://nodejs.org** → install the LTS version → restart your computer.

### Step 2 — Start the app
- **Windows:** double-click `START.bat`
- **Mac/Linux:** open Terminal in this folder and run `./START.sh`

The first run installs everything automatically (takes ~1 minute, needs internet once).
Every run after that starts instantly.

### Step 3 — Open it
You'll see this in the terminal:
```
Open in browser:
http://localhost:4000
```
Open that address in **Chrome, Edge, or any browser** on your computer.

**Login:**
```
Email:    admin@system.com
Password: admin123
```

---

## 📱 HOW TO TEST FROM YOUR PHONE (same WiFi)

1. Start the app on your computer (Step 2 above) and leave it running.
2. On the same computer, find its local IP address:
   - **Windows:** open Command Prompt → type `ipconfig` → look for "IPv4 Address" (e.g. `192.168.1.5`)
   - **Mac:** System Settings → Wi-Fi → Details → IP Address
3. On your phone (connected to the **same WiFi**), open Chrome and go to:
   `http://192.168.1.5:4000` (use your own IP number)

This works because it's now a real network address, not a `content://` file.

---

## 🌐 HOW TO PUT IT ONLINE (so you can test from anywhere, and later show clients)

**Railway.app** (free to start, easiest option):

1. Create a free account at **https://railway.app**
2. Create a new GitHub repository and upload this entire folder to it
   (or ask me and I'll walk you through GitHub upload step by step)
3. In Railway: **New Project → Deploy from GitHub repo** → select your repo
4. Railway auto-detects Node.js and deploys it automatically
5. Railway gives you a real address like `https://yourapp.up.railway.app`
6. Open that address from **any phone or computer, anywhere in the world**

**Important for going live with real clients:** SQLite (the default here) is perfect for
testing, but for production with paying clients, you should upgrade to a proper hosted
database (like Railway's own PostgreSQL add-on) so your data is safely backed up on
professional infrastructure. Tell me when you're ready for that step and I'll help you
migrate — it's a small change since the Rule Engine logic itself never changes.

---

## ✅ WHAT'S FULLY WORKING RIGHT NOW

### Accounting Engine (Rule Engine) — 16 transaction types
- Sales Invoice, Sales Return, **Sales Discount**, **Sales Claim**
- Purchase Invoice, Purchase Return, **Purchase Discount**, **Purchase Claims**
- Receipt, Payment, Bank Transfer
- Expense, Drawings, Capital Introduced, Manual Journal Entry

**Your correction is implemented exactly as specified:**
- Sales Discount & Sales Claim → same nature as Sales Return (reduces customer balance)
- Purchase Discount & Purchase Claims → same nature as Purchase Return (reduces supplier balance)

This was verified with real executed test cases (not just code review) — including a
sales invoice with automatic brokerage calculation, discount/claim postings, an
intentionally unbalanced journal (correctly rejected), and a bank transfer. All passed.

### Every Module From Your 11 Volumes
- **Multi-company** — unlimited companies, completely separate data
- **Master Data** — Parties (with brokerage settings), Items, Brokers, Banks, Chart of Accounts (29 accounts, auto-created per company)
- **Smart Setup Wizard** — 7-step guided company onboarding
- **Document AI** — upload an invoice/receipt photo, AI reads it, you confirm, Rule Engine posts it
- **Ledgers** — Party ledger, Account ledger, Bank ledger, all with running balance
- **Money Flow Register** — every rupee in and out, cash + bank combined
- **Financial Reports** — Trial Balance, Income Statement, Balance Sheet — all real-time
- **Analytics** — KPIs, top customers/suppliers, expense breakdown
- **Notifications** — pending alerts system
- **AI Explore Assistant** — floating chat that answers questions about how the software works
- **Learning Mode** — toggle in the sidebar, explains each screen as you use it
- **Dark green/black/cyan gaming theme** — as requested

### Real Backend (not a simulation)
- Real user accounts with encrypted passwords
- Real permanent database — close the app, reopen it, your data is still there
- Multiple people can use it at the same time from different devices
- Ready to deploy online today

---

## 🔑 DEFAULT LOGIN

```
Email:    admin@system.com
Password: admin123
```
This account is Super Admin — it can create unlimited companies.

**Important:** Change this password before giving access to any real client. You can add
more user accounts through the API once you're ready (ask me and I'll add a UI for this
next).

---

## 🧠 HOW THE RULE ENGINE WORKS (per your specification)

```
AI reads documents  →  AI extracts data  →  AI suggests
                                                  ↓
                                         Rule Engine validates
                                                  ↓
                                         Rule Engine posts
                                                  ↓
                              Ledgers + Reports update instantly
```

**AI never posts an accounting entry. Only the Rule Engine does.** This is enforced in the
code itself — the AI endpoint (`/ai/extract`) only returns suggested field values; posting
always goes through the separate `/transactions` endpoint, which runs full validation before
anything touches the database.

---

## 🛠️ IF SOMETHING GOES WRONG

**"npm install" fails** → You need internet access on your computer for this one-time step
(it downloads the required packages). After that, no internet is needed to run locally.

**Port 4000 already in use** → Open `backend/.env` and change `PORT=4000` to `PORT=5000`,
then restart.

**Forgot the login** → It's always `admin@system.com` / `admin123` on a fresh install. If
you've changed it and forgotten, delete `backend/data.sqlite` and restart — this resets
everything (⚠️ also deletes all companies/data, so only do this during testing).

**Want to start completely fresh** → Stop the server, delete `backend/data.sqlite`
(and the `-wal`/`-shm` files next to it if present), restart.

---

## 📲 WHATSAPP GROUP SETUP (new)

Go to **WhatsApp Setup** in the sidebar. You can now:
- Enter a **Group ID** for each of the 10 document types (Sales, Purchases, Receipts,
  Payments, Sales Returns, Purchase Returns, Brokerage, Expenses, Manual Entries,
  Adjustment Entries)
- Set your WhatsApp Business number and choose a provider
- See the exact webhook URL to give Meta/Twilio once deployed

**Read this before connecting a real WhatsApp number:** Meta's official WhatsApp Business
API does not expose messages from WhatsApp **Groups** — only direct 1:1 conversations with
your business number are supported officially. This is a limitation of Meta's platform, not
of this software. Your real options once you're ready:

1. **Restructure as 1:1 chat** — staff message your business number directly instead of a
   group (fully supported by the official API, no ban risk). The "Group ID" field simply
   becomes a way to route by which staff member or line is messaging.
2. **Unofficial library** (e.g. Baileys, whatsapp-web.js) — automates a real WhatsApp
   session and *can* read groups exactly as your spec describes, but runs outside Meta's
   terms of service and carries a real risk of the number getting banned.
3. **Business solution provider** (Twilio, 360dialog, etc.) — still built on Meta's official
   API underneath, so the same group limitation applies regardless of provider.

The webhook endpoint (`/api/webhook/whatsapp`) is fully built, including Meta's real
verification handshake — it's ready the moment you pick a path and only needs a deployed
`https://` domain to go live.

---

## 📞 WHAT'S NEXT

This is a genuinely complete, working, testable system today. When you're ready for the
next stage — real WhatsApp document upload integration, more user roles, PDF/Excel export,
or moving to PostgreSQL for production clients — tell me and we'll build it module by
module, the same way we've built everything so far.
