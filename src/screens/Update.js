import React, { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { commit, state, toast, useApp } from "../lib/store";
import { UPDATE_SUPPORTED, checkForUpdate, currentVersion, downloadAndInstall } from "../lib/updater";
import { Btn, Card, Muted, Page, PageHead, Section, SummaryRow, T, useC } from "../ui/kit";

/** Cek diam-diam (dipanggil sekali setelah login); hasilnya dipakai untuk lencana "Baru" di menu. */
export async function silentUpdateCheck() {
  try {
    const info = await checkForUpdate();
    state.updateInfo = info;
    commit();
    if (info.hasUpdate) toast("Pembaruan tersedia: v" + info.name + " (Kelola › Pembaruan aplikasi)");
  } catch { /* diam: tidak ada koneksi / belum ada rilis */ }
}

export function AppUpdatePage() {
  const app = useApp();
  const c = useC();
  const cur = currentVersion();
  const info = app.updateInfo;
  const [busy, setBusy] = useState("");   // "" | "check" | "download"
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(Boolean(info));

  const check = useCallback(async () => {
    setBusy("check"); setError("");
    try { state.updateInfo = await checkForUpdate(); commit(); setChecked(true); }
    catch (e) { setError(e.message); }
    setBusy("");
  }, []);
  useEffect(() => { if (!info) check(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const install = async () => {
    setBusy("download"); setProgress(0); setError("");
    try { await downloadAndInstall(info, setProgress); }
    catch (e) { setError(e.message || "Gagal memasang pembaruan."); }
    setBusy("");
  };

  return (
    <Page>
      <PageHead title="Pembaruan aplikasi" sub="Cek & pasang versi terbaru" back />
      <Card style={{ paddingVertical: 8 }}>
        <SummaryRow line label="Versi terpasang" value={cur.name} />
        <SummaryRow label="Nomor build" value={String(cur.code)} />
      </Card>

      {!UPDATE_SUPPORTED ? <Muted>Pembaruan dari aplikasi hanya tersedia di Android.</Muted> : null}

      {UPDATE_SUPPORTED && checked && info && !error ? (
        info.hasUpdate ? (
          <>
            <Section title="Versi baru tersedia" />
            <Card style={{ gap: 6 }}>
              <T weight="700" size={16}>SakuKasir v{info.name}</T>
              <Muted size={13}>Build {info.code}{info.sizeMB ? " · " + info.sizeMB + " MB" : ""}{info.date ? " · " + info.date.slice(0, 10) : ""}</Muted>
              {info.notes ? <T size={14} style={{ marginTop: 6 }}>{info.notes}</T> : null}
            </Card>
            <Btn block lg icon="download-outline" title={busy === "download" ? "Mengunduh… " + Math.round(progress * 100) + "%" : "Unduh & pasang"} loading={busy === "download"} disabled={Boolean(busy)} onPress={install} />
            <Muted size={12}>Data kamu tetap aman. Jika Android meminta izin "pasang aplikasi dari sumber ini", izinkan sekali lalu tekan Perbarui.</Muted>
          </>
        ) : (
          <Card><T weight="600" color={c.cash}>Aplikasi sudah versi terbaru</T></Card>
        )
      ) : null}

      {error ? <Card><T color={c.alert} size={14}>{error}</T></Card> : null}

      {UPDATE_SUPPORTED ? <Btn block kind="ghost" icon="refresh" title={busy === "check" ? "Memeriksa…" : "Periksa pembaruan"} loading={busy === "check"} disabled={Boolean(busy)} onPress={check} /> : null}
      <View style={{ height: 8 }} />
    </Page>
  );
}
