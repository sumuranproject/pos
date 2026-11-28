-- Perbaikan: "permission denied for table profiles"
-- Jalankan sekali di Supabase > SQL Editor. Aman dijalankan ulang.
-- Keamanan data tetap dijaga oleh RLS/policy yang sudah ada.

grant usage on schema public to authenticated;

-- Tabel utama (business_secrets sengaja TIDAK diberi akses; hanya lewat fungsi)
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on
  public.businesses, public.settings, public.outlets, public.categories,
  public.products, public.transactions, public.expenses, public.shifts,
  public.audit_log, public.notifications
to authenticated;

-- Fungsi bantu yang dipakai policy
grant execute on function public.current_business() to authenticated;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.current_username() to authenticated;
