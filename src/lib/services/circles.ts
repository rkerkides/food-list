import { createRepositories, type Repositories } from "@/lib/data/repositories";
import type { UserRow } from "@/lib/data/rows";
import { defaultRepositories } from "./library";

export const DEMO_CIRCLE_MESSAGE = "The demo account can't create or join circles.";

/** A refusal whose message is written for the person using the app. */
export class CircleError extends Error {}

/** The demo login is shared by every visitor, so it must never be connected to anyone through a circle. */
function isDemoUser(user: Pick<UserRow, "is_demo"> | null | undefined) {
  return Number(user?.is_demo) === 1;
}

export interface SharedCircleSummary {
  id: string;
  name: string;
  ownerUserId: string;
  ownerName: string;
  memberCount: number;
  members: SharedCircleMember[];
  /** Invited but not yet accepted; filled only for the owner. */
  pending: { userId: string; name: string }[];
}

export interface CircleInvitation {
  circleId: string;
  name: string;
  ownerName: string;
}

export interface SharedCircleMember {
  userId: string;
  name: string;
  email: string;
  isOwner: boolean;
}

export async function listSharedCircles(
  userId: string,
  repos?: Repositories,
): Promise<SharedCircleSummary[]> {
  const repo = repos ?? (await defaultRepositories());
  const rows = await repo.circles.listForUser(userId);
  return Promise.all(rows.map(async (row) => ({
    id: row.id,
    name: row.name,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    memberCount: Number(row.member_count),
    members: (await repo.circles.listMembers(row.id, userId)).map((member) => ({
      userId: member.user_id,
      name: member.name,
      email: member.email,
      isOwner: member.role === "owner",
    })),
    pending: (await repo.circles.listPendingInvitees(row.id, userId)).map((invitee) => ({
      userId: invitee.user_id,
      name: invitee.name,
    })),
  })));
}

export async function createSharedCircle(userId: string, name: string, repos?: Repositories) {
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 60) throw new CircleError("Give the circle a name between 2 and 60 characters.");
  const repo = repos ?? (await defaultRepositories());
  if (isDemoUser(await repo.users.findById(userId))) throw new CircleError(DEMO_CIRCLE_MESSAGE);
  return repo.circles.create(userId, trimmed);
}

/** Being in a circle exposes someone's places and visits, so joining always needs their own yes. */
export async function inviteCircleMember(
  userId: string,
  circleId: string,
  email: string,
  repos?: Repositories,
) {
  const trimmed = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(trimmed)) throw new CircleError("Enter a valid email address.");
  const repo = repos ?? (await defaultRepositories());
  if (isDemoUser(await repo.users.findById(userId)) || isDemoUser(await repo.users.findByEmail(trimmed))) {
    return { status: "demo_account" as const };
  }
  return repo.circles.inviteByEmail(circleId, userId, trimmed);
}

export async function listCircleInvitations(userId: string, repos?: Repositories): Promise<CircleInvitation[]> {
  const repo = repos ?? (await defaultRepositories());
  return (await repo.circles.listInvitationsForUser(userId)).map((row) => ({
    circleId: row.circle_id,
    name: row.name,
    ownerName: row.owner_name,
  }));
}

export async function respondToCircleInvitation(
  userId: string,
  circleId: string,
  accept: boolean,
  repos?: Repositories,
): Promise<{ status: "joined" | "declined" | "not_found" | "demo_account" }> {
  const repo = repos ?? (await defaultRepositories());
  if (isDemoUser(await repo.users.findById(userId))) return { status: "demo_account" };
  return repo.db.transaction(async (tx) => {
    const txRepo = createRepositories(tx);
    if (!(await txRepo.circles.hasInvitation(circleId, userId))) return { status: "not_found" as const };
    if (accept) await txRepo.circles.addMember(circleId, userId);
    await txRepo.circles.deleteInvitation(circleId, userId);
    return { status: accept ? ("joined" as const) : ("declined" as const) };
  });
}

export async function leaveSharedCircle(userId: string, circleId: string, repos?: Repositories) {
  const repo = repos ?? (await defaultRepositories());
  return repo.circles.leave(circleId, userId);
}

export async function removeCircleMember(
  userId: string,
  circleId: string,
  memberUserId: string,
  repos?: Repositories,
) {
  const repo = repos ?? (await defaultRepositories());
  return repo.circles.removeMember(circleId, userId, memberUserId);
}

export async function deleteSharedCircle(userId: string, circleId: string, repos?: Repositories) {
  const repo = repos ?? (await defaultRepositories());
  return repo.circles.delete(circleId, userId);
}
