package com.github.bpmncompare;

import com.intellij.testFramework.LightVirtualFile;
import com.intellij.testFramework.junit5.TestApplication;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@TestApplication
class BpmnFilesTest {

    private static DiagramKind kind(String name) {
        return BpmnFiles.kindOf(new LightVirtualFile(name));
    }

    @Test
    void bpmnExtensions() {
        assertEquals(DiagramKind.BPMN, kind("a.bpmn"));
        assertEquals(DiagramKind.BPMN, kind("a.bpmn2"));
        assertEquals(DiagramKind.BPMN, kind("a.bpmn20.xml"));
    }

    @Test
    void dmnExtensionsAreCaseInsensitive() {
        assertEquals(DiagramKind.DMN, kind("a.dmn"));
        assertEquals(DiagramKind.DMN, kind("A.DMN"));
        assertEquals(DiagramKind.DMN, kind("a.dmn11.xml"));
    }

    @Test
    void otherFilesAreNotSupported() {
        assertNull(kind("a.xml"));
        assertNull(BpmnFiles.kindOf(null));
        assertFalse(BpmnFiles.isSupported(new LightVirtualFile("a.xml")));
        assertTrue(BpmnFiles.isSupported(new LightVirtualFile("a.dmn")));
    }

    @Test
    void directoriesAreNotSupported(@TempDir Path dir) {
        com.intellij.openapi.vfs.VirtualFile directory = com.intellij.openapi.vfs.LocalFileSystem.getInstance()
                .refreshAndFindFileByNioFile(dir);
        assertNull(BpmnFiles.kindOf(directory));
    }

    @Test
    void isBpmnStaysBpmnOnly() {
        assertFalse(BpmnFiles.isBpmn(new LightVirtualFile("a.dmn")));
        assertTrue(BpmnFiles.isBpmn(new LightVirtualFile("a.bpmn")));
        assertTrue(BpmnFiles.isDmn(new LightVirtualFile("a.dmn")));
    }
}
