-- Integrated Clinic-Based Rehabilitation Monitoring System
-- Unified PostgreSQL + Row-Level Security Schema for Supabase

create extension if not exists "pgcrypto";

-- 1. Clinics
create table if not exists public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'NeuroRecover Rehabilitation Clinic',
  created_at timestamptz not null default now()
);

insert into public.clinics (id, name)
values ('00000000-0000-4000-9000-000000000001', 'NeuroRecover Rehabilitation Clinic')
on conflict (id) do nothing;

alter table public.clinics enable row level security;

-- 2. User Profiles (Patients, Doctors, Clinic Admins)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  clinic_id uuid not null default '00000000-0000-4000-9000-000000000001' references public.clinics(id),
  patient_code text unique,
  username text unique,
  email text not null,
  full_name text not null default '',
  role text not null default 'patient' check (role in ('patient', 'doctor', 'admin')),
  age int,
  date_of_birth date,
  contact text not null default '',
  is_active boolean not null default true,
  research_consent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- 3. Doctor <-> Patient Relationships
create table if not exists public.clinician_patients (
  clinician_id uuid not null references public.profiles(id) on delete cascade,
  patient_id uuid not null references public.profiles(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (clinician_id, patient_id),
  constraint clinician_not_self check (clinician_id <> patient_id)
);

alter table public.clinician_patients enable row level security;

-- 4. Unified Rehabilitation Sessions
create table if not exists public.rehab_sessions (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  rehab_type text not null check (rehab_type in ('mouse', 'keyboard')),
  exercise_or_hand text not null,
  completion_status text not null default 'completed' check (completion_status in ('completed', 'partial')),
  recorded_at timestamptz not null default now()
);

create index if not exists idx_rehab_sessions_patient_time
  on public.rehab_sessions (patient_id, rehab_type, recorded_at asc);

alter table public.rehab_sessions enable row level security;

-- 5. Mouse Rehabilitation Results (NeuroRecover exact outputs, stored separately)
create table if not exists public.mouse_results (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.rehab_sessions(id) on delete cascade,
  patient_id uuid not null references public.profiles(id) on delete cascade,
  hand text not null check (hand in ('left', 'right')),
  mri_score double precision not null,
  delta_prev double precision not null default 0,
  day_status text not null default 'baseline',
  trend_label text not null default 'calibrating',
  slope_per_week double precision not null default 0,
  features_json jsonb not null default '{}'::jsonb,
  domain_scores_json jsonb not null default '{}'::jsonb,
  top_factors_json jsonb not null default '[]'::jsonb,
  raw_keys_json jsonb not null default '[]'::jsonb,
  recorded_at timestamptz not null default now()
);

create index if not exists idx_mouse_results_patient_hand_time
  on public.mouse_results (patient_id, hand, recorded_at asc);

alter table public.mouse_results enable row level security;

-- 6. Keyboard Rehabilitation Results (Motor_Monitor exact outputs, stored separately)
create table if not exists public.keyboard_results (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.rehab_sessions(id) on delete cascade,
  patient_id uuid not null references public.profiles(id) on delete cascade,
  exercise text not null check (exercise in ('both', 'left', 'right', 'fatigue')),
  n_keys int not null default 0,
  violations int not null default 0,
  motor_index double precision,
  status text,
  provisional boolean not null default false,
  delta_prev double precision,
  features_json jsonb not null default '{}'::jsonb,
  reasons_json jsonb not null default '[]'::jsonb,
  recorded_at timestamptz not null default now()
);

create index if not exists idx_keyboard_results_patient_ex_time
  on public.keyboard_results (patient_id, exercise, recorded_at asc);

alter table public.keyboard_results enable row level security;

-- 7. Downloadable Report Logs
create table if not exists public.rehab_reports (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  generated_by uuid not null references public.profiles(id) on delete cascade,
  summary_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.rehab_reports enable row level security;

-- 8. Authorization Helpers
create or replace function public.is_clinic_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('doctor', 'admin')
      and is_active = true
  );
$$;

create or replace function public.can_access_patient(target_patient uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() = target_patient
    or exists (
      select 1
      from public.profiles staff
      join public.profiles pat on pat.id = target_patient
      where staff.id = auth.uid()
        and staff.role in ('doctor', 'admin')
        and staff.is_active = true
        and (
          staff.clinic_id = pat.clinic_id
          or exists (
            select 1 from public.clinician_patients cp
            where cp.clinician_id = staff.id and cp.patient_id = pat.id
          )
        )
    );
$$;

-- Safe username -> email lookup for login forms (never exposes patient profiles)
create or replace function public.resolve_login_email(login_identifier text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select email
  from public.profiles
  where is_active = true
    and (
      lower(username) = lower(trim(login_identifier))
      or lower(email) = lower(trim(login_identifier))
      or lower(patient_code) = lower(trim(login_identifier))
    )
  limit 1;
$$;

-- 9. Auto-create Profile on Auth Sign Up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
  generated_code text;
begin
  requested_role := coalesce(new.raw_user_meta_data ->> 'role', 'patient');
  if requested_role not in ('patient', 'doctor', 'admin') then
    requested_role := 'patient';
  end if;

  generated_code := nullif(trim(coalesce(new.raw_user_meta_data ->> 'patient_code', '')), '');
  if generated_code is null and requested_role = 'patient' then
    generated_code := 'PAT-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  end if;

  insert into public.profiles (
    id, clinic_id, patient_code, username, email, full_name, role, age, contact, is_active
  )
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'clinic_id', '')::uuid, '00000000-0000-4000-9000-000000000001'),
    generated_code,
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), ''),
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    requested_role,
    nullif(new.raw_user_meta_data ->> 'age', '')::int,
    coalesce(new.raw_user_meta_data ->> 'contact', ''),
    true
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 10. Row-Level Security Policies
drop policy if exists "clinics_select_auth" on public.clinics;
create policy "clinics_select_auth"
  on public.clinics for select
  using (auth.uid() is not null);

drop policy if exists "profiles_select_self_or_clinic" on public.profiles;
create policy "profiles_select_self_or_clinic"
  on public.profiles for select
  using (public.can_access_patient(id));

drop policy if exists "profiles_update_self_or_staff" on public.profiles;
create policy "profiles_update_self_or_staff"
  on public.profiles for update
  using (auth.uid() = id or public.can_access_patient(id))
  with check (auth.uid() = id or public.is_clinic_staff());

drop policy if exists "cp_select_participants" on public.clinician_patients;
create policy "cp_select_participants"
  on public.clinician_patients for select
  using (auth.uid() = clinician_id or auth.uid() = patient_id or public.is_clinic_staff());

drop policy if exists "cp_manage_staff" on public.clinician_patients;
create policy "cp_manage_staff"
  on public.clinician_patients for all
  using (public.is_clinic_staff())
  with check (public.is_clinic_staff());

drop policy if exists "sessions_select" on public.rehab_sessions;
create policy "sessions_select"
  on public.rehab_sessions for select
  using (public.can_access_patient(patient_id));

drop policy if exists "sessions_insert_own" on public.rehab_sessions;
create policy "sessions_insert_own"
  on public.rehab_sessions for insert
  with check (auth.uid() = patient_id);

drop policy if exists "sessions_delete_own" on public.rehab_sessions;
create policy "sessions_delete_own"
  on public.rehab_sessions for delete
  using (auth.uid() = patient_id or public.is_clinic_staff());

drop policy if exists "mouse_select" on public.mouse_results;
create policy "mouse_select"
  on public.mouse_results for select
  using (public.can_access_patient(patient_id));

drop policy if exists "mouse_insert_own" on public.mouse_results;
create policy "mouse_insert_own"
  on public.mouse_results for insert
  with check (auth.uid() = patient_id);

drop policy if exists "mouse_delete" on public.mouse_results;
create policy "mouse_delete"
  on public.mouse_results for delete
  using (auth.uid() = patient_id or public.is_clinic_staff());

drop policy if exists "keyboard_select" on public.keyboard_results;
create policy "keyboard_select"
  on public.keyboard_results for select
  using (public.can_access_patient(patient_id));

drop policy if exists "keyboard_insert_own" on public.keyboard_results;
create policy "keyboard_insert_own"
  on public.keyboard_results for insert
  with check (auth.uid() = patient_id);

drop policy if exists "keyboard_delete" on public.keyboard_results;
create policy "keyboard_delete"
  on public.keyboard_results for delete
  using (auth.uid() = patient_id or public.is_clinic_staff());

drop policy if exists "reports_select" on public.rehab_reports;
create policy "reports_select"
  on public.rehab_reports for select
  using (public.can_access_patient(patient_id));

drop policy if exists "reports_insert" on public.rehab_reports;
create policy "reports_insert"
  on public.rehab_reports for insert
  with check (auth.uid() = generated_by and public.can_access_patient(patient_id));
