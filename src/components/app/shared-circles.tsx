"use client";

import {
  createSharedCircleAction,
  deleteSharedCircleAction,
  inviteCircleMemberAction,
  leaveSharedCircleAction,
  removeCircleMemberAction,
  setSharedContentEditingAction,
} from "@/app/actions/circles";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { SharedCircleSummary } from "@/lib/services/circles";
import { runAction } from "@/lib/utils/run-action";
import { Loader2, LogOut, Trash2, UserMinus, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

type ActionResult = { ok: true } | { ok: false; error: string };

export function SharedCircles({
  circles,
  currentUserId,
  sharedContentEditableByGroup,
}: {
  circles: SharedCircleSummary[];
  currentUserId: string;
  sharedContentEditableByGroup: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const busy = pending !== null;

  async function run(key: string, action: () => Promise<ActionResult>, success: string): Promise<boolean> {
    setPending(key);
    setMessage(null);
    const result = await runAction(action);
    setPending(null);
    setMessage(result.ok ? { ok: true, text: success } : { ok: false, text: result.error });
    if (result.ok) router.refresh();
    return result.ok;
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    const created = await run(
      "create",
      () => createSharedCircleAction(name),
      `“${name}” is ready. Invite people with the email they signed up with.`,
    );
    if (created) form.reset();
  }

  async function invite(event: React.FormEvent<HTMLFormElement>, circle: SharedCircleSummary) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get("email") ?? "").trim();
    const invited = await run(
      `invite:${circle.id}`,
      () => inviteCircleMemberAction(circle.id, email),
      `Invitation sent to ${email}. Nothing is shared until they accept it in Trapezi.`,
    );
    if (invited) form.reset();
  }

  function leave(circle: SharedCircleSummary) {
    if (!window.confirm(`Leave “${circle.name}”? You will stop seeing each other’s places.`)) return;
    void run(`leave:${circle.id}`, () => leaveSharedCircleAction(circle.id), `You left “${circle.name}”.`);
  }

  function deleteCircle(circle: SharedCircleSummary) {
    if (!window.confirm(`Delete “${circle.name}”? Members will no longer share content through this circle.`)) return;
    void run(`delete:${circle.id}`, () => deleteSharedCircleAction(circle.id), `“${circle.name}” was deleted.`);
  }

  return (
    <Card id="circles" className="scroll-mt-24 space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-wide text-ink-soft uppercase">
          <UsersRound className="size-4 text-clay-600" /> Shared circles
        </h2>
        <p className="text-sm text-ink-muted text-pretty">
          People in a circle see one another’s saved places, visits and dish notes, and suggestions
          use everyone’s ratings. People join only by accepting your invitation.
        </p>
      </div>

      {message ? <Alert variant={message.ok ? "success" : "error"}>{message.text}</Alert> : null}

      {circles.length > 0 ? (
        <>
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface-muted/50 p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium">Let circle members edit your entries</p>
              <p className="text-xs text-ink-muted">
                Applies to your places, visits and dish notes in every circle. Only you can delete them.
              </p>
            </div>
            <Switch
              checked={sharedContentEditableByGroup}
              disabled={busy}
              onCheckedChange={(enabled) =>
                void run(
                  "editing",
                  () => setSharedContentEditingAction(enabled),
                  enabled ? "Circle members can now edit your entries." : "Only you can edit your entries now.",
                )
              }
              aria-label="Let circle members edit your entries"
            />
          </div>

          <div className="space-y-3">
            {circles.map((circle) => {
              const isOwner = circle.ownerUserId === currentUserId;
              return (
                <section
                  key={circle.id}
                  aria-label={circle.name}
                  className="space-y-3 rounded-2xl border border-line bg-surface-muted/50 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-medium">{circle.name}</h3>
                      <p className="text-xs text-ink-muted">
                        {circle.memberCount} {circle.memberCount === 1 ? "member" : "members"} ·{" "}
                        {isOwner ? "you own this" : `owned by ${circle.ownerName}`}
                      </p>
                    </div>
                    {isOwner ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => deleteCircle(circle)}
                        className="-mr-2 -mt-1 shrink-0 text-red-700 hover:bg-red-50 hover:text-red-800"
                      >
                        <Trash2 className="size-3.5" />
                        Delete circle
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => leave(circle)}
                        className="-mr-2 -mt-1 shrink-0"
                      >
                        <LogOut className="size-3.5" />
                        Leave circle
                      </Button>
                    )}
                  </div>

                  <ul className="flex flex-wrap gap-1.5" aria-label="Members">
                    {circle.members.map((member) => (
                      <PersonChip
                        key={member.userId}
                        name={member.userId === currentUserId ? `${member.name} (you)` : member.name}
                        note={member.isOwner && !isOwner ? "owner" : null}
                        onRemove={
                          isOwner && !member.isOwner
                            ? () =>
                                void run(
                                  `remove:${member.userId}`,
                                  () => removeCircleMemberAction(circle.id, member.userId),
                                  `${member.name} was removed from “${circle.name}”.`,
                                )
                            : undefined
                        }
                        removeLabel={`Remove ${member.name} from ${circle.name}`}
                        disabled={busy}
                      />
                    ))}
                    {circle.pending.map((invitee) => (
                      <PersonChip
                        key={invitee.userId}
                        name={invitee.name}
                        note="invited"
                        onRemove={() =>
                          void run(
                            `remove:${invitee.userId}`,
                            () => removeCircleMemberAction(circle.id, invitee.userId),
                            `The invitation to ${invitee.name} was withdrawn.`,
                          )
                        }
                        removeLabel={`Withdraw the invitation to ${invitee.name}`}
                        disabled={busy}
                      />
                    ))}
                  </ul>

                  {isOwner ? (
                    <form className="flex gap-2" onSubmit={(event) => void invite(event, circle)}>
                      <Input
                        name="email"
                        type="email"
                        placeholder="Their email"
                        autoComplete="off"
                        required
                        className="min-w-0"
                        aria-label={`Email for ${circle.name}`}
                      />
                      <Button type="submit" variant="outline" className="shrink-0" disabled={busy}>
                        {pending === `invite:${circle.id}` ? <Loader2 className="size-3.5 animate-spin" /> : null}
                        Invite
                      </Button>
                    </form>
                  ) : null}
                </section>
              );
            })}
          </div>
        </>
      ) : null}

      <form className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row" onSubmit={(event) => void create(event)}>
        <Input
          name="name"
          placeholder="e.g. Sunday lunch"
          autoComplete="off"
          required
          minLength={2}
          maxLength={60}
          aria-label="Circle name"
        />
        <Button type="submit" className="shrink-0" disabled={busy}>
          {pending === "create" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Create circle
        </Button>
      </form>
    </Card>
  );
}

function PersonChip({
  name,
  note,
  onRemove,
  removeLabel,
  disabled,
}: {
  name: string;
  note: string | null;
  onRemove?: () => void;
  removeLabel: string;
  disabled: boolean;
}) {
  return (
    <li className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-surface py-0.5 pr-1 pl-3 text-xs text-ink-soft">
      <span className="truncate py-1">{name}</span>
      {note ? <span className="shrink-0 text-ink-muted">· {note}</span> : null}
      {onRemove ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          className="grid size-7 shrink-0 place-items-center rounded-full text-ink-muted transition hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
          aria-label={removeLabel}
          title={removeLabel}
        >
          <UserMinus className="size-3.5" />
        </button>
      ) : (
        <span className="w-1.5" />
      )}
    </li>
  );
}
