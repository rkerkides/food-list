"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { circleInviteSchema, circleNameSchema, circleResponseSchema } from "@/lib/domain/schemas";
import {
  CircleError,
  createSharedCircle,
  DEMO_CIRCLE_MESSAGE,
  deleteSharedCircle,
  inviteCircleMember,
  leaveSharedCircle,
  removeCircleMember,
  respondToCircleInvitation,
} from "@/lib/services/circles";
import { setSharedContentEditableByGroup } from "@/lib/services/sharing";

export async function setSharedContentEditingAction(
  enabled: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  try {
    await setSharedContentEditableByGroup(user.id, enabled);
    revalidateCirclePaths();
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not update shared editing." };
  }
}

type CircleActionResult = { ok: true } | { ok: false; error: string };

export async function createSharedCircleAction(name: string): Promise<CircleActionResult> {
  const user = await requireUser();
  const parsed = circleNameSchema.safeParse(name);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Name the circle." };
  try {
    await createSharedCircle(user.id, parsed.data);
    revalidateCirclePaths();
    return { ok: true };
  } catch (error) {
    if (error instanceof CircleError) return { ok: false, error: error.message };
    console.error("createSharedCircleAction failed", error);
    return { ok: false, error: "Could not create that circle. Please try again." };
  }
}

export async function inviteCircleMemberAction(circleId: string, email: string): Promise<CircleActionResult> {
  const user = await requireUser();
  const parsed = circleInviteSchema.safeParse({ circleId, email });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a valid email address." };
  const result = await inviteCircleMember(user.id, parsed.data.circleId, parsed.data.email);
  switch (result.status) {
    case "invited":
      revalidateCirclePaths();
      return { ok: true };
    case "demo_account":
      return { ok: false, error: DEMO_CIRCLE_MESSAGE };
    case "user_not_found":
      return { ok: false, error: "Nobody has signed up with that email yet. They need to create an account first." };
    case "self":
      return { ok: false, error: "That is your own email. You are already in this circle." };
    case "already_member":
      return { ok: false, error: "They are already in this circle." };
    case "forbidden":
      return { ok: false, error: "Only the circle owner can invite people." };
    case "not_found":
      return { ok: false, error: "That circle no longer exists." };
  }
}

export async function respondToCircleInvitationAction(circleId: string, accept: boolean): Promise<CircleActionResult> {
  const user = await requireUser();
  const parsed = circleResponseSchema.safeParse({ circleId, accept });
  if (!parsed.success) return { ok: false, error: "That invitation is no longer open." };
  const result = await respondToCircleInvitation(user.id, parsed.data.circleId, parsed.data.accept);
  if (result.status === "demo_account") return { ok: false, error: DEMO_CIRCLE_MESSAGE };
  if (result.status === "not_found") return { ok: false, error: "That invitation is no longer open." };
  revalidateCirclePaths();
  return { ok: true };
}

export async function leaveSharedCircleAction(circleId: string): Promise<CircleActionResult> {
  const user = await requireUser();
  const result = await leaveSharedCircle(user.id, circleId);
  if (result.status === "owner") return { ok: false, error: "You own this circle. Delete it instead of leaving." };
  if (result.status === "not_found") return { ok: false, error: "You are not in that circle any more." };
  revalidateCirclePaths();
  return { ok: true };
}

export async function removeCircleMemberAction(
  circleId: string,
  memberUserId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const result = await removeCircleMember(user.id, circleId, memberUserId);
  if (result.status === "forbidden") return { ok: false, error: "Only the circle owner can remove members." };
  if (result.status === "owner") return { ok: false, error: "The circle owner cannot be removed." };
  if (result.status === "not_found") return { ok: false, error: "That circle no longer exists." };
  revalidateCirclePaths();
  return { ok: true };
}

export async function deleteSharedCircleAction(
  circleId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const result = await deleteSharedCircle(user.id, circleId);
  if (result.status === "forbidden") return { ok: false, error: "Only the circle owner can delete this circle." };
  if (result.status === "not_found") return { ok: false, error: "That circle no longer exists." };
  revalidateCirclePaths();
  return { ok: true };
}

function revalidateCirclePaths() {
  revalidatePath("/");
  revalidatePath("/places");
  revalidatePath("/decide");
  revalidatePath("/map");
  revalidatePath("/profile");
}
