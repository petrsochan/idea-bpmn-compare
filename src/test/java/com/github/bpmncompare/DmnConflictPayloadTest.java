package com.github.bpmncompare;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class DmnConflictPayloadTest {

    @Test
    @SuppressWarnings("unchecked")
    void theWorkingCopySideCarriesTheConflictWithTheFilesLabel() {
        Map<String, Object> payload = BpmnComparePanel.dmnConflictPayload("working copy · loan.dmn");

        Map<String, Object> left = (Map<String, Object>) payload.get("left");
        assertEquals(Boolean.TRUE, left.get("conflict"));
        assertEquals("working copy · loan.dmn", left.get("label"));
        assertEquals(BpmnComparePanel.DMN_CONFLICT_MESSAGE, left.get("message"));
        assertNull(left.get("xml"));
        assertNull(left.get("error"));

        Map<String, Object> right = (Map<String, Object>) payload.get("right");
        assertNotEquals(Boolean.TRUE, right.get("conflict"));
        assertNull(right.get("xml"));
    }
}
