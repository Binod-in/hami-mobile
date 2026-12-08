# Phase 8 — Full UI Redesign Pass

Date: 2026-12-08. Branch: `main`. Scope: design only — no behaviour, navigation, data, or E2EE changes.

## 0. Screenshots — honest status

**No screenshots are attached to this report.** This environment has no Android
emulator, no attached device (`adb devices` returns an empty list), and no
browser automation, so I could not capture genuine before/after shots. I did
not fabricate any: AI-generated mock images would misrepresent the real app.

To approve screen by screen, Binod can capture both sides in ~15 minutes:

```powershell
cd Documents\GitHub\hami-mobile
git stash -q            # before shots on the old UI
pnpm dev:metro          # screenshot each screen on the Redmi 12 5G via Expo Go
git stash pop -q        # after shots on the new UI
pnpm dev:metro
```

Or compare any screen with `git diff main -- app/<screen>.tsx`. Every visual
change in this phase is confined to styles, shared primitives, and the new
token module (see §5); §1 lists exactly where to look per screen.

## 1. Audit (before state, measured from code)

Global findings across all screens:

- **~45 distinct hardcoded hex colours** spread over 14 screen files (e.g. Home
  alone used 21). Most are fixed light-mode values that do not adapt to dark
  mode: `#F4E1E4`, `#F5E1E5`, `#F5E4E5`, `#EED8DC`, `#F2E6E6`, `#F7E2E2`,
  `#EAE5F4`, `#F5E8D7`, `#E3EDF2`, `#E9E0E1`, `#EEE9F3`, `#F4EBD8`.
- **Type scale chaos**: body/meta text at 9, 10, 11, 12, 13, 14, 15px with no
  system; screen titles at 25/27/28/29/30/31/32px; eyebrows at 9/10/11px.
- **Tap targets below 44px**: `IconButton` 40px (every back/close/action icon),
  mode/chip pills ~32px, mode-switch segments ~36px, photo buttons ~34px.
- **Contrast failures** (measured): chat timestamp `#EBC5CD` on my-bubble
  3.17:1; white on dark primary `#E87891` 2.68:1 (every dark-mode button and
  chat bubble); primary text on selected-chip pink 4.04:1; muted on peach/
  lavender tints 3.79–3.84:1.
- **Missing icons on Android**: `chevron.left` (every back button),
  `trash.fill`, `pencil`, `link`, `rectangle.portrait.and.arrow.right` had no
  Material mapping, so they rendered nothing on the Redmi.
- **Inconsistent chrome**: screens alternate `px-5`/`px-6`, `pt-4`/`pt-5`/`pt-6`;
  5+ hand-rolled button styles, 15+ hand-rolled input styles, 3 row styles.
- **No shadows anywhere**; cards rely on hairline borders only.
- **Sheets**: no height cap, no scroll, no safe-area padding, no keyboard
  handling — long panels (More → privacy) clip on small screens.
- **Fragile %-width grids**: `48.3%`, `31.5%`, `31%` + fixed gaps overflow at
  360dp widths (Today mood grid overflows by ~1px today).
- **Empty/loading states**: Memories and Today have none (lists start empty on
  first run); Gallery/connection empty states are unstyled text; Chat's is
  ad-hoc; only two spinners exist, unlabelled.

Per-screen notes (all fixed in §5 unless flagged in §6):

| Screen | Concrete problems found |
|---|---|
| Auth | px-6 vs px-5 elsewhere; 36px mode segments; 15 local styles; provider glyph uses fixed rose; no `keyboardShouldPersistTaps` |
| Onboarding | Fixed 260px art + 38px title clip on short screens; 13px skip with no hit area; login link < 44px |
| Profile setup | 32px mode chips; own input/label/error styles; no keyboard avoidance |
| Partner setup | Same as profile setup; own chip/photo-button styles; ad-hoc `BackHeader` sizes |
| Home | 21 hardcoded hexes; greeting 25px; hero arrow 38px; memory/quote cards fixed light colours; 9–11px meta; `48.3%` quick grid |
| Today | Status card fixed `#F2E6E6` with muted text on tint; mood tag tone-on-tone text; add button < 44px; `31.5%` mood grid overflows; no empty state |
| Chat | Timestamp/read receipts 3.17:1; white text unreadable on dark-mode bubbles (2.68:1); search bar 48px too short for 44px icon; ad-hoc empty state; peer avatar wrapped in stray fragment |
| Memories | "On this day" label rose-on-plum 3.2:1; fixed dark hexes; 9–10px meta; fixed 69px glyph sheet; no empty state |
| More hub | Own `FeatureRow`; profile card fixed hexes; 9–10px type; panels each redefine inputs; gift grid `31.5%`; delete uses primary-styled button for a destructive action |
| Dates panel | Fixed light icon wells; 11px meta |
| Letters panel | Own input/area styles; 12px helper ok |
| Gifts panel | Own gift cards; selected pink unreadable pairing; small gift names |
| Gallery | Unstyled empty text; composer fixed peach hexes; photo placeholder fixed light; no keyboard avoidance; caption 12/10px |
| Dates/Settings (privacy) | Own setting rows/account actions; logout primary-styled; delete link < 44px; long panel clips (no sheet scroll) |
| Invite/Connect/Connection settings | Fixed plum hexes; ad-hoc sizes (29/31px titles); own secondary/skip styles; invite input has no keyboard avoidance |
| Verify/Forgot/Restore/Recovery | px-6; own input/label/error/cancel styles; recovery word chips `31%`; checkbox 22px; unlabelled spinner; continue allowed full-tap when unacknowledged (kept as-is, behaviour) |

## 2. Design system (new single source of truth)

Warm-keepsake direction, one accent (`primary` rose). New base files:

- `theme.config.js` (+ `.d.ts`): added `lavender` `#ECE5F3`/`#362D40` and
  `peach` `#F8E2D8`/`#4A302D` (from `design.md`, were missing), `soft`
  `#F6E3E6`/`#3A2830` (selected states, icon wells, tinted cards), `onPrimary`
  `#FFF9F7`/`#3A1520` (readable text on primary fills in both schemes).
- `lib/design-tokens.ts` (new): 4-based spacing scale (gutter 20), radii,
  44px tap minimum / 52px controls, type scale (body ≥ 12, 11 reserved for bold
  eyebrows/labels), fixed deep-plum surfaces (contrast-verified 6–9:1, same in
  both schemes), gentle card/sheet shadows, `readableOn()` helper.
- `components/hami-primitives.tsx` (Phase 4 primitives, extended):
  `Surface` (now shadowed), 44px `IconButton`, `SectionHeading` (12px hitSlop),
  `Pill` (auto-readable text), `PrimaryButton` (+ `secondary`/`destructive`
  variants, `disabled`), new `TextButton`, `HamiInput`, `HamiTextArea` (focus
  rings, forward all props), `FieldLabel`, `FormError`, `ActionRow`,
  `EmptyState`, `LoadingState`. `BottomSheet` now caps height, scrolls,
  pads for the safe area, and avoids the keyboard on iOS. All existing exports
  keep their props.
- `components/ui/icon-symbol.tsx`: added the 5 missing Material mappings
  (`chevron.left`, `trash.fill`, `pencil`, `link`,
  `rectangle.portrait.and.arrow.right`).

Hard rules applied everywhere: no muted text on tinted backgrounds (fails
contrast — use foreground); no type below 11px and 11px only for bold
labels/eyebrows; no tap target below 44px (or 12px hitSlop where the visual
must stay small); no fixed light hexes outside the token module (remaining
literals are brand colours, slide art, data tones, and the token definitions).

## 3. What changed per screen (approval checklist)

Behaviour, copy, navigation targets, and data/E2EE calls are byte-identical
(verified: router-target and data-call inventories match before/after).

- [ ] **Auth** — unified gutter, 44px mode segments (ink-on-soft selected),
  shared inputs/buttons, shadowed provider cards, foreground-tone notices.
- [ ] **Onboarding** — art scales to screen height (180–260px), 34px title,
  44px skip/login targets.
- [ ] **Profile setup** — shared fields/chips (44px), keyboard avoidance.
- [ ] **Partner setup** — same field/chip system, 44px photo button.
- [ ] **Home** — plum hero via tokens, 44px hero arrow, tinted quick actions
  from theme, peach memory card, lavender quote card, 11px+ meta, shared
  composer fields.
- [ ] **Today** — soft status card, readable mood tags (foreground on tone
  tint), 44px add button, overflow-safe mood grid, new empty state.
- [ ] **Chat** — readable timestamps/receipts (`✓`/`✓✓` in `onPrimary`),
  dark-mode-safe bubbles, 52px search bar, 48px composer/send, shared empty
  state, muted disabled-send glyph.
- [ ] **Memories** — kicker labels on plum card, shared detail/composer
  sheets, new empty state, 11px+ meta.
- [ ] **More hub** — shared `ActionRow`s, plum profile card, token type.
- [ ] **Dates / Letters / Gifts panels** — shared inputs, readable labels,
  overflow-safe gift grid, 12px+ names.
- [ ] **Gallery** — shared empty states (gated + empty grid), peach composer
  via tokens, keyboard avoidance.
- [ ] **Settings (privacy/password/delete)** — shared rows, destructive
  variant for Delete, 44px delete link, scrollable sheet.
- [ ] **Invite / Connect / Connection settings** — plum tokens, shared
  inputs/buttons/rows, keyboard avoidance on invite.
- [ ] **Verify / Forgot / Restore / Recovery** — shared field/error/button
  system, labelled loading state, flexible word chips, 44px acknowledge row.
- [ ] **Tab bar / entry** — 11px tab labels, labelled app-start loading state.

## 4. Attention items (explicitly covered)

Safe areas (sheet bottom inset, unchanged screen edges, edge-to-edge safe);
keyboard (avoidance added on 5 input screens + all sheets, persist-taps on
form scrolls); Redmi-class widths (flex grids, capped art, `maxWidth` chat
images); contrast (all pairs in §1 re-verified after the change — worst
pair is now muted-on-surface 4.53:1); 44px targets (§2); consistent
`EmptyState`/`LoadingState` on every list, gate, and async view.

## 5. Files changed

`app/` (19 screens + tab layout), `components/hami-primitives.tsx`,
`components/ui/icon-symbol.tsx`, `theme.config.js` + `.d.ts`, new
`lib/design-tokens.ts`, this report. 24 files, +1459/−339.

## 6. Structural flags (needs Binod's call — not changed)

1. **Letters has no inbox list.** `design.md` promises inbox/drafts/scheduled;
   the app only composes into a count. Needs a real list UI (behaviour).
2. **"Add an important date" is a no-op**, as are Chat/Today/More "⋯" menus,
   Home notifications bell, and chat search-icon-in-search-bar. Either wire or
   remove (behaviour).
3. **Recovery "Continue" is tappable before acknowledge** (tap does nothing).
   Recommend `disabled` until acknowledged (1-line behaviour tweak).
4. **i18n**: strings are still inline, not in `lib/i18n.ts` as `design.md`
   requires. Mechanical but touches every screen — suggest its own pass.
5. **Onboarding slide art** stays light pastel in dark mode (decorative
   choice); say the word if Binod wants dark variants.

## 7. Verification

- `pnpm check` (tsc): clean.
- `pnpm lint` (expo): clean — only the pre-existing
  `MODULE_TYPELESS_PACKAGE_JSON` warning, identical on the base commit.
- `pnpm vitest run`: **52/52 pass** (8 files), same as baseline.
- Behaviour parity: router-target inventory and data/E2EE-call inventory
  diffed before/after via `git stash` — identical.
- Contrast spot-checks after: `onPrimary` on primary 4.77 (light) / 5.75
  (dark); foreground on soft/peach/lavender 12.8–13.2; plum pairs 6.1–9.4;
  destructive text 5.27/7.16 via `readableOn`.
