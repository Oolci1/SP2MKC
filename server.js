import express from 'express';
import cors from 'cors';
import multer from 'multer';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const APP_PASSWORD           = process.env.APP_PASSWORD || '';
const SUPABASE_URL           = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE  = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_BUCKET        = process.env.SUPABASE_BUCKET || 'school-images';
const PORT                   = process.env.PORT || 3000;

if (!APP_PASSWORD) {
  console.warn('[server] APP_PASSWORD is not set. /api/auth/login will always fail.');
}
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE) {
  console.warn('[server] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false }
});

// ===================== AUTH =====================
// HMAC-signed stateless token (survives restarts).
function makeToken() {
  const payload = Date.now().toString();
  const sig = crypto.createHmac('sha256', APP_PASSWORD).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', APP_PASSWORD).update(payload).digest('hex');
  try {
    return crypto.timingSafeEqual(
      Buffer.from(sig, 'hex'),
      Buffer.from(expected, 'hex')
    );
  } catch { return false; }
}

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!verifyToken(token)) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

// ===================== APP =====================
const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.post('/api/auth/login', (req, res) => {
  const { password } = req.body || {};
  if (typeof password !== 'string' || password !== APP_PASSWORD) {
    return res.status(401).json({ error: 'Nieprawidłowe hasło' });
  }
  res.json({ token: makeToken() });
});

// ===================== POSTS =====================
app.get('/api/posts', auth, async (req, res) => {
  try {
    let q = supabase.from('posts').select('*').order('created_at', { ascending: false });
    if (req.query.type) q = q.eq('type', req.query.type);
    const { data, error } = await q;
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/posts', auth, async (req, res) => {
  try {
    const b = req.body || {};
    const insert = {
      type: b.type,
      title: b.title,
      content: b.content || '',
      expires_at: b.expires_at || null,
      event_date: b.event_date || null,
      image_url: b.image_url || null,
      image_path: b.image_path || null
    };
    const { data, error } = await supabase.from('posts').insert(insert).select().single();
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.patch('/api/posts/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const b = req.body || {};
    const updates = {};
    for (const k of ['type', 'title', 'content', 'expires_at', 'event_date', 'image_url', 'image_path']) {
      if (k in b) updates[k] = b[k];
    }

    const { data: existing } = await supabase
      .from('posts').select('image_path').eq('id', id).single();

    const { data, error } = await supabase
      .from('posts').update(updates).eq('id', id).select().single();
    if (error) throw error;

    if (
      existing?.image_path &&
      'image_path' in updates &&
      updates.image_path !== existing.image_path
    ) {
      await supabase.storage.from(SUPABASE_BUCKET).remove([existing.image_path]);
    }

    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/posts/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { data: existing } = await supabase
      .from('posts').select('image_path').eq('id', id).single();

    const { error } = await supabase.from('posts').delete().eq('id', id);
    if (error) throw error;

    if (existing?.image_path) {
      await supabase.storage.from(SUPABASE_BUCKET).remove([existing.image_path]);
    }

    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===================== UPLOAD =====================
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Tylko pliki graficzne są dozwolone'));
  }
});

app.post('/api/upload', auth, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Brak pliku' });

    const ext = (req.file.originalname.split('.').pop() || 'jpg').toLowerCase();
    const path = `uploads/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

    const { error } = await supabase
      .storage.from(SUPABASE_BUCKET)
      .upload(path, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false
      });
    if (error) throw error;

    const { data: urlData } = supabase
      .storage.from(SUPABASE_BUCKET).getPublicUrl(path);

    res.json({ image_url: urlData.publicUrl, image_path: path });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===================== TEACHERS =====================
app.get('/api/teachers', auth, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('teachers').select('*').order('last_name');
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/teachers', auth, async (req, res) => {
  try {
    const b = req.body || {};
    const { data, error } = await supabase
      .from('teachers')
      .insert({
        first_name: b.first_name,
        last_name: b.last_name,
        subject: b.subject || ''
      })
      .select().single();
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.patch('/api/teachers/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const b = req.body || {};
    const updates = {};
    for (const k of ['first_name', 'last_name', 'subject']) {
      if (k in b) updates[k] = b[k];
    }
    const { data, error } = await supabase
      .from('teachers').update(updates).eq('id', id).select().single();
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/teachers/:id', auth, async (req, res) => {
  try {
    const { error } = await supabase
      .from('teachers').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===================== STATIC (frontend) =====================
app.use(express.static('.'));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.sendFile(new URL('./index.html', import.meta.url).pathname);
});

app.listen(PORT, () => {
  console.log(`[server] Listening on port ${PORT}`);
});