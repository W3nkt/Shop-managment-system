-- The supplier's invoice number is optional on a purchase: not every
-- supplier gives one. Purchases from one supplier with no number do not
-- clash (NULLs are distinct in the unique key).
alter table purchases alter column invoice_no drop not null;
