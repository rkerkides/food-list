"use client";

import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";

export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-md space-y-4 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-red-50 text-red-700">
          <AlertTriangle className="size-6" />
        </span>
        <h1 className="font-display text-3xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-ink-muted text-pretty">
          This screen could not be loaded. Nothing you saved is lost. Try again, or go back home.
        </p>
        <div className="flex justify-center gap-2">
          <Button onClick={reset}>Try again</Button>
          <Button asChild variant="outline">
            {/* A full load, so a broken page state is not carried along. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">Home</a>
          </Button>
        </div>
      </div>
    </div>
  );
}
