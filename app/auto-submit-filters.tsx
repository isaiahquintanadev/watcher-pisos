"use client";

import { useRef } from "react";

export function AutoSubmitFilters({
  children,
}: {
  children: React.ReactNode;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function submitSoon() {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = setTimeout(() => {
      formRef.current?.requestSubmit();
    }, 350);
  }

  return (
    <form
      ref={formRef}
      action="/"
      className="grid gap-3 p-4 lg:grid-cols-12"
      onChange={submitSoon}
    >
      {children}
    </form>
  );
}
