package com.github.bpmncompare;

import org.jetbrains.annotations.Nullable;

/** The kind of diagram a file holds; decides the tab name and which host calls fill the page. */
enum DiagramKind {
    BPMN("BPMN Diff", "setDiagrams", "setMerge", "setMergeResult", "BPMN diagrams"),
    DMN("DMN Diff", "setDmn", "setDmnMerge", "setDmnMergeResult", "DMN decision tables");

    private final String tabName;
    private final String setCall;
    private final String mergeCall;
    private final String mergeResultCall;
    private final String displayName;

    DiagramKind(String tabName, String setCall, String mergeCall, String mergeResultCall, String displayName) {
        this.tabName = tabName;
        this.setCall = setCall;
        this.mergeCall = mergeCall;
        this.mergeResultCall = mergeResultCall;
        this.displayName = displayName;
    }

    /** Shows ours, base, theirs and the result (or {@code null} for none). */
    String mergeCall() {
        return mergeCall;
    }

    /** Replaces the result of the merge shown. */
    String mergeResultCall() {
        return mergeResultCall;
    }

    /** What the merge window's toolbar and its toggle call the view, e.g. "BPMN diagrams". */
    String displayName() {
        return displayName;
    }

    /**
     * The id the page selects for a caret at {@code offset}: the element whose tag holds it; for DMN the innermost
     * element with an id around it, as a decision table keeps its text in {@code <text>} children of the entries.
     */
    @Nullable String idAt(String xml, int offset) {
        return this == DMN ? BpmnXmlLocator.enclosingIdAt(xml, offset) : BpmnXmlLocator.elementIdAt(xml, offset);
    }

    String tabName() {
        return tabName;
    }

    String setCall() {
        return setCall;
    }
}
