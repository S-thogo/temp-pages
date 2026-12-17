#!/usr/bin/env node
// 一時公開のページを、パスワードで暗号化して gh-pages ブランチに置く・一覧する・消す。
// 依存なし(Node 20 以降)。使い方は README を参照。

import { webcrypto, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.resolve(process.env.TEMP_PAGES_SITE || path.join(ROOT, '.site'));
const BASE_URL = 'https://s-thogo.github.io/temp-pages';
const ITER = 250000;
const KEYCHAIN_SERVICE = 'temp-pages';
const DEFAULT_DAYS = 14;

const die = msg => { console.error(msg); process.exit(1); };
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...args) => run('git', ['-C', SITE, ...args]);
const b64 = u => Buffer.from(u).toString('base64');
const unb64 = s => Buffer.from(s, 'base64');

// 日本時間の日付(YYYY-MM-DD)
const todayJST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const addDays = (ymd, n) => {
  const t = new Date(`${ymd}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

function password() {
  if (process.env.TEMP_PAGES_PASSWORD) return process.env.TEMP_PAGES_PASSWORD;
  try {
    return run('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', 'default', '-w']);
  } catch {
    return die('パスワードが見つからない。README の「パスワード」の手順で設定する。');
  }
}

async function deriveKey(pw, salt, iter, usage) {
  const base = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return webcrypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

async function encrypt(html, pw, expires) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(pw, salt, ITER, 'encrypt');
  const ct = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(html));
  return { v: 1, expires, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

async function decrypt(d, pw) {
  const key = await deriveKey(pw, unb64(d.salt), d.iter, 'decrypt');
  const pt = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv) }, key, unb64(d.ct));
  return new TextDecoder().decode(pt);
}

const pageFile = (site, slug) => path.join(site, 'p', slug, 'index.html');

function readPayload(site, slug) {
  const s = fs.readFileSync(pageFile(site, slug), 'utf8');
  const m = s.match(/<script type="application\/json" id="data">([^<]*)<\/script>/);
  if (!m) throw new Error(`読めない: ${slug}`);
  return JSON.parse(m[1]);
}

function listSlugs(site) {
  const dir = path.join(site, 'p');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(s => fs.existsSync(pageFile(site, s))).sort();
}

// .md と .txt は、そのままの文字を見せる簡単なページに包む
function loadContent(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (/\.html?$/i.test(file)) return text;
  const esc = text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const title = path.basename(file).replace(/\.[^.]+$/, '');
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>:root{color-scheme:light dark}body{margin:0;padding:20px 16px;font:16px/1.7 system-ui,-apple-system,"Hiragino Sans",sans-serif}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;max-width:70ch;margin:0 auto}</style></head><body><pre>${esc}</pre></body></html>`;
}

async function writePage(slug, html, expires) {
  const shell = fs.readFileSync(path.join(ROOT, 'tools', 'shell.html'), 'utf8');
  const payload = await encrypt(html, password(), expires);
  const out = shell.replace('__PAYLOAD__', () => JSON.stringify(payload));
  fs.mkdirSync(path.dirname(pageFile(SITE, slug)), { recursive: true });
  fs.writeFileSync(pageFile(SITE, slug), out);
}

function prepareSite() {
  if (!fs.existsSync(path.join(SITE, '.git'))) {
    run('git', ['-C', ROOT, 'fetch', '--quiet', 'origin', 'gh-pages']);
    run('git', ['-C', ROOT, 'worktree', 'add', '--quiet', SITE, 'gh-pages']);
  }
  git('pull', '--quiet', '--ff-only', 'origin', 'gh-pages');
}

function publish(message) {
  git('add', '-A');
  try {
    git('diff', '--cached', '--quiet');
    console.log('変更はない');
    return;
  } catch {}
  git('commit', '--quiet', '-m', message);
  git('push', '--quiet', 'origin', 'HEAD:gh-pages');
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--days') opts.days = Number(argv[++i]);
    else if (a === '--slug') opts.slug = argv[++i];
    else opts._.push(a);
  }
  if (opts.days !== undefined && !(Number.isInteger(opts.days) && opts.days >= 0)) die('--days は 0 以上の整数');
  if (opts.slug !== undefined && !/^[a-z0-9-]{4,40}$/.test(opts.slug)) die('--slug は英小文字・数字・ハイフンで 4〜40 文字');
  return opts;
}

const newSlug = () => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(randomBytes(12), b => abc[b % abc.length]).join('');
};

const url = slug => `${BASE_URL}/p/${slug}/`;

const commands = {
  // 新しいページを置く
  async add(opts) {
    const [file] = opts._;
    if (!file) die('使い方: add <ファイル> [--days 日数] [--slug 名前]');
    prepareSite();
    const slug = opts.slug || newSlug();
    if (fs.existsSync(pageFile(SITE, slug))) die(`同じ名前のページがある: ${slug}`);
    const expires = addDays(todayJST(), opts.days ?? DEFAULT_DAYS);
    await writePage(slug, loadContent(file), expires);
    publish(`ページを追加: ${slug}(${expires} まで)`);
    console.log(`${url(slug)}\n${expires} まで見られる。反映まで 1 分ほどかかる。`);
  },

  // 置いたページの中身を差し替える(--days を付けると期限も変える)
  async update(opts) {
    const [slug, file] = opts._;
    if (!slug || !file) die('使い方: update <名前> <ファイル> [--days 日数]');
    prepareSite();
    if (!fs.existsSync(pageFile(SITE, slug))) die(`ページが無い: ${slug}`);
    const expires = opts.days === undefined ? readPayload(SITE, slug).expires : addDays(todayJST(), opts.days);
    await writePage(slug, loadContent(file), expires);
    publish(`ページを更新: ${slug}(${expires} まで)`);
    console.log(`${url(slug)}\n${expires} まで見られる。`);
  },

  // 置いているページの一覧(題名はパスワードで読み出す)
  async list() {
    prepareSite();
    const pw = password();
    const today = todayJST();
    const slugs = listSlugs(SITE);
    if (!slugs.length) return console.log('ページは無い');
    for (const slug of slugs) {
      const d = readPayload(SITE, slug);
      let title = '(題名を読めない。パスワードが違う)';
      try { title = (await decrypt(d, pw)).match(/<title>([^<]*)<\/title>/i)?.[1] || '(題名なし)'; } catch {}
      const state = today > d.expires ? '期限切れ' : `${d.expires} まで`;
      console.log(`${slug}  ${state}  ${title}\n  ${url(slug)}`);
    }
  },

  // ページを消す
  async remove(opts) {
    const [slug] = opts._;
    if (!slug) die('使い方: remove <名前>');
    prepareSite();
    if (!fs.existsSync(pageFile(SITE, slug))) die(`ページが無い: ${slug}`);
    fs.rmSync(path.dirname(pageFile(SITE, slug)), { recursive: true });
    publish(`ページを削除: ${slug}`);
    console.log(`消した: ${slug}`);
  },

  // 期限切れのページのファイルを消す(コミットはしない。定期処理から使う)
  async cleanup(opts) {
    const site = path.resolve(opts._[0] || SITE);
    const today = todayJST();
    for (const slug of listSlugs(site)) {
      if (today > readPayload(site, slug).expires) {
        fs.rmSync(path.dirname(pageFile(site, slug)), { recursive: true });
        console.log(`期限切れを消した: ${slug}`);
      }
    }
  },
};

const [cmd, ...rest] = process.argv.slice(2);
if (!commands[cmd]) die('使い方: node tools/pages.mjs <add|update|list|remove|cleanup> ...(README を参照)');
await commands[cmd](parseArgs(rest));
