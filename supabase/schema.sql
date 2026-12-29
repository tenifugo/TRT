-- =====================================================================
-- Schema do sistema TRT Questões no Supabase (PostgreSQL)
-- Como usar:
--   1) Acesse https://supabase.com/dashboard -> seu projeto -> SQL Editor
--   2) Cole TODO este conteúdo e clique em "Run"
--   3) Pode rodar mais de uma vez sem erro (script idempotente)
-- =====================================================================

create table if not exists public.answers (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id text not null,
  selected text not null,
  correct boolean not null,
  answered_at timestamptz not null default now(),
  materia text not null default '',
  assunto text not null default ''
);

create index if not exists idx_answers_user_date
  on public.answers (user_id, answered_at desc);

alter table public.answers enable row level security;

drop policy if exists "answers_select_own" on public.answers;
create policy "answers_select_own" on public.answers
  for select using (auth.uid() = user_id);

drop policy if exists "answers_insert_own" on public.answers;
create policy "answers_insert_own" on public.answers
  for insert with check (auth.uid() = user_id);

drop policy if exists "answers_delete_own" on public.answers;
create policy "answers_delete_own" on public.answers
  for delete using (auth.uid() = user_id);


create table if not exists public.custom_questions (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  primary key (user_id, id)
);

create index if not exists idx_custom_questions_user
  on public.custom_questions (user_id);

alter table public.custom_questions enable row level security;

drop policy if exists "custom_questions_select_own" on public.custom_questions;
create policy "custom_questions_select_own" on public.custom_questions
  for select using (auth.uid() = user_id);

drop policy if exists "custom_questions_insert_own" on public.custom_questions;
create policy "custom_questions_insert_own" on public.custom_questions
  for insert with check (auth.uid() = user_id);

drop policy if exists "custom_questions_update_own" on public.custom_questions;
create policy "custom_questions_update_own" on public.custom_questions
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "custom_questions_delete_own" on public.custom_questions;
create policy "custom_questions_delete_own" on public.custom_questions
  for delete using (auth.uid() = user_id);
