import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';

const { Pool } = pg;
const app = express();
const PORT = process.env.PORT || 10000;
const DATABASE_URL = process.env.DATABASE_URL;
const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'https://allinone-u9um.onrender.com';

if (!DATABASE_URL || ! JWT_SECRET) {
  console.error('DATABASE_URL and JWT_SECRET are required');
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  ssl: process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : false
});

app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const allowedOrigins = new Set([FRONTEND_ORIGIN, 'https://allinone-u9um.onrender.com']);
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed by CORS'));
  },
  methods: ['GET','POST','PUT','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization']
}));
app.use(express.json({ limit: '256kb' }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });

await pool.query(`
  CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    progress JSONB NOT NULL DEFAULT '{"name":"Guest","xp":0,"days":[],"typing":[],"solves":[],"longest":0}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )
`);

app.get('/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, database: 'connected' }); }
  catch { res.status(503).json({ ok: false, database: 'unavailable' }); }
});

function issueToken(user) {
  return jwt.sign({ sub: String(user.id), email: user.email }, JWT_SECRET, { expiresIn: '30d' });
}
function auth(req, res, next) {
  const value = req.headers.authorization || '';
  const token = value.startsWith('Bearer ') ? value.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: 'Phiên đăng nhập hết hạn. Hãy đăng nhập lại.' }); }
}

app.post('/api/register', authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const displayName = String(req.body.displayName || email.split('@')[0]).trim().slice(0, 40);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Email không hợp lệ.' });
    if (password.length < 8 || password.length > 72) return res.status(400).json({ error: 'Mật khẩu phải từ 8 đến 72 ký tự.' });
    if (!displayName) return res.status(400).json({ error: 'Vui lòng nhập tên hiển thị.' });
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      'INSERT INTO users(email,display_name,password_hash,progress) VALUES($1,$2,$3,$4::jsonb) RETURNING id,email,display_name,progress',
      [email, displayName, hash, JSON.stringify({ name: displayName, xp: 0, days: [], typing: [], solves: [], longest: 0 })]
    );
    const user = result.rows[0];
    res.status(201).json({ token: issueToken(user), user: { email: user.email, displayName: user.display_name }, progress: user.progress });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Email này đã được đăng ký.' });
    console.error('register error', e.message);
    res.status(500).json({ error: 'Không thể tạo tài khoản lúc này.' });
  }
});

app.post('/api/login', authLimiter, async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const result = await pool.query('SELECT id,email,display_name,password_hash,progress FROM users WHERE email=$1', [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng.' });
    res.json({ token: issueToken(user), user: { email: user.email, displayName: user.display_name }, progress: user.progress });
  } catch (e) {
    console.error('login error', e.message);
    res.status(500).json({ error: 'Không thể đăng nhập lúc này.' });
  }
});

app.get('/api/me', auth, async (req, res) => {
  try {
    const result = await pool.query('SELECT email,display_name,progress FROM users WHERE id=$1', [req.user.sub]);
    if (!result.rowCount) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    const u = result.rows[0];
    res.json({ user: { email: u.email, displayName: u.display_name }, progress: u.progress });
  } catch { res.status(500).json({ error: 'Không thể tải tài khoản.' }); }
});

app.put('/api/progress', auth, async (req, res) => {
  try {
    const progress = req.body.progress;
    if (!progress || typeof progress !== 'object' || Array.isArray(progress)) return res.status(400).json({ error: 'Dữ liệu tiến trình không hợp lệ.' });
    const safe = {
      name: String(progress.name || 'User').slice(0, 40),
      xp: Math.max(0, Math.min(100000000, Number(progress.xp) || 0)),
      days: Array.isArray(progress.days) ? progress.days.slice(-400).filter(x => typeof x === 'string').map(x => x.slice(0, 10)) : [],
      typing: Array.isArray(progress.typing) ? progress.typing.slice(0, 50) : [],
      solves: Array.isArray(progress.solves) ? progress.solves.slice(0, 100).map(Number).filter(x => Number.isFinite(x) && x >= 0 && x < 86400000) : [],
      longest: Math.max(0, Math.min(400, Number(progress.longest) || 0)),
      streak: Math.max(0, Math.min(400, Number(progress.streak) || 0)),
      streakProtected: progress.streakProtected === true,
      frozenStreak: Math.max(0, Math.min(400, Number(progress.frozenStreak) || 0)),
      typingBestOverride: Math.max(0, Math.min(100000, Number(progress.typingBestOverride) || 0)),
      shogiWins: Math.max(0, Math.min(1000000, Number(progress.shogiWins) || 0)),
      ieltsBand: Math.max(0, Math.min(9, Number(progress.ieltsBand) || 0)),
      essay: typeof progress.essay === 'string' ? progress.essay.slice(0, 20000) : '',
      speakingNotes: typeof progress.speakingNotes === 'string' ? progress.speakingNotes.slice(0, 10000) : ''
    };
    const result = await pool.query('UPDATE users SET progress=$1::jsonb,display_name=$2,updated_at=NOW() WHERE id=$3 RETURNING id', [JSON.stringify(safe), safe.name, req.user.sub]);
    if (!result.rowCount) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    res.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (e) {
    console.error('progress error', e.message);
    res.status(500).json({ error: 'Không thể lưu tiến trình.' });
  }
});

app.use((err, _req, res, _next) => {
  console.error('api error', err.message);
  res.status(500).json({ error: 'Lỗi máy chủ.' });
});
app.listen(PORT, '0.0.0.0', () => console.log('All-in-One API listening on ' + PORT));
