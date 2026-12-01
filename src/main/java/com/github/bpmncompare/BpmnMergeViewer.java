package com.github.bpmncompare;

import com.intellij.diff.contents.DocumentContent;
import com.intellij.diff.merge.MergeResult;
import com.intellij.diff.merge.MergeTool;
import com.intellij.diff.merge.TextMergeRequest;
import com.intellij.icons.AllIcons;
import com.intellij.ide.DataManager;
import com.intellij.openapi.actionSystem.ActionUiKind;
import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.actionSystem.ToggleAction;
import com.intellij.openapi.actionSystem.ex.ActionUtil;
import com.intellij.openapi.diff.DiffBundle;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.ScrollType;
import com.intellij.openapi.editor.event.CaretEvent;
import com.intellij.openapi.editor.event.CaretListener;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.util.Disposer;
import com.intellij.openapi.util.text.StringUtil;
import com.intellij.ui.OnePixelSplitter;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.*;
import java.util.ArrayList;
import java.util.List;

/**
 * The merge window's content for a BPMN file: the diagrams above the text merge, in a splitter whose
 * position is remembered. Everything that resolves the merge is the text merge's.
 */
final class BpmnMergeViewer implements MergeTool.MergeViewer {

    private static final String SPLITTER_KEY = "bpmnCompare.mergeSplitter";
    private static final float DEFAULT_DIAGRAMS_PROPORTION = 0.4f;
    private static final String ACTION_PLACE = "BpmnMergeDiagrams";

    private final MergeTool.MergeViewer text;
    private final DiagramKind kind;
    private final Document result;
    /** The caret is being moved by the diagrams, not by the user. */
    private boolean revealing;
    private final BpmnMergePanel diagrams;
    /** The text merge's own "Apply All Non-Conflicting Changes", found in its toolbar by {@link #init()}. */
    private @Nullable AnAction applyAllNonConflicting;
    private final OnePixelSplitter splitter = new OnePixelSplitter(true, SPLITTER_KEY, DEFAULT_DIAGRAMS_PROPORTION);

    /** The viewer of a merge request; ours, base and theirs are read once, as they do not change during it. */
    static BpmnMergeViewer of(TextMergeRequest request, DiagramKind kind, MergeTool.MergeViewer text) {
        List<String> sideTexts = request.getContents().stream()
                .map(DocumentContent::getDocument)
                .map(Document::getText)
                .toList();
        return new BpmnMergeViewer(sideTexts, request.getContentTitles(), request.getOutputContent().getDocument(),
                kind, text);
    }

    /**
     * @param sideTexts ours, base and theirs
     * @param titles    their titles
     * @param result    the result document the text merge edits
     * @param kind      BPMN or DMN
     * @param text      the text merge it wraps
     */
    BpmnMergeViewer(List<String> sideTexts, List<String> titles, Document result, DiagramKind kind,
                    MergeTool.MergeViewer text) {
        this.text = text;
        this.kind = kind;
        this.result = result;
        this.diagrams = new BpmnMergePanel(sideTexts, titles, result, kind, this::revealInResult,
                new BpmnMergePanel.TakeAll(this::canTakeAllNonConflicting, this::takeAllNonConflicting));
        splitter.setSecondComponent(text.getComponent());

        // the other direction: the caret in the result column selects its element in the diagrams
        EditorFactory.getInstance().getEventMulticaster().addCaretListener(new CaretListener() {
            @Override
            public void caretPositionChanged(@NotNull CaretEvent event) {
                Editor editor = event.getEditor();
                if (!revealing && editor.getDocument() == result && isInTextMerge(editor)) {
                    diagrams.caretMovedInResult(editor.getCaretModel().getOffset());
                }
            }
        }, diagrams);
    }

    private boolean isInTextMerge(Editor editor) {
        return SwingUtilities.isDescendingFrom(editor.getComponent(), text.getComponent());
    }

    @Override
    public @NotNull JComponent getComponent() {
        return splitter;
    }

    @Override
    public @Nullable JComponent getPreferredFocusedComponent() {
        return text.getPreferredFocusedComponent();
    }

    @Override
    public @NotNull MergeTool.ToolbarComponents init() {
        MergeTool.ToolbarComponents components = text.init();
        List<AnAction> actions = new ArrayList<>();
        if (components.toolbarActions != null) {
            actions.addAll(components.toolbarActions);
        }
        applyAllNonConflicting = findApplyAllNonConflicting(actions);
        actions.add(new ToggleDiagramsAction());
        components.toolbarActions = actions;
        showDiagrams(BpmnCompareSettings.isMergeDiagramsVisible());
        return components;
    }

    @Override
    public @Nullable Action getResolveAction(@NotNull MergeResult result) {
        return text.getResolveAction(result);
    }

    /**
     * The text merge's toolbar has Apply Non-Conflicting Changes for the left side, all and the right side, each
     * bound to its viewer. The platform names no API for them, so the one for all is told by its class name and
     * its text; when that ever changes, the diagrams just offer no button.
     */
    static @Nullable AnAction findApplyAllNonConflicting(List<AnAction> actions) {
        String all = DiffBundle.message("action.merge.apply.non.conflicts.all.text");
        for (AnAction action : actions) {
            if ("ApplyNonConflictsAction".equals(action.getClass().getSimpleName())
                    && all.equals(action.getTemplateText())) {
                return action;
            }
        }
        return null;
    }

    boolean canTakeAllNonConflicting() {
        return applyAllNonConflicting != null;
    }

    /**
     * Applies every non-conflicting change, as the text merge's own action does - so the text merge counts them
     * as processed, which the diagrams editing the result themselves could not achieve.
     */
    void takeAllNonConflicting() {
        if (applyAllNonConflicting == null) {
            return;
        }
        AnActionEvent event = AnActionEvent.createEvent(applyAllNonConflicting,
                DataManager.getInstance().getDataContext(text.getComponent()),
                applyAllNonConflicting.getTemplatePresentation().clone(), ACTION_PLACE, ActionUiKind.NONE, null);
        // like a click on the toolbar button: only when the text merge has something to apply
        ActionUtil.updateAction(applyAllNonConflicting, event);
        if (event.getPresentation().isEnabled()) {
            ActionUtil.performAction(applyAllNonConflicting, event);
        }
    }

    /**
     * Puts the caret of the result column on the element {@code id} and scrolls it into the middle. The result
     * column is the editor of the result document inside this window's text merge; an element the result does
     * not have (yet) moves nothing.
     */
    void revealInResult(String id) {
        int offset = BpmnXmlLocator.offsetOfElement(result.getText(), id);
        if (offset < 0) {
            return;
        }
        for (Editor editor : EditorFactory.getInstance().getEditors(result)) {
            if (isInTextMerge(editor)) {
                // the focus stays in the diagrams, where F7 keeps stepping; a caret alone is not drawn in an
                // editor without focus, the selected line is
                int line = result.getLineNumber(offset);
                diagrams.caretPlacedOn(id);
                revealing = true;
                try {
                    editor.getCaretModel().moveToOffset(offset);
                    editor.getSelectionModel().setSelection(result.getLineStartOffset(line), result.getLineEndOffset(line));
                } finally {
                    revealing = false;
                }
                editor.getScrollingModel().scrollToCaret(ScrollType.CENTER);
                return;
            }
        }
    }

    boolean diagramsShown() {
        return splitter.getFirstComponent() != null;
    }

    void showDiagrams(boolean show) {
        if (show == diagramsShown()) {
            return;
        }
        if (show) {
            splitter.setFirstComponent(diagrams);
            diagrams.activate();
            diagrams.setLive(true);
        } else {
            diagrams.setLive(false);
            splitter.setFirstComponent(null);
        }
        splitter.revalidate();
        splitter.repaint();
    }

    @Override
    public void dispose() {
        Disposer.dispose(text);
        Disposer.dispose(diagrams);
    }

    private final class ToggleDiagramsAction extends ToggleAction implements DumbAware {

        ToggleDiagramsAction() {
            super("Show " + StringUtil.capitalizeWords(kind.displayName(), true),
                    "Show the " + kind.displayName() + " of ours, the result and theirs above the text merge",
                    AllIcons.Actions.Preview);
        }

        @Override
        public @NotNull ActionUpdateThread getActionUpdateThread() {
            return ActionUpdateThread.EDT;
        }

        @Override
        public boolean isSelected(@NotNull AnActionEvent e) {
            return diagramsShown();
        }

        @Override
        public void setSelected(@NotNull AnActionEvent e, boolean state) {
            BpmnCompareSettings.setMergeDiagramsVisible(state);
            showDiagrams(state);
        }
    }
}
