// Pembaruan dari dalam aplikasi (Android): cek update.json di Supabase Storage, unduh APK, lalu buka installer.
// File di-upload otomatis oleh Codemagic (scripts/publish-update.mjs) setiap build sukses.
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

const BASE = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '') + '/storage/v1/object/public/app-updates';
export const UPDATE_SUPPORTED = Platform.OS === 'android';

export const currentVersion = () => ({
  name: Application.nativeApplicationVersion || '-',
  code: Number(Application.nativeBuildVersion) || 0,
});

/** Mengembalikan { hasUpdate, name, code, notes, apkUrl, sizeMB, date } atau melempar Error berpesan jelas. */
export async function checkForUpdate() {
  if (!UPDATE_SUPPORTED) throw new Error('Pembaruan dari aplikasi hanya tersedia di Android.');
  if (!process.env.EXPO_PUBLIC_SUPABASE_URL) throw new Error('Alamat server belum diatur.');
  let res;
  try { res = await fetch(BASE + '/update.json?t=' + Date.now(), { headers: { 'Cache-Control': 'no-cache' } }); }
  catch { throw new Error('Tidak bisa terhubung. Periksa koneksi internet.'); }
  if (res.status === 404 || res.status === 400) throw new Error('Belum ada versi yang dipublikasikan.');
  if (!res.ok) throw new Error('Gagal memeriksa pembaruan (' + res.status + ').');
  const j = await res.json();
  const code = Number(j.versionCode) || 0;
  return {
    hasUpdate: code > currentVersion().code,
    name: j.versionName || String(code), code,
    notes: j.notes || '', apkUrl: j.apkUrl || BASE + '/sakukasir.apk',
    sizeMB: j.sizeMB || null, date: j.date || null,
  };
}

/** Unduh APK lalu buka layar instalasi Android. onProgress(0..1). */
export async function downloadAndInstall(info, onProgress) {
  const uri = FileSystem.cacheDirectory + 'sakukasir-update.apk';
  try { await FileSystem.deleteAsync(uri, { idempotent: true }); } catch { /* abaikan */ }
  const task = FileSystem.createDownloadResumable(info.apkUrl + '?v=' + info.code, uri, {}, (p) => {
    if (p.totalBytesExpectedToWrite > 0 && onProgress) onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
  });
  const out = await task.downloadAsync();
  if (!out || (out.status && out.status >= 400)) throw new Error('Gagal mengunduh APK' + (out?.status ? ' (' + out.status + ')' : '') + '.');
  const content = await FileSystem.getContentUriAsync(out.uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: content, flags: 1, type: 'application/vnd.android.package-archive',
  });
}
