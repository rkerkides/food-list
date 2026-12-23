"use client";

import { cn } from "@/lib/utils/cn";
import * as React from "react";

/** Lets the control inside a Field be named by its visible label and described by its hint. */
const FieldContext = React.createContext<{ id: string; hintId?: string } | null>(null);

function useFieldProps(id: string | undefined, props: React.AriaAttributes) {
  const field = React.useContext(FieldContext);
  return {
    // A control with its own accessible name keeps it.
    id: id ?? (props["aria-label"] ? undefined : field?.id),
    "aria-describedby": props["aria-describedby"] ?? field?.hintId,
  };
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, id, ...props }, ref) {
    const field = useFieldProps(id, props);
    return (
      <input
        ref={ref}
        className={cn(
          "h-11 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-3.5 text-base text-ink sm:text-sm placeholder:text-ink-muted shadow-[inset_0_1px_1px_oklch(0.4_0.03_60_/_0.03)]",
          "transition-[border-color,box-shadow,background-color] focus:border-clay-400 focus:bg-white focus:outline-none focus-visible:outline-none focus:ring-3 focus:ring-clay-100",
          "disabled:cursor-not-allowed disabled:opacity-60",
          className,
        )}
        {...props}
        {...field}
      />
    );
  },
);

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, id, ...props }, ref) {
  const field = useFieldProps(id, props);
  return (
    <textarea
      ref={ref}
      className={cn(
        "w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-base text-ink sm:text-sm placeholder:text-ink-muted",
        "transition-[border-color,box-shadow,background-color] focus:border-clay-400 focus:bg-white focus:outline-none focus:ring-3 focus:ring-clay-100",
        className,
      )}
      {...props}
      {...field}
    />
  );
});

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(function Select({ className, children, id, ...props }, ref) {
  const field = useFieldProps(id, props);
  return (
    <div className="relative">
      <select
        ref={ref}
        className={cn(
          "h-11 w-full min-w-0 appearance-none truncate rounded-xl border border-line-strong bg-surface px-3.5 pr-9 text-base text-ink sm:text-sm",
          "transition-[border-color,box-shadow,background-color] focus:border-clay-400 focus:bg-white focus:outline-none focus:ring-3 focus:ring-clay-100",
          className,
        )}
        {...props}
        {...field}
      >
        {children}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
      >
        <path
          d="M6 8l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
});

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("text-xs font-semibold tracking-wide text-ink-soft uppercase", className)}
      {...props}
    />
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const id = React.useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const context = React.useMemo(() => ({ id, hintId }), [id, hintId]);
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <FieldContext.Provider value={context}>{children}</FieldContext.Provider>
      {hint ? (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
