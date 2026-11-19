package com.github.bpmncompare;

import com.intellij.openapi.vfs.VirtualFile;
import org.jetbrains.annotations.Nullable;

import java.util.Locale;

final class BpmnFiles {

    private BpmnFiles() {
    }

    /** BPMN only - the merge tool relies on that. */
    static boolean isBpmn(@Nullable VirtualFile file) {
        return kindOf(file) == DiagramKind.BPMN;
    }

    static boolean isDmn(@Nullable VirtualFile file) {
        return kindOf(file) == DiagramKind.DMN;
    }

    static boolean isSupported(@Nullable VirtualFile file) {
        return kindOf(file) != null;
    }

    static @Nullable DiagramKind kindOf(@Nullable VirtualFile file) {
        if (file == null || file.isDirectory()) {
            return null;
        }
        String name = file.getName().toLowerCase(Locale.ROOT);
        if (name.endsWith(".bpmn") || name.endsWith(".bpmn2") || name.endsWith(".bpmn20.xml")) {
            return DiagramKind.BPMN;
        }
        if (name.endsWith(".dmn") || name.endsWith(".dmn11.xml")) {
            return DiagramKind.DMN;
        }
        return null;
    }
}
