import { describe, expect, it } from "vitest";
import { createManualPlace } from "@/lib/services/places";
import {
  createSharedCircle,
  deleteSharedCircle,
  inviteCircleMember,
  leaveSharedCircle,
  listCircleInvitations,
  listSharedCircles,
  removeCircleMember,
  respondToCircleInvitation,
} from "@/lib/services/circles";
import { loadTasteInsights } from "@/lib/services/insights";
import { loadUserLibrary } from "@/lib/services/library";
import { recommend } from "@/lib/services/recommendations";
import {
  canEditSharedContent,
  isSharedContentEditableByGroup,
  setSharedContentEditableByGroup,
} from "@/lib/services/sharing";
import { logVisit } from "@/lib/services/visits";
import { createSecondUser, createTestContext, joinCircle } from "./helpers";

describe("shared circles", () => {
  it("shares members' libraries and folds both rating histories into recommendations", async () => {
    const ctx = await createTestContext();
    const friendId = await createSecondUser(ctx.repos, "friend@example.com");
    const circleId = await createSharedCircle(ctx.userId, "Dinner crew", ctx.repos);
    expect((await joinCircle(ctx.userId, circleId, "friend@example.com", ctx.repos)).status).toBe("joined");

    const mine = await createManualPlace(
      ctx.userId,
      { name: "My Greek Place", category: "restaurant", cuisines: ["Greek"] },
      ctx.repos,
    );
    const theirs = await createManualPlace(
      friendId,
      { name: "Friend's Mexican Place", category: "restaurant", cuisines: ["Mexican"] },
      ctx.repos,
    );
    if (mine.status !== "created" || theirs.status !== "created") throw new Error("Expected places");

    await logVisit(ctx.userId, { placeId: mine.place.id, visitedAt: "2026-08-01", rating: 4, items: [] }, ctx.repos);
    await logVisit(friendId, { placeId: theirs.place.id, visitedAt: "2026-08-02", rating: 5, items: [] }, ctx.repos);

    const combined = await loadUserLibrary(ctx.userId, { repos: ctx.repos });
    expect(combined.places.map((place) => place.name).sort()).toEqual([
      "Friend's Mexican Place",
      "My Greek Place",
    ]);
    const byName = new Map(combined.places.map((place) => [place.name, place]));
    expect(byName.get("Friend's Mexican Place")?.sharedBy).toBeTruthy();
    expect(byName.get("My Greek Place")?.sharedBy).toBeUndefined();
    // Suggestions use everyone's ratings, but only the friend rated the friend's place.
    const outcome = await recommend(ctx.userId, {}, { repos: ctx.repos });
    const suggestion = outcome.recommendations.find((entry) => entry.place.id === theirs.place.id);
    expect(suggestion).toBeDefined();
    expect(suggestion!.reasons.map((reason) => reason.label).join(" | ")).not.toMatch(/\b[Yy]ou\b/);
    // The taste profile is personal.
    expect((await loadTasteInsights(ctx.userId, { repos: ctx.repos })).visitCount).toBe(1);

    expect(combined.preferences.ratedVisitCount).toBe(2);
    expect(combined.preferences.cuisineAffinity.mexican.average).toBe(5);

    const circles = await listSharedCircles(ctx.userId, ctx.repos);
    expect(circles).toMatchObject([{ name: "Dinner crew", memberCount: 2 }]);
  });

  it("uses one owner setting for editing shared content across all circles", async () => {
    const ctx = await createTestContext();
    const friendId = await createSecondUser(ctx.repos, "friend@example.com");
    const circleId = await createSharedCircle(ctx.userId, "Dinner crew", ctx.repos);
    await joinCircle(ctx.userId, circleId, "friend@example.com", ctx.repos);

    expect(await isSharedContentEditableByGroup(ctx.userId, ctx.repos)).toBe(false);
    expect(await canEditSharedContent(friendId, ctx.userId, ctx.repos)).toBe(false);
    expect(await canEditSharedContent(ctx.userId, ctx.userId, ctx.repos)).toBe(true);

    await setSharedContentEditableByGroup(ctx.userId, true, ctx.repos);

    expect(await isSharedContentEditableByGroup(ctx.userId, ctx.repos)).toBe(true);
    expect(await canEditSharedContent(friendId, ctx.userId, ctx.repos)).toBe(true);
  });

  it("lists members and lets only the owner remove members or delete a circle", async () => {
    const ctx = await createTestContext();
    const friendId = await createSecondUser(ctx.repos, "friend@example.com");
    const circleId = await createSharedCircle(ctx.userId, "Dinner crew", ctx.repos);
    await joinCircle(ctx.userId, circleId, "friend@example.com", ctx.repos);

    const [circle] = await listSharedCircles(ctx.userId, ctx.repos);
    expect(circle.members).toEqual(expect.arrayContaining([
      expect.objectContaining({ userId: ctx.userId, isOwner: true }),
      expect.objectContaining({ userId: friendId, email: "friend@example.com", isOwner: false }),
    ]));
    expect((await removeCircleMember(friendId, circleId, ctx.userId, ctx.repos)).status).toBe("forbidden");
    expect((await removeCircleMember(ctx.userId, circleId, friendId, ctx.repos)).status).toBe("removed");
    expect((await listSharedCircles(ctx.userId, ctx.repos))[0].memberCount).toBe(1);
    expect((await deleteSharedCircle(ctx.userId, circleId, ctx.repos)).status).toBe("deleted");
    expect(await listSharedCircles(ctx.userId, ctx.repos)).toEqual([]);
  });
});

describe("circle invitations", () => {
  async function invite() {
    const ctx = await createTestContext();
    const friendId = await createSecondUser(ctx.repos, "friend@example.com");
    const circleId = await createSharedCircle(ctx.userId, "Dinner crew", ctx.repos);
    expect((await inviteCircleMember(ctx.userId, circleId, "Friend@Example.com", ctx.repos)).status).toBe("invited");
    return { ...ctx, friendId, circleId };
  }

  it("shares nothing in either direction while an invitation is pending", async () => {
    const { repos, userId, friendId, circleId } = await invite();
    expect(await repos.circles.accessibleUserIds(friendId)).toEqual([friendId]);
    expect(await repos.circles.accessibleUserIds(userId)).toEqual([userId]);
    expect(await repos.circles.sharesCircle(userId, friendId)).toBe(false);
    expect(await listSharedCircles(friendId, repos)).toEqual([]);
    expect(await listCircleInvitations(friendId, repos)).toEqual([
      { circleId, name: "Dinner crew", ownerName: "Test Diner" },
    ]);
    expect((await listSharedCircles(userId, repos))[0]).toMatchObject({
      memberCount: 1,
      pending: [{ userId: friendId, name: "Second Diner" }],
    });
  });

  it("lets the invited person decline, and nobody join without an invitation", async () => {
    const { repos, friendId, circleId } = await invite();
    const strangerId = await createSecondUser(repos, "stranger@example.com");
    expect((await respondToCircleInvitation(strangerId, circleId, true, repos)).status).toBe("not_found");
    expect((await respondToCircleInvitation(friendId, circleId, false, repos)).status).toBe("declined");
    expect((await respondToCircleInvitation(friendId, circleId, true, repos)).status).toBe("not_found");
    expect(await repos.circles.accessibleUserIds(friendId)).toEqual([friendId]);
  });

  it("lets the owner withdraw an invitation", async () => {
    const { repos, userId, friendId, circleId } = await invite();
    expect((await removeCircleMember(userId, circleId, friendId, repos)).status).toBe("removed");
    expect((await respondToCircleInvitation(friendId, circleId, true, repos)).status).toBe("not_found");
  });

  it("lets a member leave but not the owner, and refuses self and repeat invitations", async () => {
    const { repos, userId, friendId, circleId } = await invite();
    await respondToCircleInvitation(friendId, circleId, true, repos);
    expect((await inviteCircleMember(userId, circleId, "friend@example.com", repos)).status).toBe("already_member");
    expect((await inviteCircleMember(userId, circleId, "test@example.com", repos)).status).toBe("self");
    expect((await inviteCircleMember(friendId, circleId, "test@example.com", repos)).status).toBe("forbidden");
    expect((await leaveSharedCircle(userId, circleId, repos)).status).toBe("owner");
    expect((await leaveSharedCircle(friendId, circleId, repos)).status).toBe("left");
    expect(await repos.circles.accessibleUserIds(userId)).toEqual([userId]);
  });

  it("does not share through a membership the demo account had before it was barred", async () => {
    const { repos, userId, circleId } = await invite();
    const demo = await repos.users.create({ email: "demo@example.com", name: "Demo", passwordHash: null, isDemo: true });
    await repos.circles.addMember(circleId, demo.id);
    expect(await repos.circles.accessibleUserIds(demo.id)).toEqual([demo.id]);
    expect(await repos.circles.accessibleUserIds(userId)).toEqual([userId]);
    expect(await repos.circles.sharesCircle(demo.id, userId)).toBe(false);
  });
});

describe("demo account and circles", () => {
  async function setupDemo() {
    const ctx = await createTestContext("real@example.com");
    const demo = await ctx.repos.users.create({
      email: "demo@example.com",
      name: "Demo Diner",
      passwordHash: null,
      isDemo: true,
    });
    return { ...ctx, demoId: demo.id };
  }

  it("refuses to let the demo account create a circle", async () => {
    const { repos, demoId } = await setupDemo();
    await expect(createSharedCircle(demoId, "Demo crew", repos)).rejects.toThrow(
      "The demo account can't create or join circles.",
    );
    expect(await listSharedCircles(demoId, repos)).toEqual([]);
  });

  it("refuses to let the demo account add a real user to a circle it owns", async () => {
    const { repos, userId, demoId } = await setupDemo();
    const circleId = await repos.circles.create(demoId, "Seeded demo crew");
    expect((await joinCircle(demoId, circleId, "real@example.com", repos)).status).toBe("demo_account");
    expect((await listSharedCircles(demoId, repos))[0].memberCount).toBe(1);
    expect(await listSharedCircles(userId, repos)).toEqual([]);
    expect(await repos.circles.accessibleUserIds(demoId)).toEqual([demoId]);
    expect(await repos.circles.accessibleUserIds(userId)).toEqual([userId]);
  });

  it("refuses to let a real user add the demo email in any case", async () => {
    const { repos, userId, demoId } = await setupDemo();
    const circleId = await createSharedCircle(userId, "Dinner crew", repos);
    expect((await joinCircle(userId, circleId, "Demo@Example.COM", repos)).status).toBe("demo_account");
    expect((await listSharedCircles(userId, repos))[0].memberCount).toBe(1);
    expect(await listSharedCircles(demoId, repos)).toEqual([]);
    expect(await repos.circles.accessibleUserIds(userId)).toEqual([userId]);
    expect(await repos.circles.accessibleUserIds(demoId)).toEqual([demoId]);
  });

  it("still lets real users create circles and add each other", async () => {
    const { repos, userId } = await setupDemo();
    const friendId = await createSecondUser(repos, "friend@example.com");
    const circleId = await createSharedCircle(userId, "Dinner crew", repos);
    expect(typeof circleId).toBe("string");
    expect((await joinCircle(userId, circleId, "friend@example.com", repos)).status).toBe("joined");
    expect((await repos.circles.accessibleUserIds(friendId)).sort()).toEqual([userId, friendId].sort());
  });
});
