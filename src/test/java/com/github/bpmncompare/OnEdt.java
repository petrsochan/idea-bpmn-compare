package com.github.bpmncompare;

import com.intellij.testFramework.EdtTestUtil;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.extension.InvocationInterceptor;
import org.junit.jupiter.api.extension.ReflectiveInvocationContext;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.lang.reflect.Method;

/**
 * Runs the tests and the {@code @BeforeEach} / {@code @AfterEach} methods of a class on the EDT, where Swing
 * components and editors must be used. Replaces the platform's {@code RunInEdt}, which is deprecated for new
 * tests in favour of Kotlin coroutines.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@ExtendWith(OnEdt.Interceptor.class)
@interface OnEdt {

    final class Interceptor implements InvocationInterceptor {

        @Override
        public void interceptTestMethod(Invocation<Void> invocation, ReflectiveInvocationContext<Method> context,
                ExtensionContext extension) throws Throwable {
            onEdt(invocation);
        }

        @Override
        public void interceptBeforeEachMethod(Invocation<Void> invocation, ReflectiveInvocationContext<Method> context,
                ExtensionContext extension) throws Throwable {
            onEdt(invocation);
        }

        @Override
        public void interceptAfterEachMethod(Invocation<Void> invocation, ReflectiveInvocationContext<Method> context,
                ExtensionContext extension) throws Throwable {
            onEdt(invocation);
        }

        private static void onEdt(Invocation<Void> invocation) throws Throwable {
            EdtTestUtil.runInEdtAndWait(invocation::proceed);
        }
    }
}
