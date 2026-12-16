-- Factory Attendance — 공장휴무 (factory-closed) shift slot
-- Paste into Supabase SQL Editor after prior migrations.
-- Run this file first, then 20251216000014_factory_closed_clock_block.sql.
--
-- Adds enum value `closed` on shift_assignments.slot.
-- Existing admin/master write policy already covers saving this slot
-- (`shift_assignments_write_admin`). No new RLS policy is required.

alter type public.shift_slot add value if not exists 'closed';

comment on type public.shift_slot is
  'day = 주간, night = 야간, off = 휴일 (one crew off), closed = 공장휴무 (factory closed).';
