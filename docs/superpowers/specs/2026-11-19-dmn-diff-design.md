# DMN diff – design

## Intent
Teams using the plugin also keep their business rules in `.dmn` files: several decisions linked in a DRD
(decision requirements diagram), most of them decision tables. What changes in those files is mostly the tables –
rules added, removed or reordered, and conditions or outputs edited in single cells. In the text diff a table is a
wall of `<inputEntry>`/`<text>` elements where a changed cell is hard to find and its column impossible to tell.
The plugin should do for DMN what it does for BPMN: show what changed, readably, in the IDE.

Decided by the user:
- The focus is decision tables: changes of rules and their conditions (and outputs). The DRD graph is navigation.
- One **merged table** per decision (not two tables side by side): every rule once, a changed cell shows
  `old → new`, added rules green, removed rules red and struck through, a moved rule notes where it came from.
  Reason: typical tables have 5–15 columns; half the width each would scroll sideways and the two versions of a
  cell would not be seen together.
- Files hold **several decisions linked in a DRD**, so the view must say which decisions changed and switch
  between them.
- Approach 1 (below): the DRD drawn by dmn-js as navigation, plus the merged table rendered by the plugin.

## Goals
- For a `.dmn` file the same entry points as for BPMN: a **DMN Diff** editor tab beside the text editor comparing
  the working copy with a chosen revision (HEAD by default, the revision chooser as for BPMN), the IDE's diff
  window (Compare with Revision / Show Diff of a commit / Compare Two Files) for two DMN contents, and the
  *Compare with Revision* action.
- Left: the DRD of the working copy (new side) with decisions marked by what happened to them: added, changed
  (anything in its table or expression, its name, its requirements), unchanged. A click on a decision shows its
  table. Decisions removed in the working copy are not in its DRD; the change list names them and shows their
  table (all rules removed).
- Main area: the merged table of the selected decision (layout below), with the decision's own changes – name,
  hit policy, aggregation, requirements added/removed – in a line above it.
- **F7 / Shift+F7** step through the changes: decision by decision in DRD order (top-to-bottom, left-to-right),
  and within a table rule by rule; stepping into another decision switches the table. The change list (the
  existing side list) lists decisions with their counts and, under each, the changed rules.
- **Export** → Markdown of the changes for a pull request: per decision, the rules added/removed/moved/changed
  with the cells as `column: old → new`.
- Light and dark theme as the rest of the page.

## Non-goals (first version)
- The merge window and the conflict mode of the tab for DMN. A conflicted `.dmn` file in the DMN Diff tab shows a
  message that it is in conflict and that the text merge resolves it (no stage reading).
- The element history (right-click → history) for DMN.
- A graphical diff of the DRD layout: moved shapes and bent edges are not reported. Requirements (which decision
  needs which input/decision) are semantic and are reported on the decision.
- Literal expressions, boxed contexts and other non-table decision logic get only a text-level comparison: the
  expression text `old → new` shown instead of a table. No structured diff of FEEL.
- Editing anything.

## Anti-goals
- A table whose changed cell has to be searched for: every changed cell must be visibly marked, and F7 must land on
  it.
- Reporting noise: whitespace-only changes inside a cell, or a re-saved file that only reorders XML attributes or
  regenerates DI, must show no change.
- Breaking or slowing the BPMN view: DMN is a separate mode of the page; nothing of it loads into a BPMN diff's
  code path except the shared shell (toolbar, change list, export, host bridge).

## Constraints
- The page is one esbuild bundle in JCEF; DMN adds `dmn-js-drd` (the DRD viewer, built on the same diagram-js as
  bpmn-js – it must dedupe to the one diagram-js copy) and `dmn-moddle` for parsing. Pin a dmn-js release at
  least two weeks old: today that is **dmn-js-drd 18.0.1** (18.1.0 is a day old). The table viewer of dmn-js is
  **not** used (it shows one version of a table only).
- Third-party notices are generated from the bundle's inputs, so new packages are covered automatically.
- The Java side detects BPMN in one place (`BpmnFiles.isBpmn`); DMN is detected the same way by extension
  (`.dmn`, `.dmn11.xml`). The tab, the diff tool and the action choose the page mode by file type.
- `since-build` stays 262.
- **DMN versions** (builder's call): dmn-moddle and dmn-js-drd read DMN 1.3. Files in DMN 1.1 or 1.2 (Camunda 7
  era, `.dmn11.xml`) are converted to 1.3 in the page before comparing, with `@bpmn-io/dmn-migrate` (a release
  at least two weeks old), so a 1.1 revision against a 1.3 working copy re-saved by Camunda Modeler is an ordinary
  diff: ids are matched, and the namespace / format change itself is not reported. A side in a version that
  neither parses nor migrates (DMN 1.4/1.5 from other modelers) shows "Unsupported DMN version (namespace …)" in
  place of its content, like an unreadable revision today.

## Approaches (decided: 1)
1. **DRD as navigation + own merged table (chosen).** dmn-js-drd draws the DRD with the same markers, badges,
   zoom and click handling as the BPMN panes (shared diagram-js infrastructure); the table is HTML rendered from
   the dmn-moddle model of both versions. Costs the DRD viewer in the bundle (a few hundred kB).
2. List of decisions + own merged table. Smallest, no diagram – but the dependencies between decisions, the
   reason the user's files have a DRD, are not visible. Rejected by the user in favour of 1.
3. Full dmn-js with its table view and changes painted into its DOM. Incompatible with the merged table (it
   renders one version) and fragile against dmn-js's DOM. Rejected.

## Design

### Comparing two DMN files (pure module, unit-tested)
Input: the two parsed definitions (old = revision, new = working copy). Output: a list of decision changes.
- **Decisions** (and the other DRG elements: input data, business knowledge models, knowledge sources) are matched
  by `id`. Kinds: added, removed, changed. Only decisions get a table view; other elements appear in the change
  list when added/removed/renamed.
- A decision is **changed** when its name, its requirements (information / knowledge / authority requirement
  references, compared as sets of referenced ids), or its logic changed.
- **Decision table**: hit policy, aggregation, and:
  - **Columns** – inputs matched by `id` (label, input expression text, type ref); outputs matched by `id` (label,
    name, type ref). A column is added, removed or changed (header shows `old → new`). Column order of the merged
    table: the working copy's, removed columns inserted after their left neighbour in the revision.
    An added or removed column is **one change** (builder's call): its own row in the change list, its own F7
    stop (the header cell), and it does not by itself make any rule changed. The cells of an added column show in
    green, of a removed one struck through, but rules are counted changed only for differences in columns both
    versions have (or in the annotation). One added column on a 15-rule table is 1 change, not 16.
  - **Rules** – matched by `id`; a rule without an `id` (rare, hand-written XML) is matched by position among the
    id-less rules. A rule is added, removed, changed (any cell of a column both versions have, or its
    annotation/description), and/or **moved**. Moved (builder's call): among the rules both versions have, only the
    smallest set whose removal leaves the others in the same relative order – the complement of a longest common
    subsequence of the two orders. Moving rule 5 to the top marks rule 5 only, not rules 1–4 that shifted down.
    Tables have tens to a few hundred rules, so the quadratic subsequence is cheap here. A move is reported for every hit policy, as order
    can matter (FIRST, PRIORITY, RULE ORDER, OUTPUT ORDER); the line above the table says whether order matters
    for the current hit policy.
  - **Cells** – a rule's input entry *i* belongs to input column *i* of its own version; cells are compared per
    column id, so a reordered column does not mark every rule changed. Cell text is compared after trimming and
    collapsing runs of whitespace (anti-goal: no whitespace noise). An empty cell and `-` are shown as `-`.
- **Literal expression** decision: the expression text old → new (and type ref, variable).
- Other logic (context, invocation, …): changed or not, by a structural comparison of the logic element; shown as a
  note "decision logic changed (not a table) – see the XML".
- DRD shapes, edges and DI are ignored.

### The page
A third mode of the page besides `diff` and `merge`: `dmn`. Host call `setDmn({ left, right })` with the same side
payload as `setDiagrams` (`{ xml, label }` or `{ error | message | missing }`).
- Left pane (resizable, default ~35 % width): the DRD of the working copy (or of the revision, when the working
  copy is missing/unreadable) with markers `diff-added` / `diff-changed` and the existing badges; zoom controls as
  today. A file without DRD DI shows no graph – the change list is the navigation then.
- Main area: header line (decision name, hit policy and whether order matters, decision-level changes), then the
  merged table:

  ```
  #  │ amount            │ risk     ║ approve        │ annotation
  1  │ < 1000            │ -        ║ true           │
  2  │ ~~<3000~~ → <5000 │ "low"    ║ true           │           ← changed cell
  3  │ >= 3000           │ "high"   ║ false          │           ← removed: red, struck through
  4  │ >= 10000          │ -        ║ false          │ new limit ← added: green   (moved: "from 2")
  ```
  Inputs and outputs are separated as in Camunda Modeler; changed column headers show `old → new`; removed columns
  are struck through. Rule numbers are the working copy's positions; a removed rule is placed after the rule that
  preceded it in the revision and has no number. Unchanged rules stay visible (context), with a toggle *Only
  changed rules* in the header.
- The change list (existing side list) groups by decision: `Approve loan – 3 rules changed, 1 added`; rows under
  it per changed rule; a click selects the decision and scrolls to and highlights the rule. Filter chips: Added,
  Removed, Changed, Moved, as for BPMN.
- F7 as in Goals; the selected rule row is highlighted and scrolled into view; the DRD selects its decision.
- Export → Markdown (copy) as in Goals; SVG/PNG export of the DRD as for BPMN diagrams.
- Theme, tooltips, the full-repaint workaround and the host bridge are shared with the BPMN modes.

### The IDE side
- `BpmnFiles` gains `isDmn` (and a combined "supported" check); the editor provider, the diff tool, the merge
  tool (BPMN only – unchanged) and *Compare with Revision* use the right one.
- The diff window keeps **one tool** (builder's call), shown for BPMN and DMN contents alike and renamed from
  "BPMN diagram" to "BPMN / DMN diagram": the IDE remembers the chosen tool per kind of diff window, so a user who
  picked the diagram view for BPMN gets it for DMN without picking it again.
- The editor tab is named **DMN Diff** for DMN files. The panel is the existing `BpmnComparePanel`, which pushes
  `setDmn` instead of `setDiagrams` for a DMN file; Follow caret maps the caret to the enclosing rule (rule id) or
  decision and selects it; double-click on a rule or decision opens the XML at it (`BpmnXmlLocator` works on any
  `id`).
- Conflict: for a DMN file the tab does not enter the BPMN conflict mode; it shows the message from Non-goals.
- Plugin description, README and CHANGELOG describe DMN support; the plugin's name stays *BPMN Compare*.

### Tests
- Unit tests of the DMN comparison (rules, cells, columns, moves, whitespace, id-less rules, literal expressions,
  requirements) on small hand-written DMN files.
- Playwright tests on two DMN fixtures (several decisions in a DRD: a changed table, an added and a removed
  decision, a literal expression, a moved rule, an added and a removed column): drawing, markers, the merged table,
  F7, change list, filter chips, export, double-click message to the host.
- JUnit: file detection and the choice of the page mode.

## Left to the builder
- Module split of the web code (a `dmn/` folder is suggested), naming of host calls beyond `setDmn`.
- How the DMN mode reuses the change list and F7 code (shared abstractions vs. a DMN-specific list).
- Exact styling of the merged table within the existing colour tokens.
- Bundle-size check: report the size before/after; if dmn-js-drd pulls in the table/FEEL editor code via
  dmn-js-shared, import narrowly or stub it.
