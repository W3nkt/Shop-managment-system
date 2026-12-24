-- Two more kinds of gadget: a protector for the back of the phone, and a
-- protector for the camera lens.
alter table gadgets drop constraint gadgets_category_check;
alter table gadgets add constraint gadgets_category_check check (category in (
  'screen_protector', 'back_protector', 'camera_lens', 'case', 'charger', 'cable', 'audio', 'power_bank', 'other'
));
