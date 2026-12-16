---
version: 1
slug: "harness-web-index-html"
primary_target: ".harness/web/index.html"
related_targets: []
---

# Control plane (.harness/web)

Mode: Operate. Visitor: one human operator supervising agents; approving decisions and following progress, equal weight. Constraints: vanilla HTML/CSS/JS, no build step, API unchanged, honest empty states (no seed data).

## Direction contract

THESIS: A departure board for agent work. One ranked table orders every open item by how long it has waited; a row that changed in the background stays lit until the operator acknowledges it. Refuses the card grid of metrics, four stacked lists and an events feed.

OWN-WORLD: Graphite panels (#16191d board, #0e1013 header), off-white ink, tabular monospaced figures for ids and clocks, one alert amber (#f5b800) reserved for "changed / needs you". Status chips are words (REVIEW, BLOCKED, RUNNING, READY, DONE). Selected item opens as a segmented pass: labelled cells ruled in a grid.

STORY: The operator sees what waits on them and for how long, approves or deprecates inline, spots what agents changed since they last looked, and reads or hands off any item from the pass on the right.

FIRST VIEWPORT: Top bar with brand, tabs Board / Tasks / Decisions / Events / Metrics, validate state, Reindex, New task. Below, a count line (awaiting you, blocked, running, done this week), then the ranking table (Wait, Item, What it is, Holds up, Status, actions on review rows) filling the left column; the pass (segments, Approve/Deprecate, /goal handoff, body) fills a 420px right column.

FORM: Gate Board, dealt challenger vernacular-ephemera-boarding-pass-and-gate-board (assigned candidate was 4 on my list). seed:2d01f9ffffbc3376

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
