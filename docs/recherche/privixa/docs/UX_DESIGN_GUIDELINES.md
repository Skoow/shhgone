# Privixa — UX Design Guidelines

Status: V1.0 baseline, will tighten in V1.1 once the design system has
seen real user feedback. Treat the values below as defaults, not gospel.
If you change a token, update this file in the same PR.

## Design principles

1. **Privacy is invisible by default, visible on demand.** Encryption
   status, key fingerprints, sealed-sender indicators must be available
   but never get in the way of sending a message.
2. **Defaults should be safe.** Disappearing-message defaults, link
   previews off, address-book sync off, calls direct-only off-by-default
   for unverified contacts.
3. **No dark patterns.** No "are you sure?" double prompts on
   privacy-positive actions (delete account, wipe history). No tooltips
   that nag toward less-private settings.
4. **Accessibility first, polish second.** A button that doesn't meet
   contrast or hit-target requirements is broken, not "to-do".
5. **Localization is a feature, not a chore.** A string that doesn't fit
   in the smallest target locale is wrong.

## Brand & colour tokens

Defined in `ios/Privixa/Components/DesignTokens.swift` (TODO if not
created) and mirrored in
`android/app/src/main/res/values/colors.xml`.

| Token             | Light       | Dark        | Use |
|-------------------|-------------|-------------|-----|
| `brand/primary`   | `#0B5BD3`   | `#3A85FF`   | Primary buttons, links, send arrow |
| `brand/primaryMuted` | `#E6EFFF` | `#102B55`  | Pressed/hover state for primary |
| `brand/accent`    | `#11AA66`   | `#3DD183`   | Success, verified-contact halo |
| `surface/0`       | `#FFFFFF`   | `#0E1014`   | Screen background |
| `surface/1`       | `#F5F6F8`   | `#171A20`   | Card / list-row background |
| `surface/2`       | `#E6E8EE`   | `#212530`   | Elevated card, modal |
| `text/primary`    | `#0E1014`   | `#F5F6F8`   | Body text |
| `text/secondary`  | `#5A6376`   | `#A0A8B8`   | Captions, footnotes |
| `text/tertiary`   | `#8A93A6`   | `#6E7689`   | Disabled, placeholders |
| `danger/primary`  | `#D03A2E`   | `#FF6A5C`   | Destructive actions, warnings |
| `warning/primary` | `#C28A00`   | `#FFC74A`   | Canary stale, key change warning |
| `divider`         | `#E6E8EE`   | `#212530`   | 1 px separator |

All foreground/background pairs must meet WCAG **AA** contrast
(4.5:1 for body text, 3:1 for ≥18 pt or bold). Verified with
`scripts/check-contrast.py` (TODO if not present).

## Typography

System font — SF Pro on iOS, Roboto on Android. Never bundle a custom
font for body text (privacy: web-font requests; binary size; rendering
quirks).

| Token | Size | Weight | Line height | Use |
|-------|------|--------|-------------|-----|
| `display` | 32 | bold | 38 | Onboarding hero |
| `title1`  | 24 | semibold | 30 | Screen titles |
| `title2`  | 20 | semibold | 26 | Section headers |
| `headline` | 17 | semibold | 22 | Row primary text |
| `body`    | 17 | regular | 22 | Body, message bubble |
| `callout` | 15 | regular | 20 | Hints |
| `footnote` | 13 | regular | 18 | Captions, timestamps |
| `caption` | 11 | regular | 14 | Privacy notices, tiny labels |

Always respect the user's **Dynamic Type** setting (iOS) and **system
font scale** (Android). No fixed `.system(size: …)` for user-facing
text — use the semantic tokens.

## Spacing scale

Multiples of 4. Use only these values:
`xs=4, s=8, m=12, l=16, xl=24, xxl=32, xxxl=48`.

## Component library mapping

| Concept | iOS | Android |
|---------|-----|---------|
| Primary button | `PrivixaPrimaryButton` (`Components/Buttons.swift`) | `PrimaryButton` composable |
| Secondary / outlined button | `PrivixaSecondaryButton` | `OutlinedButton` |
| Destructive button | `PrivixaDestructiveButton` | `DestructiveButton` |
| List row | `PrivixaRow` | `ListRow` |
| Section header | `PrivixaSectionHeader` | `SectionHeader` |
| Modal sheet | SwiftUI `.sheet { … }` w/ `PrivixaSheetChrome` | `ModalBottomSheet` |
| Toast / snackbar | `PrivixaToast` (auto-hides 3 s) | `Snackbar` |
| Empty state | `PrivixaEmptyState(icon:, title:, body:, primaryAction:)` | `EmptyState` |
| Verified-contact badge | `VerifiedHalo` ring around avatar | `VerifiedHalo` composable |

Component contracts:

- Every interactive component supports **disabled**, **loading**, and
  **error** states.
- Every text-input component supports **placeholder**, **helper text**,
  **error text**, and **character-count** (when a hard limit applies).
- Every list row is a single tap target with min height 44 pt (iOS) /
  48 dp (Android).

## Accessibility — target WCAG AA

- **Contrast** — every text/background pair ≥ 4.5:1 (≥ 3:1 for large
  text). Verified per release.
- **Hit targets** — ≥ 44×44 pt on iOS, ≥ 48×48 dp on Android.
- **VoiceOver / TalkBack** — every interactive element has a label, a
  hint where the action is not obvious, and a role.
- **Reduced motion** — respect `UIAccessibility.isReduceMotionEnabled`;
  fade instead of slide, no parallax.
- **Reduced transparency** — respect `UIAccessibility.isReduceTransparencyEnabled`;
  fall back to solid surfaces.
- **High-contrast** — increase elevation/borders, not just colour shift.
- **Dynamic Type** — body text must scale up to `accessibility3` without
  clipping or horizontal scrolling.
- **No colour-only signalling** — verified state shows halo + check icon,
  not just a green tint.

## Motion

- **Standard transitions**: 200 ms ease-out for enter, 150 ms ease-in
  for exit.
- **Long operations** (key generation, recovery decryption) — show
  progress, not a spinner, after 400 ms.
- **Never animate** payment confirmation, key fingerprint reveal, or
  security warnings. Snap to state.

## Iconography

- iOS: SF Symbols only (no bundled icons except brand logo).
- Android: Material Symbols (Apache 2.0).
- Tab bar icons use the *outlined* variant when inactive, *filled* when
  active.
- Lock / shield / key icons reserved for security-status indication —
  do not use decoratively.

## Voice & tone

- **Direct, not chatty.** "Delete account?" not "Are you sure you'd
  really like to delete?".
- **Plain language.** "Your messages stay private" beats "End-to-end
  encrypted with PQXDH-Kyber768 and Double Ratchet".
- **No fear language.** Warnings state the fact ("Recovery phrase
  changed — verify with your contact") not the catastrophe.
- **Honest errors.** Show the actionable cause, not a code.

## Localization

- All user-facing strings via `Localizable.strings` (iOS) /
  `strings.xml` (Android). Gated by `lint-localizable.yml`.
- Pluralization via `Localizable.stringsdict` and Android `plurals`.
- Date / number / currency via system formatters bound to the user
  locale, NOT the device locale (we let the user override).
- No string concatenation — use format specifiers.

## Privacy-specific UX patterns

| Situation | Pattern |
|-----------|---------|
| Key change detected | Yellow banner above conversation. Tap to verify. Never auto-dismiss. |
| Sealed sender | No special indicator — silence is the default. |
| Disappearing message timer | Small clock icon next to send button when active. Tappable to change. |
| Verified contact | Green halo around avatar + check on contact card. |
| Warrant canary stale | Persistent top banner across all screens (not dismissible). |
| Recovery phrase reveal | Cover screen with "Tap to reveal" — never auto-show. |
| Account deletion | One confirmation. Type the username to confirm. No "are you sure?" loop. |

## Don'ts

- No third-party fonts.
- No animated splash longer than 500 ms.
- No nag screens for ratings/reviews.
- No skeuomorphic glyphs (we are not Telegram).
- No advertising visual language anywhere (no badges, no "NEW!"
  ribbons, no growth-hack confetti).

## Review checklist for new screens

- [ ] Tokens used for every colour, spacing, typography value (no
      hard-coded `Color(red:0.2…`).
- [ ] Dark mode parity verified.
- [ ] Dynamic Type / system font scale tested at `accessibility3`.
- [ ] VoiceOver / TalkBack reads sensibly top-to-bottom.
- [ ] Contrast checked.
- [ ] All hit targets ≥ 44 pt / 48 dp.
- [ ] Strings localized (no hard-coded English).
- [ ] Loading + error + empty + disabled states all handled.
- [ ] Reduced motion + reduced transparency respected.
