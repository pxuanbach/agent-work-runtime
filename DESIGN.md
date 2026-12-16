---
name: Work Runtime Control Plane
description: A graphite departure board for agent work, where one amber means "needs you or changed".
colors:
  board: "#16191d"
  header: "#0e1013"
  panel: "#1e2227"
  rule: "#2a2f35"
  rule-soft: "#23282d"
  ink: "#e9ecef"
  ink-muted: "#aab3bb"
  ink-quiet: "#8a949d"
  amber: "#f5b800"
  amber-wash: "#2a2410"
  blocked-wash: "#4a1f1f"
  blocked-ink: "#ffb8b8"
  running-wash: "#1b4630"
  running-ink: "#93e3b6"
typography:
  body:
    fontFamily: "Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  title:
    fontFamily: "Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.25
  row-title:
    fontFamily: "Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Segoe UI, system-ui, -apple-system, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.1em"
  figure:
    fontFamily: "Cascadia Mono, Consolas, ui-monospace, monospace"
    fontSize: "13px"
    fontWeight: 600
rounded:
  sm: "3px"
  md: "4px"
spacing:
  xs: "6px"
  sm: "12px"
  md: "20px"
  lg: "28px"
components:
  button-approve:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.board}"
    rounded: "{rounded.md}"
    padding: "4px 10px"
  button-solid:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.board}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  chip-review:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.board}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  chip-blocked:
    backgroundColor: "{colors.blocked-wash}"
    textColor: "{colors.blocked-ink}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  row-changed:
    backgroundColor: "{colors.amber-wash}"
    textColor: "{colors.ink}"
    padding: "12px"
---

# Design System: Work Runtime Control Plane

## Overview

**Creative North Star: "The Departure Board"**

An operator glances at one ranked table and knows what waits on them and for how long. Graphite panels, off-white ink and tabular monospaced figures carry the structure; the only colour that asks for attention is amber, and it is spent on exactly two meanings: a human must act, or an agent changed this since you last looked. Navigation, filters and controls are the standard web ones. The world supplies type, palette, density and one signature move.

Signature move: a row that changed in the background stays lit (amber wash plus a CHANGED chip) until the operator opens it or acknowledges it, and rows reorder in place with identity preserved when the ranking moves.

**Key Characteristics:**
- One ranking table instead of stacked lists; wait clocks lead every row.
- Status is always a word in a chip; colour reinforces, never carries alone.
- Dense but ruled: 1px hairlines, no shadows, no cards.
- Monospace for ids, clocks and counts only.

## Colors

Restrained graphite with one reserved alert colour.

### Primary
- **Gate Amber** (#f5b800): decisions waiting for approval, the Approve action, the CHANGED mark, the active tab underline and the Waiting for Approval count. Nothing else.

### Neutral
- **Board Graphite** (#16191d): page ground.
- **Header Black** (#0e1013): top bar, code blocks, inputs.
- **Panel Graphite** (#1e2227): the pass (detail pane).
- **Rule** (#2a2f35 / #23282d): hairlines and chip grounds.
- **Departure White** (#e9ecef), **Muted** (#aab3bb), **Quiet** (#8a949d): ink steps. Quiet is the floor for text (4.5:1 on board).

### Status
- **Blocked** wash #4a1f1f with ink #ffb8b8; **Running** wash #1b4630 with ink #93e3b6.

### Named Rules
**The One Alert Rule.** Amber appears only for needs-you and changed. If it shows up on an ordinary state, the board stops being a board.
**The Words Rule.** Every status is spelled out (REVIEW, BLOCKED, RUNNING, READY, DONE); colour is secondary.

## Typography

**Body and UI:** Segoe UI / system-ui. **Figures:** Cascadia Mono / Consolas.

- Body 14px, row titles 15px, pass title 20px, labels 11px uppercase tracked 0.1em (cell labels and table heads only).
- Ratio about 1.2 between steps. Ids, wait clocks, counts and timestamps are monospace with tabular numerals.

### Named Rules
**The Figures Rule.** Monospace is for data (ids, clocks, counts, timestamps, code), never for decoration.

## Layout

Top bar (56px), then a two-column body: the ranking table on the left and the pass on the right (420px, sticky) from 1100px up. Below 1100px the pass stacks under the table; from 1100 to 1399px the Holds up column drops; at 760px and below each row stacks as clock, id and status over title, with actions beneath. Spacing steps: 6, 12, 20, 28.

## Elevation & Depth

Flat. Depth comes from panel tone (header, board, panel) and 1px rules. The only shadow is the toast.

## Shapes

3-4px radii everywhere; segmented filters share one outline; the pass is a ruled grid of labelled cells (1px gap over a rule-coloured ground).

## Components

- **Approve** (amber fill, graphite text) and **Deprecate** (outlined) sit inline on review rows and in the pass.
- **Solid** (departure white fill) is the single primary action in chrome: New task, Copy.
- **Segmented filter**: outlined group, selected segment filled white, counts in monospace.
- **Wait clock**: monospace, `2d 04h`, `3h 12m`, `12m`; updates every 30 seconds without re-rendering.
- **Pass**: id and status, title, summary, ruled cell grid, actions, /goal handoff, Markdown body.

## Do's and Don'ts

- Do rank by who needs the operator first, then by how long they have waited.
- Do keep changed rows lit until acknowledged; clear them when the item is opened.
- Do spell status in words.
- Don't use amber for anything that is not needs-you or changed.
- Don't add cards, shadows, gradients or decorative texture.
- Don't open a modal for creating a task; it lives in the pass.
- Not canonized: nothing in this build is a craft-floor refusal carried forward.
