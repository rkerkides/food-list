"use client";

import * as React from "react";
import { Alert } from "./alert";

/** A form's error. Forms are taller than a phone, so it brings itself into view. */
export function FormError({ title, children }: { title?: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    ref.current?.scrollIntoView({ block: "center" });
  }, [children]);
  return (
    <div ref={ref} className="scroll-m-24">
      <Alert variant="error" title={title}>
        {children}
      </Alert>
    </div>
  );
}
