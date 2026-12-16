---
name: fhirtone-light
description: "fhirtone's web UI design system: Linear's product language (dense, quiet, precise) on a white canvas. One accent colour, status colours only for test outcomes, hairlines instead of shadows, small type, monospace for anything a machine wrote. Built from server-rendered procs components with htmx; no client framework."
inspiration: "https://linear.app (app UI, light theme)"
colors:
  canvas: "#ffffff"          # every page background, panels too
  surface-1: "#fafafb"       # row hover
  surface-2: "#f4f4f6"       # selected row, pressed button
  hairline: "#ebebef"        # row separators, panel borders
  hairline-strong: "#dcdce2" # inputs, secondary buttons
  ink: "#1c1d21"             # primary text
  ink-muted: "#4b4e57"       # secondary text
  ink-subtle: "#80838d"      # meta, labels, ids
  ink-faint: "#b0b3ba"       # placeholders, "not run"
  accent: "#5e6ad2"          # Linear lavender-blue: focus, selection, primary button, active tab
  accent-hover: "#4f5bc4"
  accent-soft: "rgba(94,106,210,0.08)"
  pass: "#30a46c"
  fail: "#e5484d"            # fail and error
  partial: "#b7791f"         # pass rate 70–94 %
  na: "#a0a3ab"              # unsupported, skip
typography:
  sans: "-apple-system, 'SF Pro Text', Inter, system-ui, sans-serif"
  mono: "'SF Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace"
  title: { size: 18px, line: 26px, weight: 600, tracking: -0.012em }
  heading: { size: 13px, line: 20px, weight: 600 }
  body: { size: 13px, line: 20px, weight: 400 }
  meta: { size: 12px, line: 16px, weight: 400, color: ink-subtle }
  label: { size: 11px, line: 16px, weight: 500, color: ink-subtle }
  code: { size: 12px, line: 18px }
spacing: { unit: 4px, row: 32px, table-row: 36px, page-x: 24px, page-top: 20px, max-width: 1200px }
radius: { chip: 4px, control: 6px, panel: 8px }
---

# fhirtone — design system

The fhirtone results site is a tool people read: a matrix, lists of tests, code and HTTP evidence. We take
[Linear](https://linear.app)'s product language — dense lists, quiet chrome, one accent, precise small type — and set
it on **white**. Nothing on a page is decorative; colour means something.

## Principles

1. **White canvas.** Page, panels, tables and menus are `canvas` white. Grey is only for state: hover
   (`surface-1`), selected (`surface-2`). Code is on white too.
2. **Hairlines, not boxes.** Separate rows with a 1px `hairline`; group with whitespace and a label. No shadows except
   on things that float (menus, tooltips).
3. **One accent.** `accent` marks focus, the current tab, the selected row and the one primary action on a screen.
   Never as decoration, never for status.
4. **Colour is a status.** Green, red, amber and grey say how a test went, nothing else. A rate is coloured text, a
   test is a status icon; no coloured backgrounds or fills of cells.
5. **Small and dense.** 13px body, 32px rows, compact controls. A screen shows a whole case or a whole suite.
6. **Machines write mono.** Ids, file paths, URLs, HTTP methods, JSON and code use the mono font.
7. **Progressive disclosure.** Lists stay one line per item; details (code, evidence) open in place, loaded by htmx
   when first opened.
8. **One scroll.** The page scrolls, its parts do not: an open block shows all of its content, never a box with its
   own vertical scroll inside the page (only a popover floating over the page may scroll).

## Colour

| Token | Value | Use |
|---|---|---|
| `canvas` | `#ffffff` | Every background |
| `surface-1` | `#fafafb` | Hover of rows and ghost buttons |
| `surface-2` | `#f4f4f6` | Selected row, pressed state |
| `hairline` / `hairline-strong` | `#ebebef` / `#dcdce2` | Separators and panel borders / inputs and secondary buttons |
| `ink` → `ink-faint` | `#1c1d21` `#4b4e57` `#80838d` `#b0b3ba` | Text: primary, secondary, meta, placeholder |
| `accent` | `#5e6ad2` | Focus ring, active tab, selection, primary button, links on hover |
| `pass` / `fail` / `partial` / `na` | `#30a46c` / `#e5484d` / `#b7791f` / `#a0a3ab` | Test outcomes and pass rates only |

Pass rate tone: ≥ 95 % `pass`, 70–94 % `partial`, < 70 % `fail`, nothing decided `na`.

## Type

System sans (SF Pro on macOS, close to Linear's face), no web fonts to download.

| Role | Size / line | Weight | Use |
|---|---|---|---|
| title | 18 / 26 | 600, tracking −0.012em | One per page |
| heading | 13 / 20 | 600 | Section and group titles |
| body | 13 / 20 | 400 | Everything else |
| meta | 12 / 16 | 400, `ink-subtle` | Counts, dates, versions, ids |
| label | 11 / 16 | 500, `ink-subtle` | Column heads, property names |
| code | 12 / 18 | mono | Code, JSON, URLs |

## Space, size, shape

- 4px grid. Gaps 4 / 8 / 12 / 16 / 24.
- List row 32px, table row 36px, top bar 44px. Page padding 24px, content max width 1200px.
- Radius: 4px chips and status marks, 6px buttons and inputs, 8px panels, code blocks and menus.
- Icons: Lucide, 16px, stroke 1.75, `ink-subtle`; status marks are 14px.
- Motion: 120ms for hover backgrounds, 150ms for a chevron turning. Nothing else moves.

## Status marks

Linear-style 14px circles, so outcome reads by shape as well as colour:

| Status | Mark |
|---|---|
| pass | filled `pass` circle, white check |
| fail | filled `fail` circle, white cross |
| error | `fail` ring with `!` |
| unsupported | dashed `na` ring |
| skip | `na` ring with a slash |
| not run | small `ink-faint` dot |

## Components

Each component is a procs function in `web/src/kit/<name>.ts`, called as `ctx.fns.kit.<name>({ … })`, returning an
HTML string. Tokens and the few component rules Tailwind cannot express live in `web/src/kit/$style_kit.css`
(served at `/kit/kit.css`). The living catalogue is the page **`/kit`**.

| Component | What it renders |
|---|---|
| `kit.status({ status })` | A status mark (table above) with an accessible label |
| `kit.rate({ pass, fail, na? })` | Pass rate as toned text: `92%`, `n/s`, `—` |
| `kit.chip({ text, tone?, mono? })` | Small label: neutral, accent, or an outcome tone |
| `kit.button({ label, href?, variant?, attrs? })` | `primary` (accent), `secondary` (hairline), `ghost` |
| `kit.tabs({ items, current })` | Underline tabs; the current one in `ink` with an accent bar |
| `kit.crumbs({ items })` | `Results / Suite / Case` trail |
| `kit.header({ crumbs?, title, meta?, actions? })` | Page head: trail, title, one meta line, actions on the right |
| `kit.section({ title, count?, right?, body })` | A labelled group of rows |
| `kit.row({ lead?, title, meta?, trail?, href? })` | One dense 32px list row; hover `surface-1` |
| `kit.disclosure({ summary, body?, src?, open? })` | A row that opens in place; `src` loads the body with htmx on first open |
| `kit.data({ entries, id, label? })` | Accordion of structured values (a test's `data`): a row per key, YAML (default) or JSON switch, no inner scroll |
| `kit.code({ code, lang?, from?, file?, links? })` | Shiki (github-light) on white in a hairline frame, line numbers starting at `from`, optional file header |
| `kit.exchange({ exchange })` | One HTTP call: method chip, URL, status, time; request and response bodies open on demand |
| `kit.props({ items })` | Key → value list (labels left, values right) |
| `kit.empty({ title, hint? })` | Quiet empty state |

## htmx rules

- The server renders every piece of HTML; the browser runs htmx and nothing else.
- A link that changes the page is a plain `<a href>`; a fragment that changes part of it is `hx-get` + `hx-target`
  + `hx-swap`, and the same URL keeps working on its own.
- Lazy content (code, evidence) loads on first open: `<details hx-get=… hx-trigger="toggle once" hx-target="find
  [data-body]">`.
- State worth sharing lives in the URL (`?open=…`, `#test-id`), not in the browser.
- The results page is the only page for suites, cases and tests (no separate case or cell pages; old `/case/…` and
  `/cell/…` URLs answer 302 to it). It renders only the rows open in the URL (`?open=<suite>&cases=<case>&test=<id>`);
  a closed row has no body in the HTML. Opening one hx-gets the suite's tbody (`GET /matrix/:suite?…`), which answers
  with `HX-Push-Url` set to the matching home URL, so the link works and Back restores it.
- A group with exactly one suite has no group row: the suite row takes its place in group styling.
- One page scroll: no inner scroll boxes (popovers excepted).

## Do / don't

| Do | Don't |
|---|---|
| White everywhere, code too; grey only for hover and selection | Grey page backgrounds, cards on grey |
| A test shows the body of its `test` function; its metadata as props | The whole definition object as code |
| Show the servers where a test failed, message open | A row per server that passed |
| A fixture opens its code in a native `popover` | A script, or a page jump for a few lines |
| Hairline separators and whitespace | Shadows, thick borders, boxed sections inside boxes |
| One accent per screen, for focus and the main action | Accent as a highlight colour, gradients, tinted panels |
| Status marks and toned text | Red/green cell backgrounds, emoji |
| Mono for ids, URLs, code | Mono for prose |
| Open details in place; a popover only for a short look-up | Modals for reading |
