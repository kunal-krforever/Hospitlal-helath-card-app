/**
 * HealthCard Pro — Backend API Server
 * Node.js + Express + SQLite (better-sqlite3)
 * Run: node server.js
 */

const express    = require('express');
const cors       = require('cors');
const Database   = require('better-sqlite3');
const multer     = require('multer');
const path       = require('path');
const fs         = require('fs');
const crypto     = require('crypto');

// ─── Config ────────────────────────────────────────────────────────────────
const PORT       = process.env.PORT || 4000;
const DB_FILE    = path.join(__dirname, 'healthcard.db');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const TERMS_URL  = process.env.TERMS_URL || 'https://example.com/terms.pdf';

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ─── DB Init ────────────────────────────────────────────────────────────────
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS cards (
    id          TEXT PRIMARY KEY,
    ayushman    TEXT,
    type        TEXT NOT NULL DEFAULT 'gold',
    expiry_date TEXT NOT NULL,
    created_date TEXT NOT NULL,
    max_opd     INTEGER NOT NULL DEFAULT 10,
    max_usg     INTEGER NOT NULL DEFAULT 4,
    opd_used    INTEGER NOT NULL DEFAULT 0,
    usg_used    INTEGER NOT NULL DEFAULT 0,
    terms_url   TEXT,
    is_bulk     INTEGER NOT NULL DEFAULT 0,
    bulk_activated INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS patients (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id     TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    seq         INTEGER NOT NULL,
    name        TEXT NOT NULL,
    age         TEXT,
    gender      TEXT DEFAULT 'Male',
    address     TEXT,
    phone       TEXT,
    uhid        TEXT,
    photo_path  TEXT
  );

  CREATE TABLE IF NOT EXISTS usage_logs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id      TEXT NOT NULL REFERENCES cards(id),
    service_type TEXT NOT NULL,
    count        INTEGER NOT NULL DEFAULT 1,
    patient_name TEXT,
    done_by      TEXT,
    log_date     TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bulk_batches (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_name  TEXT,
    card_type   TEXT NOT NULL DEFAULT 'gold',
    start_num   INTEGER NOT NULL,
    end_num     INTEGER NOT NULL,
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS counter (
    id  INTEGER PRIMARY KEY CHECK (id = 1),
    val INTEGER NOT NULL DEFAULT 1000
  );

  INSERT OR IGNORE INTO counter VALUES (1, 1000);
`);

// ─── Helpers ────────────────────────────────────────────────────────────────
function getCounter() {
  return db.prepare('SELECT val FROM counter WHERE id=1').get().val;
}
function bumpCounter() {
  db.prepare('UPDATE counter SET val=val+1 WHERE id=1').run();
  return getCounter();
}
function nextYear() {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().split('T')[0];
}
function isValidCard(expiryDate) {
  return new Date(expiryDate) > new Date();
}
function buildCardObject(row) {
  const patients = db.prepare(
    'SELECT * FROM patients WHERE card_id=? ORDER BY seq'
  ).all(row.id);
  return {
    id:          row.id,
    ayushman:    row.ayushman,
    type:        row.type,
    expiryDate:  row.expiry_date,
    createdDate: row.created_date,
    maxOPD:      row.max_opd,
    maxUSG:      row.max_usg,
    opdUsed:     row.opd_used,
    usgUsed:     row.usg_used,
    termsUrl:    row.terms_url || TERMS_URL,
    isBulk:      !!row.is_bulk,
    bulkActivated: !!row.bulk_activated,
    isValid:     isValidCard(row.expiry_date),
    patients:    patients.map(p => ({
      id:       p.id,
      seq:      p.seq,
      name:     p.name,
      age:      p.age,
      gender:   p.gender,
      address:  p.address,
      phone:    p.phone,
      uhid:     p.uhid,
      photoUrl: p.photo_path ? `/uploads/${path.basename(p.photo_path)}` : null
    }))
  };
}

// ─── Express Setup ───────────────────────────────────────────────────────────
const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, '../frontend')));

// ─── Multer (photo uploads) ───────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename:    (_, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ═══════════════════════════════════════════════════════════════════════════════
//  CARD ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// GET /api/cards  — list all cards (summary)
app.get('/api/cards', (req, res) => {
  const rows = db.prepare('SELECT * FROM cards ORDER BY rowid DESC').all();
  res.json(rows.map(buildCardObject));
});

// GET /api/cards/:id  — single card full detail
app.get('/api/cards/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM cards WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Card not found' });
  res.json(buildCardObject(row));
});

// POST /api/cards  — create new card
app.post('/api/cards', (req, res) => {
  const {
    ayushman, type = 'gold',
    patients = [], expiryDate,
    maxOPD, maxUSG, termsUrl
  } = req.body;

  if (!patients.length) return res.status(400).json({ error: 'At least one patient required' });

  const cardType  = type === 'silver' ? 'silver' : 'gold';
  const maxP      = cardType === 'gold' ? 4 : 2;
  const oMaxOPD   = maxOPD  !== undefined ? maxOPD  : (cardType === 'gold' ? 10 : 4);
  const oMaxUSG   = maxUSG  !== undefined ? maxUSG  : 4;
  const expiry    = expiryDate || nextYear();
  const now       = new Date().toISOString();
  const num       = bumpCounter();
  const cardId    = 'HC' + num;

  db.prepare(`
    INSERT INTO cards (id,ayushman,type,expiry_date,created_date,max_opd,max_usg,terms_url,is_bulk)
    VALUES (?,?,?,?,?,?,?,?,0)
  `).run(cardId, ayushman || null, cardType, expiry, now,
         oMaxOPD, oMaxUSG, termsUrl || TERMS_URL);

  const insertPatient = db.prepare(`
    INSERT INTO patients (card_id,seq,name,age,gender,address,phone,uhid)
    VALUES (?,?,?,?,?,?,?,?)
  `);

  patients.slice(0, maxP).forEach((p, i) => {
    insertPatient.run(cardId, i, p.name, p.age || null, p.gender || 'Male',
                      p.address || null, p.phone || null, p.uhid || null);
  });

  const card = buildCardObject(db.prepare('SELECT * FROM cards WHERE id=?').get(cardId));
  res.status(201).json(card);
});

// PATCH /api/cards/:id  — update top-level fields (opdUsed, usgUsed)
app.patch('/api/cards/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM cards WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Card not found' });

  const allowed = ['opd_used','usg_used','ayushman','expiry_date','terms_url','bulk_activated'];
  const sets = []; const vals = [];
  for (const [k, v] of Object.entries(req.body)) {
    if (allowed.includes(k)) { sets.push(`${k}=?`); vals.push(v); }
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  vals.push(req.params.id);
  db.prepare(`UPDATE cards SET ${sets.join(',')} WHERE id=?`).run(...vals);
  res.json(buildCardObject(db.prepare('SELECT * FROM cards WHERE id=?').get(req.params.id)));
});

// DELETE /api/cards/:id
app.delete('/api/cards/:id', (req, res) => {
  const info = db.prepare('DELETE FROM cards WHERE id=?').run(req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ deleted: req.params.id });
});

// PATCH /api/cards/:id/patients/:seq/uhid  — update UHID only
app.patch('/api/cards/:id/patients/:seq/uhid', (req, res) => {
  const { uhid } = req.body;
  const info = db.prepare(
    'UPDATE patients SET uhid=? WHERE card_id=? AND seq=?'
  ).run(uhid, req.params.id, parseInt(req.params.seq));
  if (!info.changes) return res.status(404).json({ error: 'Patient not found' });
  res.json({ ok: true, uhid });
});

// POST /api/cards/:id/patients/:seq/photo — upload patient photo
app.post('/api/cards/:id/patients/:seq/photo', upload.single('photo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  db.prepare(
    'UPDATE patients SET photo_path=? WHERE card_id=? AND seq=?'
  ).run(req.file.path, req.params.id, parseInt(req.params.seq));
  res.json({ photoUrl: `/uploads/${req.file.filename}` });
});

// ═══════════════════════════════════════════════════════════════════════════════
//  QR VERIFY ROUTE
// ═══════════════════════════════════════════════════════════════════════════════

// POST /api/verify  — called when counter scans a QR code
app.post('/api/verify', (req, res) => {
  const { qrData } = req.body;
  let parsed;
  try { parsed = typeof qrData === 'string' ? JSON.parse(qrData) : qrData; }
  catch { return res.status(400).json({ error: 'Invalid QR data' }); }

  const cardId = parsed.id;
  const row = db.prepare('SELECT * FROM cards WHERE id=?').get(cardId);

  if (!row) {
    // Bulk card not yet activated
    if (parsed.bulk) {
      return res.json({
        valid: false,
        reason: 'Bulk card not yet activated',
        cardId,
        isBulk: true
      });
    }
    return res.json({ valid: false, reason: 'Card not found', cardId });
  }

  const card   = buildCardObject(row);
  const valid  = isValidCard(row.expiry_date);

  res.json({
    valid,
    reason: valid ? 'Card is valid' : 'Card expired',
    card,
    scanTimestamp: new Date().toISOString()
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
//  USAGE LOG ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// GET /api/cards/:id/logs
app.get('/api/cards/:id/logs', (req, res) => {
  const logs = db.prepare(
    'SELECT * FROM usage_logs WHERE card_id=? ORDER BY id DESC'
  ).all(req.params.id);
  res.json(logs);
});

// POST /api/cards/:id/use  — record OPD or USG usage
app.post('/api/cards/:id/use', (req, res) => {
  const { serviceType, count = 1, patientName, doneBy } = req.body;
  if (!['opd','usg'].includes(serviceType))
    return res.status(400).json({ error: 'serviceType must be opd or usg' });

  const row = db.prepare('SELECT * FROM cards WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Card not found' });
  if (!isValidCard(row.expiry_date))
    return res.status(400).json({ error: 'Card expired' });

  const n = parseInt(count);
  if (serviceType === 'opd') {
    if (row.opd_used + n > row.max_opd)
      return res.status(400).json({ error: `OPD limit exceeded. Remaining: ${row.max_opd - row.opd_used}` });
    db.prepare('UPDATE cards SET opd_used=opd_used+? WHERE id=?').run(n, row.id);
  } else {
    if (row.usg_used + n > row.max_usg)
      return res.status(400).json({ error: `USG limit exceeded. Remaining: ${row.max_usg - row.usg_used}` });
    db.prepare('UPDATE cards SET usg_used=usg_used+? WHERE id=?').run(n, row.id);
  }

  const logId = db.prepare(`
    INSERT INTO usage_logs (card_id,service_type,count,patient_name,done_by,log_date)
    VALUES (?,?,?,?,?,?)
  `).run(req.params.id, serviceType, n, patientName || null, doneBy || null,
         new Date().toISOString()).lastInsertRowid;

  const updated = buildCardObject(db.prepare('SELECT * FROM cards WHERE id=?').get(req.params.id));
  res.json({ ok: true, logId, card: updated });
});

// ═══════════════════════════════════════════════════════════════════════════════
//  BULK QR ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

// POST /api/bulk/generate  — reserve a batch of card IDs (no patients yet)
app.post('/api/bulk/generate', (req, res) => {
  const { count = 10, cardType = 'gold', batchName } = req.body;
  const n = Math.min(parseInt(count) || 10, 500);

  const insertCard = db.prepare(`
    INSERT INTO cards (id,type,expiry_date,created_date,max_opd,max_usg,terms_url,is_bulk,bulk_activated)
    VALUES (?,?,?,?,?,?,?,1,0)
  `);

  const insertBatch = db.prepare(`
    INSERT INTO bulk_batches (batch_name,card_type,start_num,end_num,created_at)
    VALUES (?,?,?,?,?)
  `);

  const now     = new Date().toISOString();
  const expiry  = nextYear();
  const maxOPD  = cardType === 'gold' ? 10 : 4;
  const maxUSG  = 4;

  let startNum = getCounter() + 1;
  const cards = [];

  const insertMany = db.transaction(() => {
    for (let i = 0; i < n; i++) {
      const num    = bumpCounter();
      const cardId = 'HC' + num;
      insertCard.run(cardId, cardType, expiry, now, maxOPD, maxUSG, TERMS_URL);
      cards.push({ id: cardId, type: cardType, expiry });
    }
    const endNum = getCounter();
    insertBatch.run(batchName || `Batch-${Date.now()}`, cardType, startNum, endNum, now);
  });

  insertMany();
  res.status(201).json({ generated: n, cards, batchName: batchName || 'Auto' });
});

// POST /api/bulk/activate/:id  — activate a bulk card (add patients)
app.post('/api/bulk/activate/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM cards WHERE id=? AND is_bulk=1').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Bulk card not found' });

  const { ayushman, patients = [] } = req.body;
  if (!patients.length) return res.status(400).json({ error: 'At least one patient required' });

  const maxP = row.type === 'gold' ? 4 : 2;
  db.prepare('UPDATE cards SET ayushman=?,bulk_activated=1 WHERE id=?').run(ayushman || null, row.id);
  db.prepare('DELETE FROM patients WHERE card_id=?').run(row.id);

  const insertPt = db.prepare(`
    INSERT INTO patients (card_id,seq,name,age,gender,address,phone,uhid)
    VALUES (?,?,?,?,?,?,?,?)
  `);
  patients.slice(0, maxP).forEach((p, i) => {
    insertPt.run(row.id, i, p.name, p.age || null, p.gender || 'Male',
                 p.address || null, p.phone || null, p.uhid || null);
  });

  res.json(buildCardObject(db.prepare('SELECT * FROM cards WHERE id=?').get(row.id)));
});

// GET /api/bulk/batches  — list all bulk batches
app.get('/api/bulk/batches', (_, res) => {
  res.json(db.prepare('SELECT * FROM bulk_batches ORDER BY id DESC').all());
});

// ═══════════════════════════════════════════════════════════════════════════════
//  STATS / REPORTS
// ═══════════════════════════════════════════════════════════════════════════════

app.get('/api/stats', (_, res) => {
  const total   = db.prepare('SELECT COUNT(*) as c FROM cards').get().c;
  const gold    = db.prepare("SELECT COUNT(*) as c FROM cards WHERE type='gold'").get().c;
  const silver  = db.prepare("SELECT COUNT(*) as c FROM cards WHERE type='silver'").get().c;
  const valid   = db.prepare("SELECT COUNT(*) as c FROM cards WHERE expiry_date > date('now')").get().c;
  const expired = total - valid;
  const opdUsed = db.prepare("SELECT COALESCE(SUM(count),0) as c FROM usage_logs WHERE service_type='opd'").get().c;
  const usgUsed = db.prepare("SELECT COALESCE(SUM(count),0) as c FROM usage_logs WHERE service_type='usg'").get().c;
  const recentLogs = db.prepare(
    'SELECT * FROM usage_logs ORDER BY id DESC LIMIT 20'
  ).all();
  res.json({ total, gold, silver, valid, expired, opdUsed, usgUsed, recentLogs });
});

// Counter value (for UI)
app.get('/api/counter', (_, res) => res.json({ value: getCounter() }));

// ─── Serve frontend SPA ────────────────────────────────────────────────────────
app.get('*', (req, res) => {
  const idx = path.join(__dirname, '../frontend/index.html');
  if (fs.existsSync(idx)) res.sendFile(idx);
  else res.json({ message: 'HealthCard Pro API running', port: PORT });
});

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🏥  HealthCard Pro API → http://localhost:${PORT}`);
  console.log(`📦  DB: ${DB_FILE}`);
  console.log(`🖼️   Uploads: ${UPLOAD_DIR}\n`);
});

module.exports = app;
