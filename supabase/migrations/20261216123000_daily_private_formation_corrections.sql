-- These PDFs are staff references, never published documents or applicant evidence.
create unique index if not exists daily_formations_org_id_for_corrections_idx
  on public.daily_formations (organisation_id, id);

create table public.daily_private_formation_corrections (
  organisation_id uuid not null,
  formation_id uuid not null,
  kind text not null check (kind in ('positioning', 'final_assessment')),
  pdf bytea not null check (
    octet_length(pdf) between 8 and 2097152
    and substring(pdf from 1 for 5) = decode('255044462d', 'hex')
  ),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (organisation_id, formation_id, kind),
  foreign key (organisation_id, formation_id)
    references public.daily_formations (organisation_id, id) on delete restrict
);

alter table public.daily_private_formation_corrections enable row level security;
revoke all on table public.daily_private_formation_corrections from public, anon, authenticated;
grant select, insert, update on table public.daily_private_formation_corrections to service_role;
comment on table public.daily_private_formation_corrections is
  'Private assessment reference PDFs. Read/write only through authorized staff server route. Never shared with learners or employers.';
