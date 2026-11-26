-- Preserve invoice details separately from advance/payment amounts.
ALTER TABLE public.repair_advance
  ADD COLUMN IF NOT EXISTS type_of_bill text,
  ADD COLUMN IF NOT EXISTS total_bill_amount numeric;
