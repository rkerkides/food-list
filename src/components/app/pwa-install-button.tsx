"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import {
  clearInstallPrompt,
  currentInstallPrompt,
  subscribeToInstallPrompt,
  type InstallPromptEvent,
} from "./pwa-install-state";

/** Shows an explicit install action when the browser has deemed the PWA installable. */
export function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(currentInstallPrompt);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    return subscribeToInstallPrompt(setInstallPrompt);
  }, []);

  const prompt = installPrompt;

  async function install(event: InstallPromptEvent) {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === "accepted" || choice.outcome === "dismissed") clearInstallPrompt();
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => (prompt ? void install(prompt) : setHelpOpen(true))}
        aria-label="Install Trapezi app"
        title="Install Trapezi"
        className="px-2.5 min-[375px]:px-3.5 [@media(display-mode:standalone)]:hidden"
      >
        <Download className="size-3.5" />
        <span className="hidden min-[375px]:inline">Install</span>
      </Button>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">Install Trapezi</DialogTitle>
            <p className="text-sm text-ink-muted">
              Keep your food map in its own app window, with an icon in your dock or home screen.
            </p>
          </DialogHeader>
          <DialogBody className="space-y-3 text-sm text-ink-soft">
            <p>
              <strong className="text-ink">iPhone or iPad:</strong> in Safari, tap Share, then{" "}
              <strong className="text-ink">Add to Home Screen</strong>.
            </p>
            <p>
              <strong className="text-ink">Android or computer:</strong> open the browser menu{" "}
              <strong className="text-ink">⋮</strong> and choose{" "}
              <strong className="text-ink">Install</strong> or{" "}
              <strong className="text-ink">Add to Home screen</strong>. In some versions it is under{" "}
              <strong className="text-ink">Save and share</strong>.
            </p>
            <p className="rounded-xl bg-surface-muted p-3 text-xs text-ink-muted">
              Not listed yet? Reload this page once, then open the menu again.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => setHelpOpen(false)}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
