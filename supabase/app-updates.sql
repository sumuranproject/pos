-- Bucket publik untuk file pembaruan aplikasi (APK + update.json). Jalankan sekali di Supabase > SQL Editor.
insert into storage.buckets (id, name, public, file_size_limit)
values ('app-updates', 'app-updates', true, 104857600)
on conflict (id) do update set public = true;
