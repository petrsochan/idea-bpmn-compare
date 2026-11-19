package com.github.bpmncompare;

import com.intellij.openapi.actionSystem.ActionUpdateThread;
import com.intellij.openapi.actionSystem.AnAction;
import com.intellij.openapi.actionSystem.AnActionEvent;
import com.intellij.openapi.actionSystem.CommonDataKeys;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import org.jetbrains.annotations.NotNull;

/** Opens the "BPMN Diff" or "DMN Diff" tab of the selected file. */
public final class CompareWithRevisionAction extends AnAction implements DumbAware {

    @Override
    public void update(@NotNull AnActionEvent e) {
        VirtualFile file = e.getData(CommonDataKeys.VIRTUAL_FILE);
        e.getPresentation().setEnabledAndVisible(e.getProject() != null && BpmnFiles.isSupported(file));
    }

    @Override
    public @NotNull ActionUpdateThread getActionUpdateThread() {
        return ActionUpdateThread.BGT;
    }

    @Override
    public void actionPerformed(@NotNull AnActionEvent e) {
        Project project = e.getProject();
        VirtualFile file = e.getData(CommonDataKeys.VIRTUAL_FILE);
        if (project == null || !BpmnFiles.isSupported(file)) {
            return;
        }
        FileEditorManager manager = FileEditorManager.getInstance(project);
        openFile(manager, file);
        manager.setSelectedEditor(file, BpmnCompareEditorProvider.ID);
    }

    /**
     * Deprecated in 2026.3 for the non-blocking {@code requestOpenFile(file, FileEditorOpenRequest)},
     * which does not exist in 2026.2 - there {@code requestOpenFile} has another signature. Switch to
     * it once pluginSinceBuild is 263 or later.
     */
    @SuppressWarnings("deprecation")
    private static void openFile(FileEditorManager manager, VirtualFile file) {
        manager.openFile(file, true);
    }
}
