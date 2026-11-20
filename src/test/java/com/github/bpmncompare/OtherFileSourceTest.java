package com.github.bpmncompare;

import com.intellij.testFramework.LightVirtualFile;
import com.intellij.testFramework.junit5.TestApplication;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** The right side of the editor tab pointed at another file instead of a revision. */
@TestApplication
class OtherFileSourceTest {

    private final LightVirtualFile file = new LightVirtualFile("order.bpmn", "<definitions id=\"mine\"/>");
    private final LightVirtualFile other = new LightVirtualFile("template.bpmn", "<definitions id=\"template\"/>");

    @Test
    void showsTheOtherFilesContentUnderItsName() {
        DiagramSide side = new BpmnContentSource.OtherFile(null, file, other).load();

        assertEquals("<definitions id=\"template\"/>", side.xml());
        assertTrue(side.label().contains("template.bpmn"));
        assertNull(side.error());
    }

    @Test
    void anEmptyFileSaysSo() {
        LightVirtualFile empty = new LightVirtualFile("empty.bpmn", "");

        DiagramSide side = new BpmnContentSource.OtherFile(null, file, empty).load();

        assertNull(side.xml());
        assertNotNull(side.error());
    }

    @Test
    void theChooserButtonNamesTheFile() {
        RevisionItem item = new BpmnContentSource.OtherFile(null, file, other).revision();

        assertEquals("template.bpmn", item.shortLabel());
    }

    @Test
    void aRevisionPickedAfterwardsIsOneOfTheTabsOwnFile() {
        BpmnContentSource revision = new BpmnContentSource.OtherFile(null, file, other).at(RevisionItem.HEAD);

        BpmnContentSource.Revision pinned = assertInstanceOf(BpmnContentSource.Revision.class, revision);
        assertEquals(file, pinned.file());
        assertEquals(RevisionItem.HEAD, pinned.item());
    }
}
