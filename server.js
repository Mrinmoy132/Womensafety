const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

// Use HOST=0.0.0.0 to allow phones on the same Wi-Fi to open the app.
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const dataDirectory = path.join(ROOT, 'data');
fs.mkdirSync(dataDirectory, { recursive: true });
const db = new DatabaseSync(path.join(dataDirectory, 'safemitra.db'));
const sessions = new Map();
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };

db.exec(`PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS emergency_contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);`);

function json(response, status, value) { response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(value)); }
function cookies(request) { return Object.fromEntries((request.headers.cookie || '').split(';').filter(Boolean).map(value => { const i = value.indexOf('='); return [value.slice(0, i).trim(), decodeURIComponent(value.slice(i + 1))]; })); }
function userFor(request) { return sessions.get(cookies(request).safemitra_session); }
function startSession(response, user) { const token = crypto.randomBytes(32).toString('hex'); sessions.set(token, user); response.setHeader('Set-Cookie', `safemitra_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`); }
function hashPassword(password) { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`; }
function matchesPassword(password, stored) { const [salt, expected] = stored.split(':'); if (!salt || !expected) return false; const actual = crypto.scryptSync(password, salt, 64).toString('hex'); return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex')); }
async function body(request) { let text = ''; for await (const part of request) { text += part; if (text.length > 100000) throw Error('Request too large'); } try { return JSON.parse(text || '{}'); } catch { throw Error('Invalid request.'); } }
function textIsValid(value, maximum = 120) { return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maximum; }

async function api(request, response, pathname) {
  const user = userFor(request);
  if (request.method === 'GET' && pathname === '/api/session') return json(response, 200, { user: user || null });
  if (request.method === 'POST' && pathname === '/api/register') {
    const { name, email, password } = await body(request);
    if (!textIsValid(name) || !textIsValid(email, 254) || typeof password !== 'string' || password.length < 6) return json(response, 400, { error: 'Enter a name, email, and password of at least 6 characters.' });
    try { const result = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(name.trim(), email.trim().toLowerCase(), hashPassword(password)); const newUser = { id: Number(result.lastInsertRowid), name: name.trim(), email: email.trim().toLowerCase() }; startSession(response, newUser); return json(response, 201, { user: newUser }); }
    catch (error) { return json(response, error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE' ? 409 : 500, { error: error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE' ? 'This email is already registered.' : 'Unable to create the account.' }); }
  }
  if (request.method === 'POST' && pathname === '/api/login') {
    const { email, password } = await body(request); const account = typeof email === 'string' ? db.prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?').get(email.trim().toLowerCase()) : null;
    if (!account || typeof password !== 'string' || !matchesPassword(password, account.password_hash)) return json(response, 401, { error: 'Incorrect email or password.' });
    const loggedIn = { id: account.id, name: account.name, email: account.email }; startSession(response, loggedIn); return json(response, 200, { user: loggedIn });
  }
  if (request.method === 'POST' && pathname === '/api/logout') { const token = cookies(request).safemitra_session; if (token) sessions.delete(token); response.setHeader('Set-Cookie', 'safemitra_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'); return json(response, 200, { message: 'Logged out.' }); }
  if (!user) return json(response, 401, { error: 'Please log in first.' });
  if (pathname === '/api/contacts' && request.method === 'GET') return json(response, 200, { contacts: db.prepare('SELECT id, name, phone FROM emergency_contacts WHERE user_id = ? ORDER BY id DESC').all(user.id) });
  if (pathname === '/api/contacts' && request.method === 'POST') { const { name, phone } = await body(request); if (!textIsValid(name) || !textIsValid(phone, 30)) return json(response, 400, { error: 'Enter a contact name and phone number.' }); const result = db.prepare('INSERT INTO emergency_contacts (user_id, name, phone) VALUES (?, ?, ?)').run(user.id, name.trim(), phone.trim()); return json(response, 201, { contact: { id: Number(result.lastInsertRowid), name: name.trim(), phone: phone.trim() } }); }
  const match = pathname.match(/^\/api\/contacts\/(\d+)$/);
  if (match && request.method === 'DELETE') { const result = db.prepare('DELETE FROM emergency_contacts WHERE id = ? AND user_id = ?').run(Number(match[1]), user.id); return result.changes ? json(response, 200, { message: 'Contact removed.' }) : json(response, 404, { error: 'Contact not found.' }); }
  return json(response, 404, { error: 'API route not found.' });
}

async function file(response, pathname) { const item = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''); const filePath = path.resolve(ROOT, item); if (!filePath.startsWith(ROOT + path.sep) || item.startsWith('data/') || ['server.js', 'package.json', 'app.py', 'safe_mitra.db'].includes(item)) return json(response, 403, { error: 'Forbidden' }); try { const content = await fsp.readFile(filePath); response.writeHead(200, { 'Content-Type': types[path.extname(filePath)] || 'application/octet-stream' }); response.end(content); } catch (error) { response.writeHead(error.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end(error.code === 'ENOENT' ? 'Page not found' : 'Unable to load page'); } }

const server = http.createServer(async (request, response) => { const pathname = decodeURIComponent(new URL(request.url, `http://${request.headers.host}`).pathname); try { if (pathname.startsWith('/api/')) return await api(request, response, pathname); if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error: 'Method not allowed.' }); return await file(response, pathname); } catch (error) { console.error(error); return json(response, 400, { error: error.message || 'Bad request.' }); } });
server.on('error', error => console.error(`Unable to start SafeMitra: ${error.message}`));
server.listen(PORT, HOST, () => console.log(`SafeMitra is running at http://${HOST}:${PORT}`));
