"use client";

import { respondToCircleInvitationAction } from "@/app/actions/circles";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { CircleInvitation } from "@/lib/services/circles";
import { runAction } from "@/lib/utils/run-action";
import { UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

/** Asks before anything is shared: joining shows your places and visits to everyone in the circle. */
export function CircleInvitations({ invitations }: { invitations: CircleInvitation[] }) {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  if (invitations.length === 0) return null;

  async function respond(circleId: string, accept: boolean) {
    setPending(circleId);
    setError(null);
    const result = await runAction(() => respondToCircleInvitationAction(circleId, accept));
    setPending(null);
    if (!result.ok) setError(result.error);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {error ? <Alert variant="error">{error}</Alert> : null}
      {invitations.map((invitation) => (
        <section
          key={invitation.circleId}
          aria-label={`Invitation to ${invitation.name}`}
          className="flex flex-col gap-4 rounded-2xl border border-clay-200 bg-clay-50 p-4 sm:flex-row sm:items-center"
        >
          <div className="flex min-w-0 flex-1 gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-clay-700">
              <UsersRound className="size-4" />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="font-medium text-ink">
                {invitation.ownerName} invited you to “{invitation.name}”
              </p>
              <p className="text-sm text-ink-soft text-pretty">
                If you join, everyone in the circle can see your places, visits, ratings and notes, and
                you can see theirs. You can leave at any time.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              size="sm"
              className="flex-1 sm:flex-none"
              disabled={pending !== null}
              onClick={() => respond(invitation.circleId, true)}
            >
              Join circle
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="flex-1 sm:flex-none"
              disabled={pending !== null}
              onClick={() => respond(invitation.circleId, false)}
            >
              Decline
            </Button>
          </div>
        </section>
      ))}
    </div>
  );
}
