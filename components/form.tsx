"use client";
import { useActionState } from "react";
import { submit, Result } from "@/app/actions";
export default function Form({
  op,
  values = {},
  label,
  children,
}: {
  op: string;
  values?: Record<string, string | number>;
  label: string;
  children?: React.ReactNode;
}) {
  const [state, action, busy] = useActionState(submit, {} as Result);
  return (
    <form action={action} className="form">
      <input type="hidden" name="op" value={op} />
      {Object.entries(values).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      {state.error && (
        <p className="err" role="alert">
          {state.error}
        </p>
      )}
      {state.success && <p role="status">{state.success}</p>}
      <button className="btn" disabled={busy}>
        {busy ? "Memproses…" : label}
      </button>
    </form>
  );
}
