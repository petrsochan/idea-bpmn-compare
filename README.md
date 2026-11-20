# BPMN Compare – IntelliJ IDEA plugin

[![Build](https://github.com/petrsochan/idea-bpmn-compare/actions/workflows/build.yml/badge.svg)](https://github.com/petrsochan/idea-bpmn-compare/actions/workflows/build.yml)
[![Release](https://img.shields.io/github/v/release/petrsochan/idea-bpmn-compare)](https://github.com/petrsochan/idea-bpmn-compare/releases/latest)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/petrsochan/idea-bpmn-compare/badge)](https://securityscorecards.dev/viewer/?uri=github.com/petrsochan/idea-bpmn-compare)

Visual comparison of BPMN diagrams with any Git revision, powered by [bpmn.io](https://bpmn.io)
(`bpmn-js` for rendering, `bpmn-js-differ` for computing the differences).

![The working copy next to a revision: an added task and flows in green, a removed task in red, a renamed task in orange, a moved end event in purple; the collapsed subprocess has a badge counting the 4 changes inside it](docs/images/compare.png)

- **Left:** the current content of the file (including unsaved changes, refreshed while you edit).
- **Right:** the same file from a chosen branch (local/remote), tag, commit that changed the file,
  or any revision expression (`HEAD~3`, a hash, …). A renamed or moved file is followed to its earlier
  names, both in the list of commits and when reading an older revision. *Other file…* at the end of the list
  compares with another `.bpmn` (or `.dmn`) file of the project instead – a template against the process made from
  it, say; *Refresh* reloads it after you edit it.
- Highlighting: 🟢 added (left), 🔴 removed (right), 🟠 changed attributes, 🟣 moved (layout change).
  The Added / Removed / Changed / Moved chips in the top bar work as a filter – click one to hide that kind
  of change from the diagrams and the change list (counts stay visible, the selection is remembered).
  The badge on an element has a tooltip with details; the *Changes list* button shows all changes –
  click an entry to center the element.
- **Moved means moved** – a shape, label or bend point shifted by at most 5 px is not reported, so a modeller
  that rounds coordinates or re-places labels when it saves does not mark half the diagram as moved.
  A changed number of bend points or an expanded/collapsed subprocess is always reported.
- **Camunda / Zeebe extensions** are compared too – execution listeners, input/output mappings, form fields,
  `zeebe:taskDefinition`. `bpmn-js-differ` ignores `extensionElements`, so an edit touching only a Camunda
  listener would otherwise show no change at all.
- **Lanes** – an element moved to another lane is reported as changed (`lane: "Warehouse" → "Sales"`), not only
  as moved; bpmn-js-differ alone does not see it. Pools – collapsed ones and vertical ones too –, lanes and
  message flows are compared like any other element.
- **Collapsed subprocesses** – a collapsed subprocess with changes inside gets a dashed outline and a badge
  counting them, both in the colour of the most important kind of change inside. Stepping to
  such a change opens the subprocess, and while synchronized both diagrams drill in and out together.
  The SVG/PNG export contains the level of the diagram currently shown.

  ![Inside the collapsed "Process payment" subprocess, reached from the change list: the added "Send receipt" task in both diagrams](docs/images/subprocess.png)
- **F7 / Shift+F7** step through the visible changes (wrapping around, skipping kinds hidden by a chip);
  the same two buttons are in the top bar, and Escape closes the change list.
- **Element history** – right-click an element in either diagram → *History of "…"*: the commits that changed
  it, with author, date, message and what happened to it (`Changed: name: "Check stock" → "Verify availability"`,
  `Moved`, …). Click one to open that commit's BPMN diff, centred on the element. Each commit is compared with its
  first parent by the same differ as the view – layout tolerance and Camunda/Zeebe extensions included – so a commit
  is listed exactly when its diff shows the element changed. The history follows renames of the file and reads the
  same 300 commits as the revision chooser. It also follows the element across a change of its **id**: a commit that
  removes an element and adds one of the same type and name is listed as `Changed: id: Task_1 → Activity_1`, and
  the older commits are those of the old id.
- **Merge conflicts** – the IDE's merge window of a `.bpmn` file shows, above the unchanged text merge, the
  diagrams of ours, the result and theirs (the base behind a switch in the middle). Each side's changes against
  the base are highlighted; elements both sides changed are outlined in every diagram – loudly while the
  conflict is open – and listed first, with a *Conflicts* chip counting the open ones. The result diagram follows
  every Accept, Apply and edit and shows which side each change was taken from. F7, a click on an element or on
  a change-list row puts the result column's caret on that element, and moving the caret there selects the element
  in the diagrams. *Export* copies the change list of the merge as Markdown. Resolving stays in the text merge; *Show BPMN Diagrams* in its toolbar hides the diagrams (remembered).
  The diagrams help with merging smaller changes – a few renamed, moved or added elements; they make no claim to
  untangle complex merges, where the text merge remains the tool.

  ![A merge halfway resolved: ours, the result and theirs above the text merge. The rename of "Check stock" is resolved with ours, "Manual review" - removed by ours, renamed by theirs - is still an open conflict outlined in every diagram, and the Conflicts chip shows 2 of 3 open](docs/images/merge.png)
- **Conflict in the BPMN Diff tab** – while the file is in conflict (after a merge or rebase on the command line,
  or with the merge window closed unresolved), the tab shows ours | base | theirs from the Git index with the same
  highlights, and **Resolve…** opens the merge window. With **Follow caret** on, F7 or a click on an element puts
  the caret of the file's XML editor on it. Once the conflict is gone the tab compares with the revision again.
- **DMN decision tables** – a `.dmn` file gets the same comparison in the **DMN Diff** tab, the diff tool and
  *Compare Diagram with Branch or Commit…*. The decision requirements diagram (DRD) of the working copy is the
  navigation, with added, removed and changed decisions marked; pick a decision to see its decision table as one
  merged table of both revisions: a changed cell shows `old → new`, added, removed and moved rules are marked
  (`from 4`, `was 3`), added and removed columns are tinted, and a changed hit policy is shown in the header
  (`UNIQUE → FIRST`). A decision whose shape moved in the DRD by more than 5 px is marked as moved.
  *Only changed rules* hides the rest. F7 / Shift+F7 step through decisions, columns and
  rules, the change list is grouped by decision, and *Export* copies it as Markdown. Literal expressions are
  compared as text. DMN 1.1 and 1.2 files are migrated to 1.3; other versions are reported as unsupported.
  In the merge window of a `.dmn` file, and in the DMN Diff tab while the file is in conflict, a switch above the
  table shows the changes of *Ours*, the *Result* or *Theirs* against the base; rules, columns and decisions both
  sides changed are outlined – loudly while the conflict is open – and the *Conflicts* chip counts the open ones.
  Stepping or clicking puts the caret of the result column (in a conflict: of the file's editor, with *Follow caret*)
  on the rule, and the caret in it selects the rule.
  Right-click a decision in the DRD, or a rule or column in the table, for its **history**: the commits that changed
  it, compared like the view compares – a decision counts as changed by any change of its table.

  ![The merged decision table of "Approve loan" next to the DRD: the hit policy changed, a column and a rule added, a rule removed and one moved, a cell edited](docs/images/dmn.png)
- **Diagram ↔ XML** – double-click an element to open the XML editor on it; **Follow caret** (off by default)
  does the reverse and selects the element the caret is in.
- **Export** – the change list as Markdown into the clipboard, or the left diagram as SVG/PNG with the markers.
- **Synchronize mouse & view** – mirrors the cursor (a blue "ghost" cursor in the other diagram), hover and
  pan/zoom. The setting is remembered.
- The compared revision reloads by itself after a commit, checkout, fetch or rebase.

## Usage
Open a `.bpmn` file and switch to the **BPMN Diff** tab at the bottom of the editor,
or right-click the file → **Compare BPMN with Branch or Commit…**.

Any IDE diff of a `.bpmn` file can be switched to the BPMN view as well – open a diff from the commit dialog,
the Git log, *Compare with Branch…* or *Compare Two Files*, and pick **BPMN diagram** in the diff tool selector.
The IDE remembers the choice for each kind of diff window (commit dialog, Git log, …), so after picking it once
there, `.bpmn` files open in the BPMN view straight away – until you switch back to a text diff.
That is also the way to compare two revisions with each other; the editor tab always has the working copy on the left.

### In a pull request
The same comparison runs outside of the IDE: the GitHub Action of this repository comments on a pull request
with the changes it makes to `.bpmn` and `.dmn` files – a line per file with the number of changed elements, the
change list folded below it, as *Export → Copy change list as Markdown* writes it. A new push replaces the comment.

```yaml
on: pull_request
permissions:
  contents: read
  pull-requests: write        # for the comment
jobs:
  diagrams:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0      # the base of the pull request must be there
      - uses: petrsochan/idea-bpmn-compare@main   # pin a release tag or commit
        # with:
        #   comment: false    # only the step summary and the `report-file` output
        #   title: Process changes
```

A pull request from a fork gets a read-only token; the report then stays in the step summary.
Locally, or in another CI, the command line does the same (Node.js 20+, `npm ci` in `webview/` first):

```
node webview/cli/diagram-diff.js --git origin/main HEAD   # every diagram changed between two commits
node webview/cli/diagram-diff.js --git HEAD               # … and the working tree
node webview/cli/diagram-diff.js old.bpmn new.bpmn        # two files
```

The report has no pictures – drawing the diagrams needs a browser; open the diff in the IDE for those.

## Limitations
What the plugin does not do, so you need not look for it:

- **Elements are matched by id.** An element whose id changed – a modeller that regenerates ids, copy and paste –
  shows as removed and added. The element history follows such a change when exactly one removed element has the
  type and name of the added one.
- **Moves of up to 5 px are ignored**, on purpose (see *Moved means moved*). The waypoints of DMN requirement edges
  are not compared at all; a moved DRD shape is.
- **Merging happens in the text merge.** The diagrams of a merge show what each side did and where the result
  stands; there is no accepting a side per element. They help with smaller merges – for a complex one, the text
  merge is the tool. Conflicts without three text versions (a binary file, a file deleted on one side) get the
  IDE's own dialog, without diagrams.
- **A DMN merge shows one side at a time** against the base (ours, the result or theirs), not three tables side
  by side.
- **DMN logic other than a decision table** – literal expressions, boxed contexts, the logic of a business knowledge
  model – is compared as text or reported as changed, with no structured diff of FEEL. DMN 1.4 and 1.5 files are
  reported as unsupported; 1.1 and 1.2 are migrated to 1.3 first.
- **The element history reads Git only**, the same 300 commits as the revision chooser, each compared with its first
  parent.
- **Another file** picked under *Other file…* is read when picked and on *Refresh*, not on every edit.
- **The view needs JCEF** (the embedded Chromium of the IDE); without it the tab says so, and the text merge of a
  merge window works as without the plugin.
- **The pull request report is text only**, and a pull request from a fork cannot be commented on with the token
  GitHub gives it.

## Build
Requires JDK 21+ and Node.js (npm) – the web part in `webview/` is bundled with esbuild automatically during the build.

```
./gradlew runIde        # sandbox IDE with the plugin
./gradlew buildPlugin   # build/distributions/idea-bpmn-compare-*.zip → Settings | Plugins | Install Plugin from Disk
```

By default IntelliJ IDEA `platformVersion` from `gradle.properties` is downloaded. To build against a locally
installed IDEA instead (no download), set its path in `~/.gradle/gradle.properties`:

```
localIdePath=C:/Program Files/JetBrains/IntelliJ IDEA 2026.2
```

Every push to `main` and every pull request is built by GitHub Actions (`.github/workflows/build.yml`);
the plugin ZIP is attached to the workflow run as an artifact.

### Security and dependency automation
- **Build** (`build.yml`) also runs weekly and audits the bundled npm dependencies (`npm audit --omit=dev`).
- **Dependabot** (`.github/dependabot.yml`) – weekly updates of npm, Gradle (incl. the wrapper) and actions;
  security updates come immediately. Patch/minor updates are merged automatically once the checks pass
  (`dependabot-automerge.yml`) – except `bpmn-js` and `bpmn-js-differ`, which always wait for a manual review.
- **IntelliJ Platform** (`update-platform.yml`) – Dependabot cannot read `platformVersion`, so a weekly job
  opens a PR when a newer IntelliJ IDEA is released. Never merged automatically.
- **Dependency review** (`dependency-review.yml`) – fails a PR that brings in a dependency with a known
  high/critical vulnerability.
- **CodeQL** (default setup in the repository settings) – Java, JavaScript and the workflows themselves.
- **OpenSSF Scorecard** (`scorecard.yml`) – weekly supply-chain audit, results in *Security › Code scanning*.
- **Ruleset on `main`** – *Build plugin*, *Dependency review* and CodeQL must pass; repository admins may bypass
  it, so direct pushes to `main` still work.
- Actions are pinned to commit SHAs (Dependabot updates them); the Gradle distribution is pinned by checksum.

### Releasing
1. Move the `[Unreleased]` entries in `CHANGELOG.md` under `## [X.Y.Z]` and set `pluginVersion=X.Y.Z`
   in `gradle.properties`; merge that to `main`.
2. Tag the release commit and push the tag:
   ```
   git tag vX.Y.Z && git push origin vX.Y.Z
   ```
3. `release.yml` checks that the tag matches `pluginVersion` and is on `main`, builds and verifies the plugin,
   and publishes a GitHub Release with the ZIP, the changelog section as notes, its SHA-256 and a build
   provenance attestation, attached as `<zip>.intoto.jsonl` too. Verify a downloaded ZIP with
   `gh attestation verify <zip> --repo petrsochan/idea-bpmn-compare` (add `--bundle <zip>.intoto.jsonl`
   to verify against the attached file instead of the GitHub API).
4. The *Publish to JetBrains Marketplace* job then waits for your approval (*Actions › the run › Review
   deployments*). Once approved it verifies the attestation of the released ZIP and uploads that exact file to
   [JetBrains Marketplace](https://plugins.jetbrains.com/plugin/34425-bpmn-compare), where it goes through
   JetBrains' review. The upload token is the `PUBLISH_TOKEN` secret of the `marketplace` environment
   (a permanent token from plugins.jetbrains.com › *My Tokens*), usable only from `v*` tags.

Running *Release* manually (*Actions › Release › Run workflow*) with an existing tag is a dry run: it does
everything except publishing and attaches the ZIP and the notes to the run.

Target: IntelliJ IDEA 2026.2+ (build 262) – in this version JCEF and DVCS are separate platform modules.
Those IDEs run on JBR 21, so the plugin is compiled to Java 21 bytecode. Earlier IDEs are not supported;
compatibility is checked by the IntelliJ Plugin Verifier (`./gradlew verifyPlugin`) as part of the build.

## Structure
`src/main/java/com/github/bpmncompare/`
- `BpmnCompareEditorProvider`, `BpmnCompareEditor` – the **BPMN Diff** editor tab
- `BpmnDiffTool`, `BpmnDiffViewer` – the same view as a tool in the IDE's own diff windows
- `BpmnComparePanel` – toolbar, JCEF browser and the bridge in both directions; with `RevisionChooser` (the
  *Compare with* popup), `ConflictMode` (ours | base | theirs while the file is in conflict), `XmlNavigation`
  (diagram ↔ XML editor, *Follow caret*) and `ExportFiles` (saving SVG/PNG)
- `BpmnMergeTool`, `BpmnMergeViewer`, `BpmnMergePanel` – the diagrams (DMN: decision tables) above the merge window's
  text merge
- `BpmnContentSource` – where a pane's content comes from: working copy, Git revision, another file of the project,
  or text from the platform
- `DiagramKind` – BPMN or DMN: the tab name, the page's calls and how to find the element at a caret
- `DiagramSide` – what a pane shows, and its JSON shape for the page
- `GitRevisions`, `GitLogParser` – Git access and parsing of the revision chooser entries
- `BpmnXmlLocator` – element id ↔ offset in the XML, for navigating between diagram and editor
- `GoToChangeAction` – the F7 / Shift+F7 actions
- `ElementHistory` – the element history: reads Git, has the page decide which commits touched the element,
  shows the popup and opens the commit diff
- `Json` – the minimal JSON written to and read from the page

`webview/src/` – page with two `NavigatedViewer`s. `main.js` wires the parts together, renders what the
host sends and answers its calls. The parts that work with the page: `panes.js` (the two viewers),
`sync.js` (viewport, plane, hover and cursor synchronization), `decorations.js` (markers and badges),
`navigation.js` (F7 stepping, centring), `zoom.js`, `filter.js` (filter chips), `change-list.js` (counts
and the side list), `export-menu.js`, `element-menu.js` (right-click menu, history), `tooltips.js`,
`host.js` (messages to the IDE). The pure modules they are built from: `changes.js` (change list),
`extensions.js` (Camunda/Zeebe extension elements), `layout.js` (tolerance for tiny layout shifts),
`format.js` (names and values), `export.js` (Markdown, SVG, PNG), `planes.js` (changes hidden in
collapsed subprocesses), `history.js` (what one commit did to one element, followed across a change of its id),
`differ.js` (bpmn-js-differ with elements matched by id in linear time), `merge-changes.js` (a three-way merge
classified), `report.js` (the pull request report, also used by `webview/cli/diagram-diff.js` and `action.yml`).

`webview/src/dmn/` – the DMN mode, which the page switches to when the host calls `setDmn`. `load.js` parses
a `.dmn` file (migrating 1.1/1.2 to 1.3) and reads decisions, tables and the DRD; `table-diff.js` compares two
decision tables (rules matched by id, columns, hit policy); `compare.js` compares the two files decision by
decision, moved DRD shapes included; `merge.js` classifies a three-way merge by steps; `history.js` tells what one
commit did to a decision, rule or column; `table-view.js` draws the merged table; `dmn-list.js` builds the change
list; `drd-pane.js` is the DRD viewer; `dmn-view.js` ties them to the DRD navigation, F7, the merge switch and the
host.

`docs/screenshots/` holds the two versions of the sample diagram the pictures in `docs/images/` are taken from:
build the web view, serve `build/generated/webview/bpmn-compare` together with both files, and pass them to
`window.bpmnCompare.setDiagrams({ left: { xml, label }, right: { xml, label } })` in a browser.

`webview/build.mjs` fails the build when `bundle.js` or `bundle.css` outgrows its size budget (420 KB and
50 KB minified, printed on every build): raise it on purpose, in the commit that makes the bundle grow.

Tests: `src/test/java/…` (JUnit), `webview/test/` (`node:test`, the pure modules) and `webview/e2e/`
(Playwright in Chromium, the built page with two test diagrams: rendering, synchronization, subprocess
planes, F7, filters, menus and the messages to the IDE). All of them run in `./gradlew check`; the browser
tests alone with `npm run e2e` in `webview/` (after a one-time `npx playwright install chromium`).
`npm run perf` measures diff, F7 and merge on generated diagrams of 200, 1 000 and 3 000 tasks
(`webview/e2e/perf/`); `NO_MINIFY=1 node build.mjs` keeps the names for reading a CPU profile.

### Things that look wrong but are not
- **The page draws its own tooltips** (`data-tip` plus `tooltips.js`), and uses no
  `title` attribute. Inside JCEF a native tooltip is handed to the client through
  `CefDisplayHandler#onTooltip`, which `JBCefClient` only forwards to display handlers a plugin
  registers – so a `title` is silently swallowed and nothing is ever shown.
- **Inactive top bar buttons use `aria-disabled`, not `disabled`.** A disabled button receives no
  pointer events, so it could not be hovered to explain why it does nothing.
- **`differ.js` repeats part of bpmn-js-differ.** The library compares arrays with a longest common
  subsequence – quadratic, out of memory for a few thousand elements – and exports neither its pipeline nor
  its filters. `differ.js` builds the same pipeline from `diffpatch` with one extra filter that matches
  elements by id; `webview/test/fast-differ.test.js` checks it reports exactly what the library reports.
- **The canvas size and the drawing's bounds are remembered** (`panes.js`). diagram-js measures both after
  every pan, zoom or step, and each measurement after a marker change lays out every diagram on the page.
- **`normalizeAttrs` swaps the differ's old and new values** on purpose: `bpmn-js-differ` walks from
  the current file to the revision, so its `oldValue` is our new one. `webview/test/format.test.js`
  pins this down.

## License
The plugin is licensed under the [MIT License](LICENSE). The `LICENSE` file is included in the root of the plugin
ZIP and in `META-INF` of the plugin jar.

## Third-party licenses
The web part bundles [bpmn-js](https://github.com/bpmn-io/bpmn-js) (© Camunda Services GmbH, bpmn.io license),
[bpmn-js-differ](https://github.com/bpmn-io/bpmn-js-differ) (MIT) and their dependencies (MIT / ISC).

- The build (`webview/build.mjs`) generates `THIRD-PARTY-NOTICES.txt` with the copyright and full license text
  of every package that actually ends up in the bundle. The file is in the root of the plugin ZIP and in the jar
  next to the bundle, and the headers of `bundle.js`/`bundle.css` refer to it. A bundled package without
  a license file fails the build.
- The bpmn.io license requires the "bpmn.io" watermark in the diagram to stay **unchanged and fully visible**
  and not overlapped by other elements – `.bjs-powered-by` must therefore never be restyled or hidden.
  Links from the watermark open in the system browser.
