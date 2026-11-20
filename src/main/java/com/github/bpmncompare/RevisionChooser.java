package com.github.bpmncompare;

import com.intellij.icons.AllIcons;
import com.intellij.openapi.fileChooser.FileChooser;
import com.intellij.openapi.fileChooser.FileChooserDescriptor;
import com.intellij.openapi.fileChooser.FileChooserDescriptorFactory;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.Task;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.Messages;
import com.intellij.openapi.ui.popup.JBPopupFactory;
import com.intellij.openapi.ui.popup.ListSeparator;
import com.intellij.openapi.ui.popup.PopupStep;
import com.intellij.openapi.ui.popup.util.BaseListPopupStep;
import com.intellij.openapi.util.text.StringUtil;
import com.intellij.openapi.vcs.VcsException;
import com.intellij.openapi.vfs.VirtualFile;
import git4idea.repo.GitRepository;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.*;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * The <i>Compare with</i> button of the editor tab: lists the branches, tags and commits of the file in a popup,
 * or asks for any revision expression, and hands the choice over.
 */
final class RevisionChooser {

    private final Project project;
    private final VirtualFile file;
    private final JButton button;
    private final Supplier<@Nullable RevisionItem> current;
    private final Consumer<RevisionItem> onChosen;
    private final Consumer<VirtualFile> onOtherFile;

    /**
     * @param current     the revision shown now, preselected in the popup
     * @param onChosen    called on the EDT with the revision picked
     * @param onOtherFile called on the EDT with the file picked under <i>Other file…</i>
     */
    RevisionChooser(Project project, VirtualFile file, JButton button, Supplier<@Nullable RevisionItem> current,
                    Consumer<RevisionItem> onChosen, Consumer<VirtualFile> onOtherFile) {
        this.project = project;
        this.file = file;
        this.button = button;
        this.current = current;
        this.onChosen = onChosen;
        this.onOtherFile = onOtherFile;
    }

    /** Reads the revisions in the background and shows them under the button. */
    void choose() {
        button.setEnabled(false);
        new Task.Backgroundable(project, "Loading Git revisions", true) {
            private List<RevisionItem> items;
            private String error;

            @Override
            public void run(@NotNull ProgressIndicator indicator) {
                GitRepository repo = GitRevisions.repositoryFor(project, file);
                if (repo == null) {
                    error = "The file is not under Git version control.";
                    return;
                }
                try {
                    items = GitRevisions.listRevisions(project, repo, file);
                } catch (VcsException e) {
                    error = e.getMessage();
                }
            }

            @Override
            public void onFinished() {
                button.setEnabled(true);
            }

            @Override
            public void onSuccess() {
                if (error != null) {
                    Messages.showErrorDialog(project, error, "BPMN Compare");
                } else if (button.isShowing()) {
                    showPopup(items);
                }
            }
        }.queue();
    }

    private void showPopup(List<RevisionItem> items) {
        BaseListPopupStep<RevisionItem> step = new BaseListPopupStep<>("Compare With", items) {
            @Override
            public @NotNull String getTextFor(RevisionItem item) {
                return item.label();
            }

            @Override
            public Icon getIconFor(RevisionItem item) {
                return switch (item.group()) {
                    case HEAD, LOCAL, REMOTE -> AllIcons.Vcs.Branch;
                    case TAG -> AllIcons.Nodes.Tag;
                    case COMMIT -> AllIcons.Actions.Commit;
                    case CUSTOM -> item == RevisionItem.OTHER_FILE ? AllIcons.Actions.MenuOpen : AllIcons.Actions.Edit;
                };
            }

            @Override
            public ListSeparator getSeparatorAbove(RevisionItem item) {
                int index = getValues().indexOf(item);
                RevisionItem previous = index > 0 ? getValues().get(index - 1) : null;
                if (item.group().title != null && (previous == null || previous.group() != item.group())) {
                    return new ListSeparator(item.group().title);
                }
                return null;
            }

            @Override
            public int getDefaultOptionIndex() {
                RevisionItem shown = current.get();
                for (int i = 0; i < getValues().size(); i++) {
                    if (getValues().get(i).equals(shown)) {
                        return i;
                    }
                }
                return 0;
            }

            @Override
            public boolean isSpeedSearchEnabled() {
                return true;
            }

            @Override
            public PopupStep<?> onChosen(RevisionItem item, boolean finalChoice) {
                return doFinalStep(() -> {
                    if (item == RevisionItem.OTHER_FILE) {
                        chooseOtherFile();
                    } else if (item.revision() == null) {
                        askForRevision();
                    } else {
                        RevisionChooser.this.onChosen.accept(item);
                    }
                });
            }
        };
        JBPopupFactory.getInstance().createListPopup(step, 25).showUnderneathOf(button);
    }

    /** Another diagram of the same kind - a BPMN file is compared with a BPMN file - chosen in the project. */
    private void chooseOtherFile() {
        DiagramKind kind = BpmnFiles.kindOf(file);
        FileChooserDescriptor descriptor = FileChooserDescriptorFactory.singleFile()
                .withTitle("Compare With File")
                .withDescription("A " + (kind == DiagramKind.DMN ? "DMN" : "BPMN") + " file to compare " + file.getName() + " with")
                .withFileFilter(candidate -> BpmnFiles.kindOf(candidate) == kind && !candidate.equals(file));
        VirtualFile chosen = FileChooser.chooseFile(descriptor, project, file.getParent());
        if (chosen != null) {
            onOtherFile.accept(chosen);
        }
    }

    private void askForRevision() {
        String input = Messages.showInputDialog(project,
                "Commit hash, branch, tag or any Git revision expression:",
                "Compare With Revision", null);
        if (!StringUtil.isEmptyOrSpaces(input)) {
            onChosen.accept(RevisionItem.custom(input.trim()));
        }
    }
}
