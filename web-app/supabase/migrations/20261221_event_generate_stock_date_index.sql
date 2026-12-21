-- Daily report: Stock In for a date range is found by the stock date inside final_output.
-- Without an index on it, every report read every Stock In record of the section in full
-- (~0.4 s idle, several seconds under load, then "statement timeout" errors in the app).
-- Re-runnable.
create index if not exists idx_event_generate_section_mode_stock_date
  on public.event_generate (section, stock_mode, (final_output ->> 'stock_date'));
