package com.github.bpmncompare;

import com.intellij.openapi.Disposable;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.Task;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.Disposer;
import com.intellij.openapi.vcs.FileStatus;
import com.intellij.openapi.vcs.FileStatusListener;
import com.intellij.openapi.vcs.FileStatusManager;
import com.intellij.openapi.vfs.VirtualFile;
import git4idea.repo.GitRepository;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.util.function.Consumer;

/**
 * The conflict mode of an editor tab: while its file is in conflict, the tab shows ours | base | theirs from the
 * Git index instead of the comparison. Follows the file's status and switches when - and only when - the conflict
 * state changes; the stages are read in the background, only the newest reading counts.
 *
 * <p>All methods run on the EDT.
 */
final class ConflictMode {

    /** What the panel does when the mode changes. */
    interface Callbacks {
        /** The file went into conflict; the stages are being read. */
        void entered();

        /** The stages of the conflict were read; {@link #sides()} has them. */
        void loaded();

        /** The conflict is gone. */
        void left();
    }

    private final Project project;
    private final VirtualFile file;
    private final Callbacks callbacks;
    private final Consumer<Runnable> onEdt;
    private boolean active;
    private @Nullable ConflictStages.Sides sides;
    /** Only the newest loading of the stages counts. */
    private int request;
    private boolean disposed;

    /**
     * @param onEdt runs a callback of the file status listener on the EDT, in the modality of the panel
     */
    ConflictMode(Project project, VirtualFile file, Callbacks callbacks, Consumer<Runnable> onEdt) {
        this.project = project;
        this.file = file;
        this.callbacks = callbacks;
        this.onEdt = onEdt;
    }

    /** Starts following the file's status; enters the conflict at once if the file is in one. */
    void start(Disposable parent) {
        FileStatusManager.getInstance(project).addFileStatusListener(new FileStatusListener() {
            @Override
            public void fileStatusesChanged() {
                onEdt.accept(ConflictMode.this::check);
            }

            @Override
            public void fileStatusChanged(@NotNull VirtualFile changed) {
                if (changed.equals(file)) {
                    onEdt.accept(ConflictMode.this::check);
                }
            }
        }, parent);
        Disposer.register(parent, () -> disposed = true);
        if (isConflicted()) {
            enter();
        }
    }

    boolean active() {
        return active;
    }

    /** The stages once read; {@code null} while they are being read and outside of a conflict. */
    @Nullable ConflictStages.Sides sides() {
        return sides;
    }

    private boolean isConflicted() {
        return FileStatusManager.getInstance(project).getStatus(file) == FileStatus.MERGED_WITH_CONFLICTS;
    }

    private void check() {
        boolean conflicted = isConflicted();
        if (conflicted == active || disposed) {
            return;
        }
        if (conflicted) {
            enter();
        } else {
            active = false;
            sides = null;
            callbacks.left();
        }
    }

    private void enter() {
        active = true;
        sides = null;
        int current = ++request;
        callbacks.entered();

        new Task.Backgroundable(project, "Loading the conflict of " + file.getName(), false) {
            private ConflictStages.Sides read;

            @Override
            public void run(@NotNull ProgressIndicator indicator) {
                GitRepository repository = GitRevisions.repositoryFor(project, file);
                String notUnderGit = "The file is not under Git version control.";
                read = repository != null
                        ? ConflictStages.load(project, repository, file)
                        : new ConflictStages.Sides(DiagramSide.error("Ours", notUnderGit),
                                DiagramSide.error("Base", notUnderGit), DiagramSide.error("Theirs", notUnderGit));
            }

            @Override
            public void onSuccess() {
                if (current != request || !active || disposed) {
                    return;
                }
                sides = read;
                callbacks.loaded();
            }
        }.queue();
    }
}
