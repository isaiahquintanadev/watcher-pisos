"use client";

import { useState, useTransition, type ReactNode } from "react";

export function FeedbackForm({ children, action, label, className }: {
  children: ReactNode; action: (data: FormData) => Promise<void>; label: string; className?: string;
}) {
  const [feedback, setFeedback] = useState("");
  const [pending, start] = useTransition();
  return <form className={className ?? "stack"} onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    start(async () => {
      try {
        await action(data);
        setFeedback("Cambios guardados");
      } catch {
        setFeedback("No se pudieron guardar los cambios. Revisa los datos e inténtalo otra vez.");
      }
    });
  }}>
    {children}
    <div className="form-end">
      <button className="button accent" disabled={pending}>{pending ? "Guardando…" : label}</button>
      <span role="status">{feedback}</span>
    </div>
  </form>;
}
