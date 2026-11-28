create table if not exists qwen_skill_recommendation_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  resume_id uuid not null references resumes(id) on delete cascade,
  analysis_id uuid references analyses(id) on delete cascade,
  model_id text not null,
  input_fingerprint char(64) not null,
  recommendations jsonb not null check (jsonb_typeof(recommendations) = 'array'),
  created_at timestamptz not null default now()
);

alter table qwen_skill_recommendation_runs
  drop constraint if exists qwen_skill_recommendation_runs_owner_id_resume_id_input_fingerprint_key;

create index if not exists qwen_recommendations_owner_resume_created_idx
  on qwen_skill_recommendation_runs (owner_id, resume_id, created_at desc);

create table if not exists qwen_skill_learning_list (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  resume_id uuid not null references resumes(id) on delete cascade,
  skill_id text not null check (skill_id ~ '^[a-z0-9][a-z0-9-]{0,119}$'),
  skill_name text not null,
  status text not null check (status in ('interested', 'learning', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, resume_id, skill_id)
);

create index if not exists qwen_skill_learning_list_owner_resume_idx
  on qwen_skill_learning_list (owner_id, resume_id, updated_at desc);

alter table qwen_skill_recommendation_runs enable row level security;
alter table qwen_skill_learning_list enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where policyname = 'qwen_recommendations_select_own' and tablename = 'qwen_skill_recommendation_runs') then
    create policy qwen_recommendations_select_own on qwen_skill_recommendation_runs for select to authenticated using (owner_id = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'qwen_recommendations_insert_own' and tablename = 'qwen_skill_recommendation_runs') then
    create policy qwen_recommendations_insert_own on qwen_skill_recommendation_runs for insert to authenticated with check (
      owner_id = auth.uid()::text
      and exists (select 1 from resumes where resumes.id = qwen_skill_recommendation_runs.resume_id and resumes.owner_id = auth.uid()::text)
      and (analysis_id is null or exists (
        select 1 from analyses where analyses.id = qwen_skill_recommendation_runs.analysis_id
          and analyses.resume_id = qwen_skill_recommendation_runs.resume_id and analyses.owner_id = auth.uid()::text
      ))
    );
  end if;
  if not exists (select 1 from pg_policies where policyname = 'qwen_recommendations_update_own' and tablename = 'qwen_skill_recommendation_runs') then
    create policy qwen_recommendations_update_own on qwen_skill_recommendation_runs for update to authenticated using (owner_id = auth.uid()::text) with check (
      owner_id = auth.uid()::text
      and exists (select 1 from resumes where resumes.id = qwen_skill_recommendation_runs.resume_id and resumes.owner_id = auth.uid()::text)
      and (analysis_id is null or exists (
        select 1 from analyses where analyses.id = qwen_skill_recommendation_runs.analysis_id
          and analyses.resume_id = qwen_skill_recommendation_runs.resume_id and analyses.owner_id = auth.uid()::text
      ))
    );
  end if;
  if not exists (select 1 from pg_policies where policyname = 'qwen_recommendations_delete_own' and tablename = 'qwen_skill_recommendation_runs') then
    create policy qwen_recommendations_delete_own on qwen_skill_recommendation_runs for delete to authenticated using (owner_id = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'qwen_learning_select_own' and tablename = 'qwen_skill_learning_list') then
    create policy qwen_learning_select_own on qwen_skill_learning_list for select to authenticated using (owner_id = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where policyname = 'qwen_learning_insert_own' and tablename = 'qwen_skill_learning_list') then
    create policy qwen_learning_insert_own on qwen_skill_learning_list for insert to authenticated with check (
      owner_id = auth.uid()::text and exists (select 1 from resumes where resumes.id = qwen_skill_learning_list.resume_id and resumes.owner_id = auth.uid()::text)
    );
  end if;
  if not exists (select 1 from pg_policies where policyname = 'qwen_learning_update_own' and tablename = 'qwen_skill_learning_list') then
    create policy qwen_learning_update_own on qwen_skill_learning_list for update to authenticated using (owner_id = auth.uid()::text) with check (
      owner_id = auth.uid()::text and exists (select 1 from resumes where resumes.id = qwen_skill_learning_list.resume_id and resumes.owner_id = auth.uid()::text)
    );
  end if;
  if not exists (select 1 from pg_policies where policyname = 'qwen_learning_delete_own' and tablename = 'qwen_skill_learning_list') then
    create policy qwen_learning_delete_own on qwen_skill_learning_list for delete to authenticated using (owner_id = auth.uid()::text);
  end if;
end $$;

grant select, insert, update, delete on qwen_skill_recommendation_runs, qwen_skill_learning_list to authenticated;
