# Changelog

All notable changes to the BPMN Compare plugin are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- **Diagram changes in a pull request** – a GitHub Action (`uses: petrsochan/idea-bpmn-compare@…`) comments on a pull request with the changes it makes to `.bpmn` and `.dmn` files, compared like the plugin compares them, and replaces the comment on every push. The same report from the command line: `node webview/cli/diagram-diff.js --git origin/main HEAD`.
- **Compare with another file** from the editor tab: *Other file…* in the *Compare with* list puts another `.bpmn` (or `.dmn`) file of the project on the right instead of a revision, with the history of its own elements in the element menu. Picking a revision afterwards compares with the file's own revision again.
- **Moved decisions in the DRD** – a decision, input data or knowledge model whose shape moved or was resized by more than 5 px is reported as *Moved*, like a moved BPMN element: marked in the DRD, a step of F7 and counted by the *Moved* chip.
- **History of a decision, rule or column** – right-click a decision in the DRD, or a rule or column of a DMN decision table, for the commits that changed it, with what each did (`Changed: Amount: [3000..10000] → [3000..20000]`, `Moved: rule 4 → 1`, for a decision how many of its rules and columns changed). A click opens that commit's DMN diff with the element selected.
- **DMN merge conflicts** – the merge window of a `.dmn` file shows the decision tables above the text merge, and the *DMN Diff* tab of a file in conflict shows ours, base and theirs from the Git index instead of a message. A switch above the table picks whose changes against the base are shown – *Ours*, the *Result* or *Theirs*; rules, columns and decisions both sides changed are outlined, an open conflict loudly, and listed with where the result stands (*resolved – ours*, …); the *Conflicts* chip counts the open ones. As in a BPMN merge, stepping to a rule puts the caret of the result column on it and the caret selects its rule.
- **DMN decision tables** – `.dmn` files are compared like diagrams, in the *DMN Diff* tab, in the diff tool *BPMN / DMN diagram* and with *Compare Diagram with Branch or Commit…*. The decision requirements diagram of the working copy is the navigation, with the changed decisions marked, and the rules of a decision table are shown as one merged table of both revisions: a changed cell as `old → new`, added, removed and moved rules, added and removed columns and a changed hit policy highlighted. F7 / Shift+F7, the change list, filter chips, Follow caret (it selects the rule of the caret's cell) and the Markdown export work as for BPMN. DMN 1.1 and 1.2 files are migrated, other versions are reported as unsupported, and literal expressions are compared as text. Not included: the merge window and the conflict view (a `.dmn` file in conflict shows a message), the element history and a comparison of the DRD layout.
- **Follow caret in a conflict** – while the BPMN Diff tab shows a conflict, *Follow caret* works both ways: as before the caret in the XML selects its element, and now F7 or a click on an element also puts the caret of the file's XML editor on that element, leaving it where it is when it is already in one of the element's copies between the conflict markers.

### Changed
- **The merge view counts the one-sided changes the result has not taken.** The *Conflicts* chip only counts what both sides changed, so it could read *0 / 3 open* while the text merge still had changes of one side to apply – and *Apply* then reported unprocessed changes. The summary now adds e.g. *8 one-sided changes not taken*, the change list shows *not taken* / *taken* for each change of one side, F7 visits those not taken before the taken ones, and the Markdown export lists `Changed on one side (8 not taken of 11)`. A DMN merge shows the same: the count, *not taken* / *taken* beside the kinds of a rule, column or decision only one side changed, and in the export the list of those *Not taken by the result*. Beside the count, **Take all** runs the text merge's own *Apply All Non-Conflicting Changes*, so the text merge counts them as processed too. A change *Ignore*d in the text merge leaves the base in the result as well, and the diagrams cannot tell it from one not taken yet – the tooltip of *not taken* says so.
- The build fails when the web view outgrows its size budget (420 KB of script, 50 KB of styles, minified), so a dependency update that pulls in much more code does not slip into every IDE window unnoticed.
- The README lists what the plugin does not do, under *Limitations*.
- The element history follows an element across a change of its id. A commit that removed an element and added one of the same type and name – as a modeller does when it regenerates ids – is listed as `Changed: id: Task_1 → Activity_1`, and the history goes on with the commits of the old id instead of ending at an *Added*. For DMN, the same holds for decisions.
- **Large diagrams** are compared several times faster, and very large ones at all. bpmn-js-differ compares the elements of a process pairwise – for 3 000 tasks 36 million pairs, which took 15 seconds and ran out of memory, leaving the change list empty. Elements are now matched by their ids, with exactly the same result. Stepping with F7 and panning no longer make the browser measure every diagram again after each step, an edit of the working copy no longer redraws the unchanged revision beside it, and the merge view gains as much. For 1 000 tasks: opening the diff about 1 s instead of 2–2.5 s, an edit 0.7–0.9 s instead of 2–3.5 s, F7 0.1–0.3 s instead of 0.6–1.2 s, opening a merge 2.5–3 s instead of 5.5–7 s.
- An element moved to another lane is reported as changed, with the lane it moved from and to – `lane: "Warehouse" → "Sales"` – instead of only as moved: moving a task between lanes changes who does it. The element history and the merge view see it the same way.
- The change list and the badges name the kinds of a change in the same order everywhere, e.g. *Changed + Moved*.
- Collapsed pools (participants without a process) and vertical pools and lanes are covered by tests: they are drawn and compared like horizontal ones.
- The CI and release workflows run on `ubuntu-26.04` instead of `ubuntu-latest`, so a new Ubuntu reaches the build only on purpose, and the tests of the merge window no longer use the platform's deprecated `RunInEdt`.

## [1.3.0]

### Added
- **Element history** – right-click an element and pick *History of "…"* to see the commits that changed it: author, date, commit message and what happened to the element, such as a rename or a move. A click opens that commit's diff in the BPMN view, centred on the element. A commit is listed exactly when its diff shows the element changed – the same comparison as the view, Camunda and Zeebe extensions and the tolerance for tiny shifts included – and renames of the file are followed.
- **Merge conflicts in diagrams** – the IDE's merge window of a `.bpmn` file shows the diagrams of ours, the result and theirs above the unchanged text merge, with the base behind a switch in the middle. Each side's changes against the base are highlighted, and elements both sides changed are outlined in every diagram – loudly while the conflict is open. They come first in the change list and in F7 order, and a *Conflicts* chip counts how many are still open. The result diagram follows every Accept, Apply and edit and shows which side each change was taken from; a result that is not valid BPMN for a moment keeps the last valid diagram. F7, a click on an element or on a change-list row puts the caret of the result column on that element, and moving the caret in the result column selects the element in the diagrams. *Export* copies the change list of the merge as Markdown, ready for the pull request that resolves it. Resolving stays in the text merge; *Show BPMN Diagrams* in its toolbar hides the diagrams, and the choice is remembered. The diagrams help with merging smaller changes – a few renamed, moved or added elements; they make no claim to untangle complex merges, where the text merge remains the tool.
- **Conflict in the BPMN Diff tab** – while a `.bpmn` file is in conflict outside the merge window, for example after a merge or rebase on the command line, the tab switches by itself to ours, base and theirs from the Git index, with the same highlights. *Resolve…* opens the merge window, and once the conflict is gone the tab compares with the chosen revision again.

### Changed
- Panning or zooming a large diagram, or moving the mouse while the diagrams are synchronized, no longer leaves pieces of earlier frames on screen – white blocks over the diagram, a strip of it repeated below, ghost cursors that stayed where the mouse had been. The IDE's embedded browser copied only the last of several quickly drawn frames, so the page now repaints the whole view while something moves.
- Tiny layout shifts are no longer reported as moves. A shape, label or bend point that shifted by at most 5 px – typically a modeller rounding coordinates or re-placing labels when it saves – is left out of the *Moved* count, the markers and the change list. A changed number of bend points and an expanded or collapsed subprocess are still reported.

### Fixed
- The *BPMN diagram* view of a diff shown in a modal dialog no longer stays empty until the dialog is closed.

## [1.2.0]

### Added
- A collapsed subprocess with changes inside is marked with a dashed outline and a badge counting them, coloured by the most important kind of change inside, and while synchronized both diagrams drill in and out of subprocesses together.

### Fixed
- Changes inside collapsed subprocesses can be reached. F7 and the change list open the subprocess and centre the element instead of scrolling the top-level diagram to an empty spot, and editing the XML no longer throws you out of the subprocess you are looking at.
- A renamed or moved diagram keeps its history. The revision chooser lists the commits from before the rename, and an older revision is read under the name the file had then, instead of the file being reported as missing and every element as added. The rename is followed before it is committed too, so renaming or moving the file in the IDE and comparing with HEAD or picking an older commit still shows what changed. The label of such a revision says which name was used. A diagram copied from another one is still shown as new, not compared with the file it was copied from.
- The synchronized ghost cursor no longer leaves a trail of half-drawn circles over the diagram as it moves.

## [1.1.1]

### Changed
- Diagrams are rendered with `bpmn-js` 18.31, which fixes the layout of external labels and of long element names.

### Fixed
- An attribute that was added or removed is shown the right way round in the badge tooltip, the change list and the Markdown export. An added attribute appeared as if it had been removed (`"New" → ∅`), and a removed one as changed to `"0"`; now they read `∅ → "New"` and `"Old" → ∅`. The fix comes with `bpmn-js-differ` 4.0, which reports old and new values correctly, so the plugin no longer swaps them itself.

## [1.1.0]

### Added
- The BPMN view is available in every IDE diff window — the commit dialog, the Git log, *Compare with Branch*, *Compare Two Files*. Pick **BPMN diagram** in the diff tool selector; the text diff stays the default. This is also the only way to compare two revisions of a diagram with each other, which the editor tab cannot do.
- Changes inside `extensionElements` are reported too — Camunda execution listeners, input/output mappings and form fields, and Zeebe task definitions. `bpmn-js-differ` ignores them, so until now an edit that touched only a Camunda listener showed no change at all.
- **F7** / **Shift+F7** step through the visible changes, wrapping around and skipping kinds hidden by a filter chip; the change list highlights where you are, the top bar has the same two buttons, and Escape closes the list.
- Navigation between the diagram and the XML: double-click an element to open the editor with the caret on it, and **Follow caret** (off by default) does the reverse, selecting the element the caret is in.
- **Export**: the change list as Markdown into the clipboard, ready for a pull request and honouring the filter chips, or the left diagram as SVG or PNG with the change markers included.

### Changed
- The compared revision reloads by itself after a commit, checkout, fetch or rebase, instead of showing the previous content until Refresh was pressed.

### Fixed
- Tooltips in the diff view are shown at last. None of them had ever been visible — not on the top bar buttons or the filter chips, and not on the change badges, even though the badge tooltip listing the changed attributes is a documented feature. Inside JCEF a native tooltip only appears if the host draws it, so the view now draws its own.

## [1.0.1]

### Added
- Zoom controls in the toolbar (zoom in/out, 100 %, fit). With synchronization on, zooming one side is enough — the other follows, so both diagrams keep showing the same region.

## [1.0.0]

### Added
- Side-by-side comparison of a BPMN file with any Git revision — branch, tag, commit touching the file, or a revision expression such as `HEAD~3`.
- Highlighting of added, removed, changed and moved elements, with filter chips and a change list that centres an element on click.
- Optional synchronization of mouse cursor, hover and pan/zoom between both diagrams.
