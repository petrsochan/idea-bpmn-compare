package com.github.bpmncompare;

import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.fileChooser.FileChooserFactory;
import com.intellij.openapi.fileChooser.FileSaverDescriptor;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.Messages;
import com.intellij.openapi.vfs.VfsUtil;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.openapi.vfs.VirtualFileWrapper;
import org.jetbrains.annotations.Nullable;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.Locale;

/** Saving what the page exported (SVG, PNG) to a file the user picks. */
final class ExportFiles {

    private static final Logger LOG = Logger.getInstance(ExportFiles.class);

    private ExportFiles() {
    }

    /**
     * Asks for a target file and writes the exported bytes there.
     *
     * @param file the diagram's file, which names the suggested target; {@code null} for content without a file
     */
    static void save(Project project, @Nullable VirtualFile file, String extension, byte[] bytes) {
        String upper = extension.toUpperCase(Locale.ROOT);
        FileSaverDescriptor descriptor =
                new FileSaverDescriptor("Export Diagram", "Save the diagram as " + upper, extension);
        String name = (file == null ? "diagram" : file.getNameWithoutExtension()) + "-diff." + extension;
        VirtualFileWrapper target = FileChooserFactory.getInstance()
                .createSaveFileDialog(descriptor, project)
                .save((VirtualFile) null, name);
        if (target == null) {
            return;
        }
        Path path = target.getFile().toPath();
        try {
            Files.write(path, bytes);
            VfsUtil.markDirtyAndRefresh(true, false, false, target.getVirtualFile());
        } catch (IOException e) {
            LOG.warn("Cannot write " + path, e);
            Messages.showErrorDialog(project, "Cannot write " + path + ": " + e.getMessage(), "BPMN Compare");
        }
    }

    /** The bytes of a {@code data:} URL, or of plain Base64. */
    static byte[] decodeDataUrl(String dataUrl) {
        int comma = dataUrl.indexOf(',');
        return Base64.getDecoder().decode(comma < 0 ? dataUrl : dataUrl.substring(comma + 1));
    }
}
