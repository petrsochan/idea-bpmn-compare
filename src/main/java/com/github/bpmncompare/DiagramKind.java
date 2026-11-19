package com.github.bpmncompare;

/** The kind of diagram a file holds; decides the tab name and which host call fills the page. */
enum DiagramKind {
    BPMN("BPMN Diff", "setDiagrams"),
    DMN("DMN Diff", "setDmn");

    private final String tabName;
    private final String setCall;

    DiagramKind(String tabName, String setCall) {
        this.tabName = tabName;
        this.setCall = setCall;
    }

    String tabName() {
        return tabName;
    }

    String setCall() {
        return setCall;
    }
}
