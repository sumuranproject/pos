#!/usr/bin/env node
// Pasang SEMUA bagian Supabase sekaligus dari HP (Termux): migrasi SQL, izin tabel, bucket pembaruan, dan Edge Function.
// Memakai Management API Supabase (tidak perlu Supabase CLI / Docker). Aman dijalankan berulang:
//   - file SQL "sekali" dicatat di tabel public.sk_deploy_history dan tidak dijalankan lagi;
//   - file SQL "selalu" (izin tabel, bucket) dijalankan ulang tiap kali agar tabel baru ikut kebagian izin;
//   - Edge Function di-deploy ulang dengan isi terbaru.
// Pakai:  node scripts/deploy-supabase.mjs [--dry] [--keys]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sbDir = path.join(root, "supabase");
const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry");
const API = "https://api.supabase.com/v1";
const CFG = path.join(os.homedir(), ".sakukasir-supabase.env");

// ---- urutan SQL ----
const SQL_STEPS = [
  { file: "setup-all.sql", mode: "once", baselineCheck: "select to_regclass('public.profiles') is not null as ok" },
  { file: "hotfix-pgcrypto.sql", mode: "once" },
  { file: "hotfix-grants.sql", mode: "always" },
  { file: "hotfix-service-role.sql", mode: "always" },
  { file: "app-updates.sql", mode: "always" },
];

const say = (m) => console.log(m);
const ok = (m) => console.log("  ✓ " + m);
const fail = (m) => { console.error("\n✗ " + m); process.exit(1); };

// ---- konfigurasi (env > file ~/.sakukasir-supabase.env > tanya) ----
function readCfg() {
  const o = {};
  if (fs.existsSync(CFG)) for (const l of fs.readFileSync(CFG, "utf8").split("\n")) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m) o[m[1]] = m[2]; }
  return o;
}
async function getConfig() {
  const f = readCfg();
  let token = process.env.SUPABASE_ACCESS_TOKEN || f.SUPABASE_ACCESS_TOKEN || "";
  let ref = process.env.SUPABASE_PROJECT_REF || f.SUPABASE_PROJECT_REF || "";
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || f.EXPO_PUBLIC_SUPABASE_URL || "";
  if (!ref && url) ref = (url.match(/https?:\/\/([a-z0-9]+)\.supabase\.co/i) || [])[1] || "";
  if (DRY) return { token: token || "(dry)", ref: ref || "(dry)" };
  let asked = false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (!token) { say("\nButuh Access Token Supabase (awalan sbp_). Buat di: https://supabase.com/dashboard/account/tokens"); token = (await rl.question("Tempel token: ")).trim(); asked = true; }
  if (!ref) { const v = (await rl.question("Alamat proyek (https://xxxx.supabase.co) atau Project Ref: ")).trim(); ref = (v.match(/https?:\/\/([a-z0-9]+)\.supabase\.co/i) || [, v])[1]; asked = true; }
  if (asked) {
    const save = (await rl.question("Simpan di HP ini agar tidak perlu diisi lagi? (y/N): ")).trim().toLowerCase();
    if (save === "y") { fs.writeFileSync(CFG, `SUPABASE_ACCESS_TOKEN=${token}\nSUPABASE_PROJECT_REF=${ref}\n`, { mode: 0o600 }); ok("Disimpan di " + CFG); }
  }
  rl.close();
  if (!/^sbp_/.test(token)) fail("Token tidak valid (harus diawali sbp_).");
  if (!/^[a-z0-9]{15,25}$/.test(ref)) fail("Project Ref tidak valid.");
  return { token, ref };
}

// ---- API ----
let TOKEN = "", REF = "";
async function api(method, p, body, extra = {}) {
  const res = await fetch(API + p, {
    method,
    headers: { Authorization: "Bearer " + TOKEN, ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...extra },
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) { const e = new Error((json && (json.message || json.error)) || text || res.statusText); e.status = res.status; throw e; }
  return json;
}
const sql = (q) => api("POST", `/projects/${REF}/database/query`, { query: q });
const esc = (s) => s.replace(/'/g, "''");

async function runSqlFile(name) {
  const p = path.join(sbDir, name);
  if (!fs.existsSync(p)) fail("File tidak ditemukan: supabase/" + name);
  await sql(fs.readFileSync(p, "utf8"));
}

// ---- Edge Function ----
async function deployFunction(slug) {
  const dir = path.join(sbDir, "functions", slug);
  const code = fs.readFileSync(path.join(dir, "index.ts"), "utf8");
  try {
    const form = new FormData();
    form.append("metadata", JSON.stringify({ entrypoint_path: "index.ts", name: slug, verify_jwt: true }));
    form.append("file", new Blob([code], { type: "application/typescript" }), "index.ts");
    await api("POST", `/projects/${REF}/functions/deploy?slug=${encodeURIComponent(slug)}`, form);
    return "deploy";
  } catch (e1) {
    say(`    (deploy baru gagal: ${e1.message}; mencoba cara lama)`);
    let exists = true;
    try { await api("GET", `/projects/${REF}/functions/${slug}`); } catch (e) { if (e.status === 404) exists = false; else throw e; }
    const body = { slug, name: slug, verify_jwt: true, body: code };
    if (exists) await api("PATCH", `/projects/${REF}/functions/${slug}`, body);
    else await api("POST", `/projects/${REF}/functions`, body);
    return "cara lama";
  }
}

// ---- utama ----
say("SakuKasir · pasang Supabase otomatis" + (DRY ? "  [DRY-RUN: tidak ada yang dikirim]" : ""));
const cfg = await getConfig(); TOKEN = cfg.token; REF = cfg.ref;

const fnDir = path.join(sbDir, "functions");
const functions = fs.existsSync(fnDir) ? fs.readdirSync(fnDir).filter((d) => fs.existsSync(path.join(fnDir, d, "index.ts"))) : [];

if (DRY) {
  say("\nLangkah yang akan dijalankan:");
  for (const s of SQL_STEPS) say(`  - SQL ${s.file} (${s.mode === "once" ? "sekali" : "selalu"}) ${fs.existsSync(path.join(sbDir, s.file)) ? "" : "  <-- FILE TIDAK ADA"}`);
  for (const f of functions) say(`  - Edge Function ${f} (supabase/functions/${f}/index.ts, ${fs.statSync(path.join(fnDir, f, "index.ts")).size} byte)`);
  process.exit(0);
}

say("\n1. Memeriksa proyek…");
try { const pr = await api("GET", `/projects/${REF}`); ok(`${pr.name} (${pr.status || "ok"})`); }
catch (e) { fail(e.status === 401 || e.status === 403 ? "Token ditolak. Buat token baru dan pastikan akunnya pemilik proyek." : e.status === 404 ? "Proyek tidak ditemukan. Periksa Project Ref." : "Gagal terhubung: " + e.message); }

say("\n2. Database & izin…");
await sql(`create table if not exists public.sk_deploy_history (name text primary key, applied_at timestamptz not null default now());
alter table public.sk_deploy_history enable row level security;`);
const done = new Set((await sql("select name from public.sk_deploy_history")).map((r) => r.name));
for (const s of SQL_STEPS) {
  if (s.mode === "once" && done.has(s.file)) { ok(`${s.file} — sudah terpasang sebelumnya, dilewati`); continue; }
  if (s.baselineCheck) {
    const [r] = await sql(s.baselineCheck);
    if (r && r.ok) { await sql(`insert into public.sk_deploy_history(name) values ('${esc(s.file)}') on conflict do nothing`); ok(`${s.file} — skema sudah ada di database, dicatat sebagai terpasang`); continue; }
  }
  try { await runSqlFile(s.file); }
  catch (e) { fail(`supabase/${s.file} gagal: ${e.message}`); }
  if (s.mode === "once") await sql(`insert into public.sk_deploy_history(name) values ('${esc(s.file)}') on conflict do nothing`);
  ok(`${s.file} — berhasil`);
}

say("\n3. Edge Function…");
if (!functions.length) say("  (tidak ada)");
for (const f of functions) {
  try { const how = await deployFunction(f); ok(`${f} — terpasang (${how})`); }
  catch (e) { fail(`Deploy ${f} gagal: ${e.message}`); }
}

say("\n4. Verifikasi…");
try {
  const list = await api("GET", `/projects/${REF}/functions`);
  for (const f of list || []) ok(`function ${f.slug}: ${f.status}, versi ${f.version}`);
  const [chk] = await sql(`select has_table_privilege('authenticated','public.profiles','select') as authenticated_baca_profiles,
    has_table_privilege('service_role','public.profiles','select') as service_role_baca_profiles,
    exists(select 1 from storage.buckets where id='app-updates' and public) as bucket_pembaruan`);
  for (const [k, v] of Object.entries(chk)) (v ? ok : (m) => console.log("  ✗ " + m))(`${k.replace(/_/g, " ")}: ${v ? "ya" : "TIDAK"}`);
} catch (e) { say("  (verifikasi dilewati: " + e.message + ")"); }

if (args.has("--keys")) {
  say("\n5. Kunci untuk Codemagic (RAHASIA — jangan dibagikan):");
  const keys = await api("GET", `/projects/${REF}/api-keys`);
  const sr = (keys || []).find((k) => k.name === "service_role");
  say(sr ? "  SUPABASE_SERVICE_ROLE_KEY = " + sr.api_key : "  (service_role tidak ditemukan)");
}
say("\nSelesai.");
