-- One-tap reasons after the 0-10 score (owner, 7 Dec 2026): most students gave a score with no reason, so the card
-- now offers a few buttons for the score's band (lib/feedback/nps-tags.ts) above the same free-text box. The tapped
-- buttons are kept as ids; the written reason stays in `reason`.
alter table public.nps_responses add column tags text[] not null default '{}'
  check (cardinality(tags) <= 8 and array_position(tags, null) is null);
grant update (tags) on public.nps_responses to authenticated;
