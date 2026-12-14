-- Support department-PIN entry records from the disbursement workflow.
-- The unit PIN flow has no per-person account identity; unit_id and staff_directory_id remain the scope.
alter table public.p4p_ineligible_fund_requests alter column request_by drop not null;
alter table public.p4p_payment_memos alter column created_by drop not null;
