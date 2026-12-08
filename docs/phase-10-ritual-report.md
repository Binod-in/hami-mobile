# Phase 10 — The Daily Ritual

Date: 2026-12-08. Branch: `main`. Live backend deployed (`hami-api.fly.dev`),
migration `0003_ritual.sql` applied, bank seeded (204). All 64 tests pass
(52 existing + 12 new).

## 1. Daily Question (blind reveal) — built

- Bank: `question_bank` table, 204 questions, 34 per category across
  fun/deep/future/memories/gratitude/distance, every row with English +
  Nepali text (`server/seed/questionBank.ts`, seeded live via
  `pnpm db:seed:questions`, idempotent).
- Assignment: one question per couple-day from a deterministic per-couple
  shuffle (sha256 of bank id + connection id). No repeats until the bank is
  exhausted, then wraps. Race-safe find-or-create on
  `(connection_id, day_start)`.
- E2EE: answers encrypted client-side with the connection key under a new
  `question` purpose key — same construction as chat. One answer per partner
  per question (duplicates rejected 409).
- Blind reveal enforced server-side: `ritual.today`/`history` return the
  partner's ciphertext as `null` until both partners answered (presence flag
  only). Verified by test (response contains no ciphertext) and live.
- UI: question hero card on top of Home (unanswered CTA / waiting /
  revealed pair / locked / solo teaser), answer bottom-sheet, EN⇄NE toggle
  (auto-detected, persisted), revealed pairs in Today (today + last 5).

## 2. Next-Visit Countdown — built

- Storage choice: the DATE is server-visible metadata (`couple_visits` table,
  one row per connection), the PLACE is E2EE ciphertext (new `visit` purpose
  key). Why: the date is low-sensitivity scheduling metadata the server will
  need for future reminders/sorting; the place is free personal text and
  stays unreadable to us. Either partner can set/edit (connection-gated
  upsert); past dates rejected.
- UI: big warm day-count on Home, tap to edit (date + optional place sheet);
  beside it both cities' live local times (from profile city/timezone,
  30s refresh) plus real weather via Open-Meteo (keyless). Weather, times,
  and cities each degrade to hidden when unavailable — nothing shown is
  ever guessed. Empty state is a "Set your next visit" CTA; solo users see
  no countdown card (teaser lives on the question card instead).

## 3. Fair Streak — built

- Couple-day definition (the critical rule): a couple day is a calendar-date
  LABEL, not a shared midnight. Each activity attributes fairly —
  a question answer counts toward its assignment's label; a daily update
  counts toward its author's own local date. A label completes when EACH
  partner completes it via either path. The shared "today" is the behind
  partner's today. Consequence: two partners who both do the ritual on their
  own "June 1st" always complete June 1st together — including Tokyo +
  Kathmandu straddling UTC midnight (proven by test) and dateline couples.
  A single shared UTC boundary was considered and rejected: it provably
  splits some same-local-day pairs. DST needs no special case (a 23/25h
  local day is still one label); unknown timezones fall back to UTC.
- No punishment: exactly one missed day is forgiven and bridged (`frozen`
  flag); two consecutive misses reset to the current run. No freeze
  inventory, no paid repair, ever.
- Only shared updates (connection-scoped, visible to both) count — personal
  ones stay personal. Prerequisite work: Today/Home moments migrated from
  AsyncStorage to the server `updates` router (E2EE `update` purpose key),
  with per-row author/visibility labels and locked states.
- UI: small heart pill on the question card (`♥ N`, `· frozen` when a freeze
  is bridged). Heart chosen over flame to match the keepsake language.

## 4. Tests (12 new, `tests/ritual.test.ts`)

Bank content (≥200, 6 categories, bilingual, unique); assignment
idempotence; non-repetition + wraparound on a 3-row bank; blind reveal
(withheld → revealed, ciphertext equality); duplicate-answer conflict;
2-day streak increment; Tokyo/Kathmandu UTC-midnight fairness; freeze vs
reset; mixed answer/update completion; countdown set/edit by either partner;
past-date rejection; full stranger isolation. Suite: 64/64.

## 5. Live verification (production API + real E2EE)

- API E2E (13 steps, two temp-mail accounts, Kathmandu + Tokyo): register →
  verify → profiles → identities → connect → assign → A answers → B sees
  nothing → B answers → both decrypt both → streak 1 → visit set/edit →
  shared update decrypt. All passed; ciphertext verified withheld pre-reveal
  and readable post-reveal.
- UI E2E (Playwright + Metro web, both users): unanswered hero + answer
  sheet → waiting state → reveal on Home and Today, locale toggle both ways,
  countdown edit with place, streak pill, cross-user shared update. All
  passed; all screens visually reviewed.
- Cleanup: all 20 test accounts deleted via the public delete API; live DB
  verified at 0 ritual/update/connection rows (1 remaining user is not
  test data). Bank intact at 204.

## 6. Flags / follow-ups

- The relationship hero still reads the LOCAL partner profile, so it says
  "not connected" for server-connected couples until Phase 9's invite-UI
  unification lands. Ritual features correctly use the server connection.
- Solo users get a question teaser (invite CTA), not a solo journaling mode —
  say the word if Binod wants personal daily questions too.
- `ritual.answer` rate limit is 20/hour per user; bank edits are additive
  (seed re-runnable, referenced rows RESTRICT-deleted).
