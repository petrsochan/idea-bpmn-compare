package com.github.bpmncompare;

import com.intellij.openapi.Disposable;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.Editor;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.ScrollType;
import com.intellij.openapi.editor.event.CaretEvent;
import com.intellij.openapi.editor.event.CaretListener;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.fileEditor.FileEditor;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.fileEditor.OpenFileDescriptor;
import com.intellij.openapi.fileEditor.TextEditor;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.util.Alarm;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/**
 * Between the diagrams and the XML of the file: a double-click opens the editor on an element, <i>Follow caret</i>
 * selects the element the caret is in, and in a conflict the element stepped to gets the caret.
 *
 * <p>Plain text positions through {@link BpmnXmlLocator}, so it needs no PSI and no read action.
 */
final class XmlNavigation {

    private static final int CARET_UPDATE_DELAY_MS = 250;

    private final Project project;
    private final @Nullable VirtualFile file;
    private final DiagramKind kind;
    private final BooleanSupplier followCaret;
    private final Consumer<String> selectInDiagrams;
    /** Dragging the caret must not flood JCEF with one call per position. */
    private final Alarm caretAlarm;
    /** The caret is being moved by the diagrams, not by the user. */
    private boolean revealing;

    /**
     * @param followCaret      whether <i>Follow caret</i> is on
     * @param selectInDiagrams selects the element with the given id in the diagrams; called on the EDT
     */
    XmlNavigation(Project project, @Nullable VirtualFile file, DiagramKind kind, Disposable parent,
                  BooleanSupplier followCaret, Consumer<String> selectInDiagrams) {
        this.project = project;
        this.file = file;
        this.kind = kind;
        this.followCaret = followCaret;
        this.selectInDiagrams = selectInDiagrams;
        this.caretAlarm = new Alarm(Alarm.ThreadToUse.SWING_THREAD, parent);
    }

    @Nullable Document document() {
        return file == null ? null : FileDocumentManager.getInstance().getDocument(file);
    }

    /**
     * With <i>Follow caret</i> on, moving the caret in the XML selects the element it is inside, which
     * pairs with the double-click navigation in the other direction.
     */
    void followCaretIn(Document document, Disposable parent) {
        EditorFactory.getInstance().getEventMulticaster().addCaretListener(new CaretListener() {
            @Override
            public void caretPositionChanged(@NotNull CaretEvent event) {
                if (revealing || event.getEditor().getDocument() != document || !followCaret.getAsBoolean()) {
                    return;
                }
                int offset = event.getEditor().getCaretModel().getOffset();
                caretAlarm.cancelAllRequests();
                caretAlarm.addRequest(() -> selectElementAt(document, offset), CARET_UPDATE_DELAY_MS);
            }
        }, parent);
    }

    private void selectElementAt(Document document, int offset) {
        // a DMN table keeps its cells in child elements without an own position in the diagrams
        String id = kind == DiagramKind.DMN
                ? BpmnXmlLocator.enclosingIdAt(document.getText(), offset)
                : BpmnXmlLocator.elementIdAt(document.getText(), offset);
        if (id != null) {
            selectInDiagrams.accept(id);
        }
    }

    /** Opens the text editor of the file with the caret on the element carrying {@code id}. */
    void openXml(String id) {
        Document document = document();
        if (document == null || file == null) {
            return;
        }
        int offset = BpmnXmlLocator.offsetOfElement(document.getText(), id);
        if (offset >= 0) {
            new OpenFileDescriptor(project, file, offset).navigate(true);
        }
    }

    /**
     * Puts the caret of the file's text editors on the element {@code id} - in a conflict, with <i>Follow
     * caret</i> on, the other direction of following the caret. The focus stays in the diagrams, and nothing is
     * selected: the file is the working copy, where a selection would be typed over.
     */
    void revealInEditor(String id) {
        Document document = document();
        if (!followCaret.getAsBoolean() || document == null || file == null) {
            return;
        }
        for (FileEditor editor : FileEditorManager.getInstance(project).getAllEditors(file)) {
            if (!(editor instanceof TextEditor text)) {
                continue;
            }
            Editor xml = text.getEditor();
            int offset = BpmnXmlLocator.revealOffset(document.getText(), xml.getCaretModel().getOffset(), id);
            if (offset < 0) {
                continue;
            }
            // the diagrams show the element already; the caret moved by them must not select it again
            revealing = true;
            try {
                xml.getSelectionModel().removeSelection();
                xml.getCaretModel().moveToOffset(offset);
            } finally {
                revealing = false;
            }
            xml.getScrollingModel().scrollToCaret(ScrollType.CENTER);
        }
    }
}
