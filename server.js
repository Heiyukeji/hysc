const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_HOME = process.env.CLOUDFOX_DATA_DIR || ROOT;
const UPLOADS = path.join(DATA_HOME, 'uploads');
const DATA_FILE = path.join(DATA_HOME, 'data.json');
fs.mkdirSync(UPLOADS, { recursive: true });
const PORT = Number(process.env.PORT || 4173);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const adminSessions = new Map();
const loginAttempts = new Map();
if (process.env.NODE_ENV === 'production' && !ADMIN_PASSWORD) throw new Error('Set a non-empty ADMIN_PASSWORD in production.');
const welcome = '你好，欢迎联系云杉客服。请描述你遇到的问题，人工客服会尽快为你处理。';
const seed = {
  settings: { brand: '云杉客服', greeting: welcome, assistantName: '在线客服', accent: '#41b8b0' },
  adminUsers: [],
  signupInvites: [],
  adminCredential: null,
  calls: [],
  conversations: [
    { id: 'c-demo-1', visitor: '林小姐', preview: '我想了解一下退款进度', channel: '网页', status: 'waiting', assigned: '未分配', updatedAt: Date.now() - 5 * 60000, messages: [ { role: 'user', text: '我想了解一下退款进度', time: Date.now() - 5 * 60000 } ] },
    { id: 'c-demo-2', visitor: '周先生', preview: '套餐可以升级吗？', channel: '网页', status: 'active', assigned: '小雨', updatedAt: Date.now() - 17 * 60000, messages: [ { role: 'user', text: '套餐可以升级吗？', time: Date.now() - 17 * 60000 }, { role: 'agent', text: '当然可以，我先帮你看看当前可选的升级方案。', time: Date.now() - 16 * 60000 } ] },
    { id: 'c-demo-3', visitor: '陈同学', preview: '谢谢，问题解决啦', channel: '网页', status: 'closed', assigned: '阿哲', updatedAt: Date.now() - 52 * 60000, messages: [ { role: 'user', text: '谢谢，问题解决啦', time: Date.now() - 52 * 60000 } ] }
  ]
};

function read() {
  try {
    const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    d.settings = { ...seed.settings, ...(d.settings || {}) };
    d.settings = Object.fromEntries(Object.entries(d.settings).filter(([k]) => ['brand','greeting','assistantName','accent'].includes(k)));
    if (/AI|智能助手/.test(d.settings.greeting || '')) d.settings.greeting = welcome;
    d.conversations = (d.conversations || []).map(c => ({ ...c, messages: (c.messages || []).filter(m => m.role !== 'assistant') }));
    d.calls = d.calls || [];
    d.adminUsers = d.adminUsers || [];
    d.signupInvites = d.signupInvites || [];
    d.adminCredential = d.adminCredential || null;
    return d;
  } catch {
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2));
    return structuredClone(seed);
  }
}
let db = read();
function persist() { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); }
function sendJson(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
function sessionToken(req) { const item = String(req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith('cloudfox_admin=')); return item ? item.slice('cloudfox_admin='.length) : ''; }
function adminSession(req) { const token = sessionToken(req), session = adminSessions.get(token); if (!token || !session) return null; if (session.expires < Date.now()) { adminSessions.delete(token); return null; } return session; }
function isAdmin(req) { return Boolean(adminSession(req)); }
function requireAdmin(req, res) { if (!(ADMIN_PASSWORD || db.adminCredential) || isAdmin(req)) return true; sendJson(res, 401, { error: '请先登录客服工作台。' }); return false; }
function setAdminCookie(req, res, token, maxAge) { const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''; res.setHeader('Set-Cookie', `cloudfox_admin=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`); }
function body(req, maxBytes = 23 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '', size = 0;
    req.on('data', chunk => { size += chunk.length; if (size > maxBytes) { reject(Object.assign(new Error('文件过大，请选择不超过 16 MB 的图片或视频。'), { status: 413 })); req.destroy(); return; } raw += chunk; });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(Object.assign(new Error('请求格式无效。'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function trimText(v) { return String(v || '').trim().slice(0, 4000); }
function conv(id) { return db.conversations.find(c => c.id === id); }
function validAttachments(items) { return Array.isArray(items) && items.length <= 5 && items.every(a => a && typeof a.url === 'string' && a.url.startsWith('/uploads/') && ['image','video'].includes(a.kind)); }
function staticFile(req, res, pathname) {
  const isUpload = pathname.startsWith('/uploads/');
  const base = isUpload ? UPLOADS : PUBLIC;
  const name = decodeURIComponent(pathname.slice(isUpload ? 9 : 1));
  const file = path.resolve(base, name);
  if (!name || (!file.startsWith(base + path.sep) && file !== path.join(PUBLIC, 'index.html'))) return sendJson(res, 403, { error: '禁止访问。' });
  fs.readFile(file, (err, data) => {
    if (err) return sendJson(res, 404, { error: '文件不存在。' });
    const ext = path.extname(file).toLowerCase();
    const types = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm','.mov':'video/quicktime' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': isUpload ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(data);
  });
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`), p = url.pathname;
  try {
    if (req.method === 'GET' && p === '/api/health') return sendJson(res, 200, { ok: true, mode: 'human-only' });
    if (req.method === 'GET' && p === '/api/auth/status') return sendJson(res, 200, { enabled: Boolean(ADMIN_PASSWORD || db.adminCredential), authenticated: !(ADMIN_PASSWORD || db.adminCredential) || isAdmin(req) });
    if (req.method === 'POST' && p === '/api/auth/login') {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim(), prior = loginAttempts.get(ip) || { count: 0, until: 0 };
      if (prior.until > Date.now() && prior.count >= 8) return sendJson(res, 429, { error: '尝试次数过多，请 15 分钟后再试。' });
      const b = await body(req, 100 * 1024), username = String(b.username || '').trim().toLowerCase(), password = String(b.password || '');
      if (password.length > 1024) return sendJson(res, 400, { error: '密码最多支持 1024 个字符。' });
      const user = db.adminCredential;
      const accountOk = user && username === user.username && crypto.timingSafeEqual(crypto.scryptSync(password, user.salt, 32), Buffer.from(user.hash, 'hex'));
      const legacyOk = !user && ADMIN_PASSWORD && (!username || username === 'admin') && crypto.timingSafeEqual(crypto.createHash('sha256').update(password).digest(), crypto.createHash('sha256').update(ADMIN_PASSWORD).digest());
      if (!accountOk && !legacyOk) { const count = prior.until > Date.now() ? prior.count + 1 : 1; loginAttempts.set(ip, { count, until: Date.now() + 15 * 60 * 1000 }); return sendJson(res, 401, { error: '账号或密码不正确。' }); }
      loginAttempts.delete(ip); const token = crypto.randomBytes(32).toString('hex'); adminSessions.set(token, { expires: Date.now() + 12 * 60 * 60 * 1000, username: accountOk ? user.username : 'admin' }); setAdminCookie(req, res, token, 12 * 60 * 60); return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'GET' && p === '/api/admin/credentials') { if (!requireAdmin(req, res)) return; return sendJson(res, 200, { username: db.adminCredential?.username || adminSession(req)?.username || 'admin', initialized: Boolean(db.adminCredential) }); }
    if (req.method === 'POST' && p === '/api/admin/credentials') {
      if (!requireAdmin(req, res)) return;
      const b = await body(req, 100 * 1024), username = String(b.username || '').trim().toLowerCase(), password = String(b.password || '');
      if (!/^[a-z0-9_]{3,32}$/.test(username)) return sendJson(res, 400, { error: '账号需为 3 到 32 位英文小写字母、数字或下划线。' });
      if (!password.length || password.length > 1024) return sendJson(res, 400, { error: '密码不能为空，最多支持 1024 个字符。' });
      const salt = crypto.randomBytes(16).toString('hex'), hash = crypto.scryptSync(password, salt, 32).toString('hex');
      db.adminCredential = { username, salt, hash, changedAt: Date.now() }; persist();
      return sendJson(res, 200, { ok: true, username });
    }
    if (req.method === 'POST' && p === '/api/auth/logout') { adminSessions.delete(sessionToken(req)); setAdminCookie(req, res, '', 0); return sendJson(res, 200, { ok: true }); }
    if (req.method === 'GET' && p === '/api/visitor/bootstrap') return sendJson(res, 200, { settings: db.settings });
    if (req.method === 'GET' && p === '/api/bootstrap') { if (!requireAdmin(req, res)) return; return sendJson(res, 200, { settings: db.settings, conversations: db.conversations, calls: db.calls }); }
    if (req.method === 'PATCH' && p === '/api/settings') {
      if (!requireAdmin(req, res)) return;
      const b = await body(req, 100 * 1024);
      for (const k of ['brand','greeting','assistantName','accent']) if (typeof b[k] === 'string') db.settings[k] = b[k].slice(0, k === 'greeting' ? 500 : 80);
      persist(); return sendJson(res, 200, { settings: db.settings });
    }
    if (req.method === 'POST' && p === '/api/uploads') {
      const b = await body(req);
      const match = String(b.data || '').match(/^data:(image\/(?:png|jpeg|webp|gif)|video\/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return sendJson(res, 415, { error: '仅支持 PNG、JPG、WebP、GIF 图片，以及 MP4、WebM、MOV 视频。' });
      const bytes = Buffer.from(match[2], 'base64');
      if (!bytes.length || bytes.length > 16 * 1024 * 1024) return sendJson(res, 413, { error: '单个文件不能超过 16 MB。' });
      const mime = match[1], ext = ({ 'image/jpeg':'jpg','video/quicktime':'mov' })[mime] || mime.split('/')[1];
      const filename = `${crypto.randomUUID()}.${ext}`;
      fs.mkdirSync(UPLOADS, { recursive: true }); fs.writeFileSync(path.join(UPLOADS, filename), bytes, { flag: 'wx' });
      return sendJson(res, 201, { url: `/uploads/${filename}`, kind: mime.startsWith('image/') ? 'image' : 'video', name: String(b.name || filename).slice(0, 160), mime, size: bytes.length });
    }
    if (req.method === 'POST' && p === '/api/chat') {
      const b = await body(req, 100 * 1024), text = trimText(b.message), attachments = b.attachments || [];
      if (!text && !attachments.length) return sendJson(res, 400, { error: '请输入消息或选择图片、视频。' });
      if (!validAttachments(attachments)) return sendJson(res, 400, { error: '附件格式无效。' });
      let c = b.conversationId && conv(b.conversationId);
      if (!c || c.status === 'closed') { c = { id: crypto.randomUUID(), visitor: String(b.visitor || '访客').slice(0, 50), preview: '', channel: '网页', status: 'waiting', assigned: '未分配', updatedAt: Date.now(), messages: [] }; db.conversations.unshift(c); }
      c.status = c.status === 'waiting' ? 'waiting' : 'active';
      const message = { role: 'user', text, attachments, time: Date.now() };
      c.messages.push(message); c.preview = text || (attachments[0].kind === 'image' ? '[图片]' : '[视频]'); c.updatedAt = message.time; persist();
      return sendJson(res, 201, { conversationId: c.id, message, status: c.status });
    }
    if (req.method === 'POST' && p === '/api/calls') {
      const b = await body(req, 100 * 1024);
      const caller = ['visitor','agent'].includes(b.from) ? b.from : 'visitor';
      if (caller === 'agent' && !requireAdmin(req, res)) return;
      const media = b.media === 'video' ? 'video' : 'audio';
      let c = b.conversationId && db.conversations.find(item => item.id === b.conversationId);
      if (caller === 'agent' && (!c || c.status === 'closed')) return sendJson(res, 400, { error: '请先在客服工作台打开一个有效会话。' });
      if (!c || c.status === 'closed') { c = { id: crypto.randomUUID(), visitor: '访客', preview: '请求语音通话', channel: '网页', status: 'waiting', assigned: '未分配', updatedAt: Date.now(), messages: [] }; db.conversations.unshift(c); }
      const existing = db.calls.find(item => item.conversationId === c.id && ['ringing','accepted'].includes(item.status));
      if (existing) return sendJson(res, 409, { error: '当前会话已有通话，请先结束后再拨打。' });
      const call = { id: crypto.randomUUID(), conversationId: c.id, caller, media, status: 'ringing', createdAt: Date.now(), updatedAt: Date.now(), signals: [], nextSeq: 1 };
      db.calls.unshift(call); c.preview = `${caller === 'visitor' ? '访客' : '客服'}发起${media === 'video' ? '视频' : '语音'}通话`; c.updatedAt = Date.now(); c.messages.push({ role: 'system', text: c.preview, time: Date.now() }); persist();
      return sendJson(res, 201, { call, conversationId: c.id });
    }
    if (req.method === 'GET' && p === '/api/calls') {
      const id = url.searchParams.get('conversationId');
      if (!id && !requireAdmin(req, res)) return;
      return sendJson(res, 200, db.calls.filter(item => (!id || item.conversationId === id) && ['ringing','accepted'].includes(item.status)).slice(0, 10));
    }
    const callAction = p.match(/^\/api\/calls\/([^/]+)\/action$/);
    if (callAction && req.method === 'POST') {
      const call = db.calls.find(item => item.id === callAction[1]); if (!call) return sendJson(res, 404, { error: '语音通话不存在。' });
      const b = await body(req, 100 * 1024), c = db.conversations.find(item => item.id === call.conversationId);
      if (b.action === 'accept' && call.status === 'ringing') { call.status = 'accepted'; call.acceptedAt = Date.now(); if (c) { c.status = 'active'; c.assigned = String(b.agent || '管理员'); c.updatedAt = Date.now(); } }
      else if (b.action === 'decline' && call.status === 'ringing') call.status = 'declined';
      else if (b.action === 'end' && ['ringing','accepted'].includes(call.status)) call.status = 'ended';
      call.updatedAt = Date.now(); persist(); return sendJson(res, 200, call);
    }
    const callSignals = p.match(/^\/api\/calls\/([^/]+)\/signals$/);
    if (callSignals && req.method === 'POST') {
      const call = db.calls.find(item => item.id === callSignals[1]); if (!call) return sendJson(res, 404, { error: '语音通话不存在。' });
      if (call.status !== 'accepted') return sendJson(res, 409, { error: '通话尚未接通。' });
      const b = await body(req, 200 * 1024); if (!['visitor','agent'].includes(b.from) || !['offer','answer','ice'].includes(b.type)) return sendJson(res, 400, { error: '通话信令无效。' });
      call.signals.push({ seq: call.nextSeq++, from: b.from, type: b.type, data: b.data, time: Date.now() }); call.updatedAt = Date.now(); persist(); return sendJson(res, 201, { ok: true });
    }
    const getCall = p.match(/^\/api\/calls\/([^/]+)$/);
    if (getCall && req.method === 'GET') {
      const call = db.calls.find(item => item.id === getCall[1]); if (!call) return sendJson(res, 404, { error: '语音通话不存在。' });
      const after = Number(url.searchParams.get('after') || 0); return sendJson(res, 200, { ...call, signals: call.signals.filter(signal => signal.seq > after) });
    }
    const one = p.match(/^\/api\/conversations\/([^/]+)$/);
    if (one && req.method === 'GET') { const c = conv(one[1]); return c ? sendJson(res, 200, c) : sendJson(res, 404, { error: '会话不存在。' }); }
    if (one && req.method === 'PATCH') {
      if (!requireAdmin(req, res)) return;
      const c = conv(one[1]); if (!c) return sendJson(res, 404, { error: '会话不存在。' });
      const b = await body(req, 100 * 1024); if (b.status && ['waiting','active','closed'].includes(b.status)) c.status = b.status; if (typeof b.assigned === 'string') c.assigned = b.assigned.slice(0, 80); c.updatedAt = Date.now(); persist(); return sendJson(res, 200, c);
    }
    const reply = p.match(/^\/api\/conversations\/([^/]+)\/reply$/);
    if (reply && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const c = conv(reply[1]); if (!c) return sendJson(res, 404, { error: '会话不存在。' });
      const b = await body(req, 100 * 1024), text = trimText(b.message), attachments = b.attachments || [];
      if (!text && !attachments.length) return sendJson(res, 400, { error: '请输入回复或选择附件。' });
      if (!validAttachments(attachments)) return sendJson(res, 400, { error: '附件格式无效。' });
      const message = { role: 'agent', text, attachments, time: Date.now() }; c.messages.push(message); c.preview = text || (attachments[0].kind === 'image' ? '[图片]' : '[视频]'); c.assigned = String(b.agent || c.assigned || '客服'); c.status = 'active'; c.updatedAt = message.time; persist(); return sendJson(res, 201, { message, conversation: c });
    }
    if (p.startsWith('/api/')) return sendJson(res, 404, { error: '未找到接口。' });
    return staticFile(req, res, p === '/' || p === '/admin' ? '/index.html' : p);
  } catch (e) { if (!res.headersSent && !res.destroyed) sendJson(res, e.status || 500, { error: e.message || '服务器错误。' }); }
}

http.createServer((req, res) => { res.setHeader('X-Content-Type-Options', 'nosniff'); route(req, res); }).listen(PORT, process.env.HOST || '0.0.0.0', () => console.log(`云杉人工客服已启动：http://localhost:${PORT}`));
