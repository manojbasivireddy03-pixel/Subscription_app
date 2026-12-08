# Design brief

Our own visual identity. The reference app tells us **what** each screen does; nothing
about its colours, logo, type or layout details is carried over.

## Principles

1. **Built for a truck yard.** Sunlight, gloves, one hand. Tap targets at least 48 px,
   body text at least 15 px, strong contrast, no hover-only affordances.
2. **One thing per screen.** A step screen shows the instruction, the live readings and
   one primary action pinned to the bottom.
3. **Say what is wrong and what to do.** Failed checks list each unmet condition in
   plain words. No raw error codes or JSON on screen, ever.
4. **State is always visible.** Every ticket and step shows its status as a dot or icon
   plus a text label; colour is never the only signal.

## Tokens

All colours, radii, shadows and the font come from `packages/brand/src/theme.css`
(Tailwind v4 `@theme`). Use the utilities they generate (`bg-brand-600`, `text-muted`,
`border-line`, `bg-success-soft`, `rounded-card`, `shadow-card`...). No hex values in
components.

| Tone (from `ticketStatusLabel`) | Dot / text  | Soft background |
| ------------------------------- | ----------- | --------------- |
| neutral                         | `ink`       | `sunken`        |
| progress                        | `brand-600` | `brand-50`      |
| info                            | `info`      | `info-soft`     |
| success                         | `success`   | `success-soft`  |
| warning                         | `warning`   | `warning-soft`  |
| danger                          | `danger`    | `danger-soft`   |

Type: Plus Jakarta Sans Variable (self-hosted via `@fontsource-variable`). Vehicle
numbers, ticket IDs, IMEIs and readings use `tabular-nums` and slightly wider tracking.

Icons: `lucide-react`, 20 px in rows, 24 px in navigation, stroke 2.

## Technician app

- Mobile first. On wide screens the app is a centred column, max 480 px, on the surface
  colour.
- **App bar**: brand mark + name left, "Call us" pill right. Inner screens: back arrow,
  truncating title, actions right.
- **Bottom navigation**: Tickets, Inventory, Account. Active tab in brand colour with a
  filled indicator. Hidden on step screens.
- **Cards**: white, `rounded-card`, `shadow-card`, 16 px padding. Label/value rows with
  the label in `muted` 13 px and the value in `ink` 15 px medium.
- **Primary button**: full width, 52 px tall, `bg-brand-600 text-white`, pressed state
  `brand-700`, disabled `sunken` with `faint` text. One per screen, pinned in a bottom
  action bar with safe-area padding.
- **Secondary button**: white, `border-line`, `ink` text. **Call** buttons are
  secondary with a phone icon so they never compete with the primary action.
- **Step list rows**: `Step n` caption, title, and on the right a green tick (done), a
  brand "Start" chip (next), a "Not required" tag (skipped) or a lock icon on a sunken
  row (locked).
- **Stepper** on step screens: horizontally scrollable dots with short labels; the
  current step scrolls into view.
- **Readings** (device status, ignition, power...) are a 3-column grid of label over
  value, value coloured by good/bad, with "Last updated" underneath.
- **Sheets** slide up from the bottom for the job offer, filters, the simulator panel
  and confirmations. The job-offer sheet cannot be dismissed by tapping outside.
- **Feedback**: toasts at the top for success and errors; skeleton placeholders while
  loading; an explicit empty state with an icon and one line of text for every list.
- **Offline**: a slim banner when the browser is offline or the realtime stream is
  reconnecting. Queries retry on reconnect.

## Console

- Desktop first, usable down to a 1024 px tablet.
- Left sidebar: brand, navigation with counts on Unclaimed and Review queue, signed-in
  user and role at the bottom.
- Content: page title row with the primary action on the right, then filters, then a
  table. Rows open a right-hand drawer with the ticket's detail, offers, steps, photos
  and timeline; the review screen is a full page with evidence on the left and the
  decision panel on the right.
- Tables: sticky header, 44 px rows, status as a badge (dot + label), numeric columns
  right-aligned with `tabular-nums`.
- Forms: labels above fields, inline validation messages from the contract's zod
  schemas, primary action bottom right.

## Copy

Sentence case. Buttons are verbs ("Accept job", "Capture reading", "Submit for review").
Errors say what happened and what to do next. Dates as `01 Mar 2025`.
