package com.github.bpmncompare;

import org.jetbrains.annotations.Nullable;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Maps between a BPMN element id and a position in the XML text.
 *
 * <p>Plain text scanning on purpose: the same code has to serve the working copy, where a PSI tree
 * exists, and the content of a Git revision, where it does not - and it never needs a read action.
 */
final class BpmnXmlLocator {

    /** {@code id="x"} or {@code id='x'}; the back-reference forces matching quotes. */
    private static final String ID_ATTRIBUTE = "\\bid\\s*=\\s*([\"'])";

    private static final Pattern ANY_ID = Pattern.compile(ID_ATTRIBUTE + "(.*?)\\1");

    private BpmnXmlLocator() {
    }

    /**
     * Offset of the opening {@code <} of the element carrying {@code id}, or {@code -1} if there is none.
     *
     * <p>Only a real {@code id} attribute matches: a {@code bpmnElement="id"} reference of a diagram
     * shape does not, and neither does an id that is merely a prefix of another one.
     */
    static int offsetOfElement(String xml, String id) {
        Matcher matcher = Pattern.compile(ID_ATTRIBUTE + Pattern.quote(id) + "\\1").matcher(xml);
        while (matcher.find()) {
            int start = xml.lastIndexOf('<', matcher.start());
            if (start >= 0) {
                return start;
            }
        }
        return -1;
    }

    /**
     * Where to put a caret now at {@code caret} to show the element {@code id}: the element's offset, or
     * {@code -1} when the caret is in that element already (in a conflicted file it may be there twice, and the
     * caret in either one shows it) or the text has no such element.
     */
    static int revealOffset(String xml, int caret, String id) {
        return id.equals(elementIdAt(xml, caret)) ? -1 : offsetOfElement(xml, id);
    }

    /** Id of the element whose opening tag contains {@code offset}, or {@code null} if there is none. */
    static @Nullable String elementIdAt(String xml, int offset) {
        if (xml.isEmpty()) {
            return null;
        }
        int start = xml.lastIndexOf('<', Math.min(offset, xml.length() - 1));
        if (start < 0) {
            return null;
        }
        int end = xml.indexOf('>', start);
        Matcher matcher = ANY_ID.matcher(xml.substring(start, end < 0 ? xml.length() : end));
        return matcher.find() ? matcher.group(2) : null;
    }

    /** A tag, or a comment, CDATA section or processing instruction, which are told apart by group 1. */
    private static final Pattern MARKUP = Pattern.compile(
            "(<!--.*?-->|<!\\[CDATA\\[.*?]]>|<\\?.*?\\?>|<!(?!--)[^>]*>)"
                    + "|<(/?)([^\\s/>]+)((?:\"[^\"]*+\"|'[^']*+'|[^>\"']++)*+)>", Pattern.DOTALL);

    /**
     * Id of the innermost element that contains {@code offset} and carries an {@code id}, or {@code null}.
     * Unlike {@link #elementIdAt} the offset may be in the content of an element, not only in its tag: a
     * DMN decision table keeps its text in {@code <text>} children of the entries.
     */
    static @Nullable String enclosingIdAt(String xml, int offset) {
        java.util.ArrayDeque<String> open = new java.util.ArrayDeque<>();
        Matcher matcher = MARKUP.matcher(xml);
        while (matcher.find() && matcher.start() < offset) {
            if (matcher.group(1) != null) {
                continue;
            }
            boolean closing = !matcher.group(2).isEmpty();
            String attributes = matcher.group(4);
            boolean selfClosing = !closing && attributes.endsWith("/");
            Matcher id = ANY_ID.matcher(attributes);
            String own = id.find() ? id.group(2) : null;
            if (offset < matcher.end()) {
                // inside this very tag
                return closing ? firstNonNull(open) : own != null ? own : firstNonNull(open);
            }
            if (closing) {
                if (!open.isEmpty()) {
                    open.pop();
                }
            } else if (!selfClosing) {
                open.push(own == null ? "" : own);
            }
        }
        return firstNonNull(open);
    }

    private static @Nullable String firstNonNull(java.util.ArrayDeque<String> open) {
        for (String id : open) {
            if (!id.isEmpty()) {
                return id;
            }
        }
        return null;
    }
}
