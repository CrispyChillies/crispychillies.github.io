#!/usr/bin/env node
// Local-only blog editor: node tools/editor/server.js  ->  http://127.0.0.1:4001
// Drafts live in _drafts/ (git-ignored), published posts in _posts/, images in assets/blog/<slug>/.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const DRAFTS = path.join(ROOT, '_drafts');
const POSTS = path.join(ROOT, '_posts');
const IMAGES = path.join(ROOT, 'assets', 'blog');
const PORT = Number(process.env.PORT) || 4001;
const HOST = '127.0.0.1';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const POST_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const MAX_BODY = 12 * 1024 * 1024;

const dirFor = (kind) => (kind === 'draft' ? DRAFTS : kind === 'post' ? POSTS : null);
const validName = (kind, name) => typeof name === 'string' && (kind === 'draft' ? SLUG_RE : POST_RE).test(name);
const fileFor = (kind, name) => path.join(dirFor(kind), name + '.md');
const slugOf = (kind, name) => (kind === 'post' ? name.replace(/^\d{4}-\d{2}-\d{2}-/, '') : name);

function slugify(title) {
  const s = String(title || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return s || 'untitled';
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function parseFile(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  let body = text;
  if (m) {
    body = text.slice(m[0].length).replace(/^\r?\n/, '');
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^(\w+):\s*(.*)$/);
      if (!kv) continue;
      let v = kv[2].trim();
      if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch (e) { v = v.slice(1, -1); } }
      else if (/^'.*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'");
      meta[kv[1]] = v;
    }
  }
  return { title: meta.title || '', date: meta.date || '', body };
}

function buildFile(title, date, body) {
  const head = ['---', 'layout: post', `title: ${JSON.stringify(title || 'Untitled')}`];
  if (date) head.push(`date: ${date}`);
  head.push('---', '', body.replace(/^\s+/, ''));
  return head.join('\n');
}

function readItem(kind, name) {
  const file = fileFor(kind, name);
  const p = parseFile(fs.readFileSync(file, 'utf8'));
  const stat = fs.statSync(file);
  return { kind, name, title: p.title || name, date: kind === 'post' ? (p.date || name.slice(0, 10)) : '', body: p.body, mtime: stat.mtimeMs };
}

function listItems() {
  const out = [];
  for (const kind of ['draft', 'post']) {
    const dir = dirFor(kind);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.md')) continue;
      const name = f.slice(0, -3);
      if (!validName(kind, name)) continue;
      const { body, ...meta } = readItem(kind, name);
      out.push(meta);
    }
  }
  return out;
}

function uniqueDraftName(base) {
  let name = base;
  for (let i = 2; fs.existsSync(fileFor('draft', name)); i++) name = `${base}-${i}`;
  return name;
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Payload too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const readJson = async (req) => {
  try { return JSON.parse((await readBody(req, 2 * 1024 * 1024)).toString('utf8') || '{}'); }
  catch (e) { throw Object.assign(new Error(e.status ? e.message : 'Invalid JSON'), { status: e.status || 400 }); }
};

function git(args) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: ROOT }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || stdout || err.message).trim()));
      else resolve(stdout.trim());
    });
  });
}

function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

async function handleApi(req, res, url) {
  const q = url.searchParams;
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /api/posts') return send(res, 200, listItems());

  if (route === 'GET /api/post') {
    const kind = q.get('kind'), name = q.get('name');
    if (!validName(kind, name) || !fs.existsSync(fileFor(kind, name))) throw httpError(404, 'Not found');
    return send(res, 200, readItem(kind, name));
  }

  if (route === 'POST /api/post') {
    const { kind, name, title, body } = await readJson(req);
    if (!dirFor(kind) || typeof body !== 'string' || typeof title !== 'string') throw httpError(400, 'Bad request');
    if (!name) {
      if (kind !== 'draft') throw httpError(400, 'New items must be drafts');
      fs.mkdirSync(DRAFTS, { recursive: true });
      const created = uniqueDraftName(slugify(title));
      fs.writeFileSync(fileFor('draft', created), buildFile(title, '', body));
      return send(res, 200, readItem('draft', created));
    }
    if (!validName(kind, name) || !fs.existsSync(fileFor(kind, name))) throw httpError(404, 'Not found');
    const date = kind === 'post' ? parseFile(fs.readFileSync(fileFor(kind, name), 'utf8')).date || name.slice(0, 10) : '';
    fs.writeFileSync(fileFor(kind, name), buildFile(title, date, body));
    return send(res, 200, readItem(kind, name));
  }

  if (route === 'POST /api/publish') {
    const { name } = await readJson(req);
    if (!validName('draft', name) || !fs.existsSync(fileFor('draft', name))) throw httpError(404, 'Draft not found');
    const date = today();
    const target = `${date}-${name}`;
    if (fs.existsSync(fileFor('post', target))) throw httpError(409, 'A post with this date and slug already exists');
    const p = parseFile(fs.readFileSync(fileFor('draft', name), 'utf8'));
    fs.mkdirSync(POSTS, { recursive: true });
    fs.writeFileSync(fileFor('post', target), buildFile(p.title, date, p.body));
    fs.unlinkSync(fileFor('draft', name));
    return send(res, 200, readItem('post', target));
  }

  if (route === 'POST /api/unpublish') {
    const { name } = await readJson(req);
    if (!validName('post', name) || !fs.existsSync(fileFor('post', name))) throw httpError(404, 'Post not found');
    const slug = slugOf('post', name);
    if (fs.existsSync(fileFor('draft', slug))) throw httpError(409, 'A draft with this slug already exists');
    const p = parseFile(fs.readFileSync(fileFor('post', name), 'utf8'));
    fs.mkdirSync(DRAFTS, { recursive: true });
    fs.writeFileSync(fileFor('draft', slug), buildFile(p.title, '', p.body));
    fs.unlinkSync(fileFor('post', name));
    return send(res, 200, readItem('draft', slug));
  }

  if (route === 'DELETE /api/post') {
    const kind = q.get('kind'), name = q.get('name');
    if (!validName(kind, name) || !fs.existsSync(fileFor(kind, name))) throw httpError(404, 'Not found');
    fs.unlinkSync(fileFor(kind, name));
    return send(res, 200, { ok: true });
  }

  if (route === 'POST /api/image') {
    const slug = q.get('slug');
    const ext = IMAGE_TYPES[(req.headers['content-type'] || '').split(';')[0].trim()];
    if (!SLUG_RE.test(slug || '') || !ext) throw httpError(400, 'Bad slug or unsupported image type');
    const data = await readBody(req);
    const dir = path.join(IMAGES, slug);
    fs.mkdirSync(dir, { recursive: true });
    const file = `img-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(dir, file), data);
    return send(res, 200, { path: `/assets/blog/${slug}/${file}` });
  }

  if (route === 'POST /api/deploy') {
    await git(['add', '-A', '_posts', 'assets/blog']);
    const staged = await git(['diff', '--cached', '--name-only']);
    if (!staged) return send(res, 200, { message: 'Nothing to deploy.' });
    await git(['commit', '-q', '-m', 'Update blog posts']);
    await git(['push']);
    return send(res, 200, { message: `Deployed ${staged.split('\n').length} changed file(s).` });
  }

  throw httpError(404, 'Unknown route');
}

function serveStatic(res, urlPath) {
  const rel = decodeURIComponent(urlPath);
  if (rel !== '/' && !rel.startsWith('/assets/')) return send(res, 404, 'Not found', 'text/plain');
  const base = rel === '/' ? __dirname : ROOT;
  const file = rel === '/' ? path.join(__dirname, 'index.html') : path.join(base, rel);
  if (!file.startsWith(base + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    const types = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

http.createServer(async (req, res) => {
  try {
    // Reject DNS-rebinding and cross-site requests; this server can write files and push.
    const allowed = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
    if (!allowed.includes(req.headers.host || '')) throw httpError(403, 'Forbidden host');
    const origin = req.headers.origin;
    if (req.method !== 'GET' && (!origin || !allowed.some((h) => origin === `http://${h}`))) throw httpError(403, 'Forbidden origin');

    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else if (req.method === 'GET') serveStatic(res, url.pathname);
    else throw httpError(405, 'Method not allowed');
  } catch (e) {
    send(res, e.status || 500, { error: e.message });
  }
}).listen(PORT, HOST, () => console.log(`Blog editor running at http://${HOST}:${PORT}`));
