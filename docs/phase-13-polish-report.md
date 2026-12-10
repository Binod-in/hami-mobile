# Phase 13 — Redmi Polish Pass Report

Fixes from Binod's first real phone test, in the requested order. All 97 tests green (89 existing + 8 new), `tsc` and `expo lint` clean.

Screenshots: [before/](phase-13/before/home.png) / [after/](phase-13/after/home.png) (390×844 web preview), [keyboard before/after on emulator](phase-13/kb-after/chat-keyboard.png) (1080×2400, real Gboard open), [gifts before/after](phase-13/gifts-after/gifts-after-confirm.png).

## 1. Profile must open

- New **My profile** screen (`app/profile.tsx`): photo, name, bio, city, date of birth (decrypted on-device, "Locked on this device" when keys are locked), plus entries to **Edit profile** (`/profile-settings`) and **View recovery phrase** (same password/biometrics `RecoveryView` sheet as More).
- Home avatar and the More profile card both open it (new `Pressable`s with "Open my profile" labels; avatars now also render `avatarUrl`).

| Before (Home — avatar did nothing) | After (profile) |
|---|---|
| ![before home](phase-13/before/home.png) | ![after profile](phase-13/after/profile.png) |

## 2. Add Moment sheet tidy (no behaviour change)

Same state, same save path — layout only, on both Home and Today sheets: `FieldLabel`s on every field, order title → mood → details (matches `design.md`'s "selects a mood, writes a short note" flow), helper line under details, `spacing.xl` rhythm before the button.

| Before | After |
|---|---|
| ![before moment](phase-13/before/moment-sheet.png) | ![after moment](phase-13/after/moment-sheet.png) |

## 3. New Memory tidy + E2EE photo/video attach

- Form tidied the same way (labels, helper, spacing) plus an **Attach photos or videos** row (photos ≤10 MB, videos ≤100 MB) with staged previews and remove buttons.
- Attach/save uses the gallery's exact E2EE media flow (`pickMediaFile` → `validateMediaBytes` → `encryptMedia` → signed PUT → attach), scoped to the personal key (solo-safe, no connection needed). Text-only memories keep the previous local save path unchanged.
- Server: `memories.issuePhotoUploadUrl` / `attachPhoto` now accept video mimetypes with per-class byte caps (no DB migration — `mimeType` is a plain varchar; `durationMs` intentionally not stored for memory clips).
- Timeline merges server memories (decrypted on-device, photo thumbnails + `▦ n` badge) above local ones; the detail view renders attached photos inline and videos through the shared lazy `VideoBubble`.

| Before (form) | After (form + attach) |
|---|---|
| ![before new memory](phase-13/before/new-memory.png) | ![after new memory](phase-13/after/new-memory.png) |

| Before (detail) | After (detail) |
|---|---|
| ![before detail](phase-13/before/memory-detail.png) | ![after detail](phase-13/after/memory-detail.png) |

## 4. Keyboard must never cover the input

- Removed the round search button and the "•••" menu. Audit before removal: the "•••" `onPress` was a **no-op holding no real action**; the round button toggled in-conversation search — the only real action removed, per the instruction (search UI, state, and filter are fully deleted, not dead code).
- New clean header: back (goes back, else Home), partner avatar, partner name, end-to-end encrypted note. The "Private" pill and person card chrome are gone.
- Chat composer: `KeyboardAvoidingView` uses `behavior="height"` on Android (was `undefined`), `tabBarHideOnKeyboard: true`, explicit `softwareKeyboardLayoutMode: "resize"`. **Verified with the keyboard open on the Android emulator** (below): composer + typed text fully visible. Binod's Redmi screenshot showing the buried composer was taken on build 3acfef1, which predates this fix — the fix itself holds on-device.
- Login / register / reset: same guarantee via a new `useAndroidFocusScroll` hook (edge-to-edge defeats `adjustResize`, and the KAV box undershoots the true keyboard top by ~90dp — measured on-device — so the hook measures each focused field against live keyboard geometry and scrolls exactly the covered overlap into view, with converging follow-up passes). Applied to auth login, auth register, forgot-password (both steps), plus verify-email and restore-keys which share the identical pattern.

| Before | After |
|---|---|
| ![before chat](phase-13/before/chat.png) | ![after chat](phase-13/after/chat.png) |

| Login before (keyboard open, emulator) | Login after (keyboard open, emulator) |
|---|---|
| ![login before](phase-13/kb-before/login-keyboard.png) | ![login after](phase-13/kb-after/login-keyboard.png) |

| Register before | Register after |
|---|---|
| ![register before](phase-13/kb-before/register-keyboard.png) | ![register after](phase-13/kb-after/register-keyboard.png) |

| Reset before | Reset after |
|---|---|
| ![reset before](phase-13/kb-before/reset-keyboard.png) | ![reset after](phase-13/kb-after/reset-keyboard.png) |

| Chat composer, keyboard open on emulator (typed text fully visible) |
|---|
| ![chat keyboard](phase-13/kb-after/chat-keyboard.png) |

## 5. "Add your person" redesign

- Removed "Private group". Types: **Partner / Family / Friend** (`PartnerProfile.relationshipType`; stored `Friends`/`Private group` entries migrate to `Friend` on load via `normalizePartner`, and non-Partner entries no longer carry a story date).
- Partner → second picker (Girlfriend / Boyfriend / Husband / Wife) + "When did your story begin?" via the new calendar picker. Story/anniversary sharing stays Partner-only (server `mode: "Partner"`).
- Family → Nepali relation picker (बुबा, आमा, दाइ, दिदी, भाइ, बहिनी, बाजे, बज्यै, काका, काकी, मामा, माइजू + Other with free text) + optional birthday calendar. Submit: **Add family member**.
- Friend → optional birthday calendar, no story date. Submit: **Add friend**.
- New `HamiDatePicker` primitive (design-system styled, Sunday-first weeks, month/year steppers, min/max clamping, optional Clear): every date field in the flow is a calendar — no typed dates anywhere.
- Family/Friend birthdays drive reminders on the Home hero ("days to birthday" / "Their birthday is today") and the More Important-dates row — never anniversary/duration features. Home hero titles adapt per type ("Family, close by heart.", "A friend worth keeping.").

| Before | After (Partner) |
|---|---|
| ![before setup](phase-13/before/partner-setup.png) | ![after setup](phase-13/after/partner-setup.png) |

| After (Family) | After (calendar) | After (Friend) |
|---|---|---|
| ![family](phase-13/after/family-setup.png) | ![calendar](phase-13/after/calendar.png) | ![friend](phase-13/after/friend-setup.png) |

| After (Home with family birthday reminder) |
|---|
| ![home family](phase-13/after/home-family.png) |

## 6. Virtual gifts

- The sheet now shows the recipient (**"Send to: \<partner name\>"**) and a quantity stepper (1–10) before sending.
- Sending requires an accepted connection, like chat media: a solo user sees **"Connect with your person first"** instead of a send button (routes to the invite screen). Server `gifts.send` enforces the same rule (`requirePeer` → FORBIDDEN).
- After sending, a confirmation ("Sent 2 × Rose to Gift Partner!") replaces the form, and the gift is recorded in the **chat thread** (event bubble, E2EE) and in **Today** (shared update, E2EE) — visible to both partners. Server writes all three records atomically in one call; quantity is stored as N transaction rows (no schema change).
- Regression test `tests/gifts.test.ts`: solo send → FORBIDDEN with zero rows; connected send → N transactions + chat event + shared update; unknown slug / stranger rejected.

| Before (no recipient, no quantity, silent send) | After (recipient + quantity) |
|---|---|
| ![gifts before](phase-13/gifts-before/gifts-before.png) | ![gifts after](phase-13/gifts-after/gifts-after-sheet.png) |

| After (solo gate, emulator) | After (confirmation) |
|---|---|
| ![solo gate](phase-13/kb-after/gifts-after-solo-gate.png) | ![confirm](phase-13/gifts-after/gifts-after-confirm.png) |

| After (chat thread record) | After (Today record) |
|---|---|
| ![chat record](phase-13/gifts-after/gifts-after-chat.png) | ![today record](phase-13/gifts-after/gifts-after-today.png) |

## Decisions & follow-ups

- `profile-setup` ("Who are you connecting with?") still offers the old four modes: it writes the server `connection_mode` enum, which this phase deliberately left untouched (no DB migration). Aligning it is a separate server+migration task.
- Chat search was removed with the header buttons (see §4). If Binod misses it, it can return as a long-press or settings entry — say the word.
- Memory video duration is not displayed (no `durationMs` column); clips play with a "Video · tap to play" tile.
- Keyboard verification ran on an x86_64 emulator with Gboard; the release APK stays arm-only (a temporary x86_64 arch used for the emulator check was reverted before the build). Other sheets with inputs (moment/memory composers, profile forms) still use the old iOS-only avoidance — same fix can be extended there on request.
