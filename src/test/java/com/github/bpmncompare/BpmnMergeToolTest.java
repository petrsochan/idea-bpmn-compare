package com.github.bpmncompare;

import com.intellij.diff.merge.MergeContext;
import com.intellij.diff.merge.MergeRequest;
import com.intellij.diff.merge.MergeTool;
import org.jetbrains.annotations.NotNull;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;

class BpmnMergeToolTest {

    /** A merge tool that only stands for itself; {@code canShow} is decided by the test's predicate. */
    private static MergeTool tool() {
        return new MergeTool() {
            @Override
            public @NotNull MergeViewer createComponent(@NotNull MergeContext context, @NotNull MergeRequest request) {
                throw new UnsupportedOperationException();
            }

            @Override
            public boolean canShow(@NotNull MergeContext context, @NotNull MergeRequest request) {
                throw new UnsupportedOperationException();
            }
        };
    }

    @Test
    void skipsItselfAndPicksTheFirstToolThatCanShow() {
        MergeTool bpmn = new BpmnMergeTool();
        MergeTool cannot = tool();
        MergeTool text = tool();
        MergeTool other = tool();
        Set<MergeTool> able = Set.of(bpmn, text, other);

        assertSame(text, BpmnMergeTool.delegate(List.of(bpmn, cannot, text, other), able::contains));
    }

    @Test
    void noDelegateWhenNothingElseCanShow() {
        MergeTool bpmn = new BpmnMergeTool();
        MergeTool cannot = tool();
        Set<MergeTool> able = Set.of(bpmn);

        assertNull(BpmnMergeTool.delegate(List.of(bpmn, cannot), able::contains));
    }

    @SuppressWarnings("unchecked")
    private static <T> T stub(Class<T> type, java.util.function.BiFunction<java.lang.reflect.Method, Object[], Object> answer) {
        return (T) java.lang.reflect.Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type},
                (proxy, method, args) -> answer.apply(method, args));
    }

    @Test
    void aMergeRequestOfAnotherFileIsNotShownByTheMergeTool() {
        com.intellij.diff.contents.DocumentContent output = stub(com.intellij.diff.contents.DocumentContent.class,
                (m, a) -> m.getName().equals("getHighlightFile") ? new com.intellij.testFramework.LightVirtualFile("a.xml") : null);
        com.intellij.diff.merge.TextMergeRequest request = new com.intellij.diff.merge.TextMergeRequest() {
            @Override
            public java.util.List<String> getContentTitles() {
                return java.util.List.of();
            }

            @Override
            public String getTitle() {
                return "";
            }

            @Override
            public void applyResult(com.intellij.diff.merge.MergeResult result) {
            }

            @Override
            public java.util.List<com.intellij.diff.contents.DocumentContent> getContents() {
                return java.util.List.of();
            }

            @Override
            public com.intellij.diff.contents.DocumentContent getOutputContent() {
                return output;
            }
        };
        MergeContext context = new MergeContext() {
            @Override
            public com.intellij.openapi.project.Project getProject() {
                return stub(com.intellij.openapi.project.Project.class, (m, a) -> null);
            }

            @Override
            public boolean isFocusedInWindow() {
                return false;
            }

            @Override
            public void requestFocusInWindow() {
            }

            @Override
            public void finishMerge(com.intellij.diff.merge.MergeResult result) {
            }
        };

        org.junit.jupiter.api.Assertions.assertFalse(new BpmnMergeTool().canShow(context, request));
    }
}
