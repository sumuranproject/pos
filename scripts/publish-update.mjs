// Dijalankan di Codemagic SETELAH build: unggah APK + update.json ke Supabase Storage (bucket publik "app-updates"),
// supaya aplikasi yang terpasang bisa memperbarui diri. Dilewati (tidak menggagalkan build) bila env belum diisi.
import fs from "node:fs";
import path from "node:path";

const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.log("publish-update: SUPABASE_SERVICE_ROLE_KEY belum diatur, unggah dilewati."); process.exit(0); }

function findApk(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { const r = findApk(p); if (r) return r; }
    else if (f.name.endsWith(".apk") && /release/i.test(p)) return p;
  }
  return null;
}
const apk = findApk("android/app/build/outputs/apk");
if (!apk) { console.log("publish-update: APK release tidak ditemukan, dilewati."); process.exit(0); }

const app = JSON.parse(fs.readFileSync("app.json", "utf8")).expo;
const bucket = "app-updates";
const put = async (name, body, type) => {
  const res = await fetch(`${url}/storage/v1/object/${bucket}/${name}`, {
    method: "POST", body,
    headers: { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": type, "x-upsert": "true", "Cache-Control": "no-cache" },
  });
  if (!res.ok) throw new Error(`Unggah ${name} gagal: ${res.status} ${await res.text()}`);
};

try {
  const buf = fs.readFileSync(apk);
  await put("sakukasir.apk", buf, "application/vnd.android.package-archive");
  const meta = {
    versionCode: Number(process.env.BUILD_NUMBER) || 0,
    versionName: app.version,
    apkUrl: `${url}/storage/v1/object/public/${bucket}/sakukasir.apk`,
    sizeMB: Math.round(buf.length / 1048576 * 10) / 10,
    date: new Date().toISOString(),
    notes: process.env.UPDATE_NOTES || "Perbaikan dan peningkatan.",
  };
  await put("update.json", JSON.stringify(meta), "application/json");
  console.log("publish-update: terunggah", meta);
} catch (e) {
  // jangan gagalkan build hanya karena unggah gagal
  console.warn("publish-update: " + e.message);
}
