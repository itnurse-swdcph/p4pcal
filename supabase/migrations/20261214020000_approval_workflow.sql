-- Shared unit PIN submissions do not map to individual auth accounts; keep reviewer feedback on each submission.
alter table public.p4p_month_submissions alter column submitted_by drop not null;
alter table public.p4p_month_submissions add column if not exists review_note text;
