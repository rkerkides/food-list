import { ensureMigrations, getDb, type SqlClient } from "@/lib/db";
import { encodeJson, type SqlValue } from "@/lib/db/sql-client";
import { newId } from "@/lib/utils/ids";
import type { Place, Visit, FoodItem } from "@/lib/domain/types";
import type { VenueLinkSubmission, VenueLinkSubmissionStatus } from "@/lib/domain/types";
import {
  FOOD_ITEM_COLUMNS,
  PLACE_COLUMNS,
  PLACE_FIELD_MAP,
  PLACE_JSON_FIELDS,
  VISIT_COLUMNS,
  toFoodItem,
  toPlace,
  toVisit,
  type FoodItemRow,
  type CuisineCatalogRow,
  type PlaceRefreshRow,
  type PlaceRow,
  type SessionRow,
  type UserRow,
  type VisitRow,
} from "./rows";

/**
 * Repository layer: the only place that knows SQL. Services and UI speak in
 * domain objects.
 */
export function createRepositories(db: SqlClient = getDb()) {
  const users = {
    async findByEmail(email: string) {
      return db.get<UserRow>("select * from users where lower(email) = lower(?)", [email]);
    },
    async findById(id: string) {
      return db.get<UserRow>("select * from users where id = ?", [id]);
    },
    async findByIdForUpdate(id: string) {
      return db.get<UserRow>(
        `select * from users where id = ?${db.dialect === "postgres" ? " for update" : ""}`,
        [id],
      );
    },
    async listPersonalAccounts() {
      return db.all<Pick<UserRow, "id" | "name" | "email" | "created_at" | "is_admin">>(
        "select id, name, email, created_at, is_admin from users where is_demo = 0 order by created_at, id",
      );
    },
    async create(input: {
      email: string;
      name: string;
      passwordHash: string | null;
      isDemo?: boolean;
    }) {
      const id = newId("usr");
      const now = new Date().toISOString();
      await db.run(
        "insert into users (id, email, name, password_hash, is_demo, created_at) values (?, ?, ?, ?, ?, ?)",
        [id, input.email.trim().toLowerCase(), input.name.trim(), input.passwordHash, input.isDemo ? 1 : 0, now],
      );
      return (await users.findById(id)) as UserRow;
    },
    async updatePassword(id: string, passwordHash: string) {
      await db.run("update users set password_hash = ? where id = ?", [passwordHash, id]);
    },
    async setSharedContentEditableByGroup(id: string, enabled: boolean) {
      await db.run("update users set shared_content_editable_by_group = ? where id = ?", [enabled ? 1 : 0, id]);
    },
    async delete(id: string) {
      await db.run("delete from users where id = ?", [id]);
    },
  };

  const sessions = {
    async create(input: { userId: string; tokenHash: string; expiresAt: string; userAgent?: string | null }) {
      const id = newId("ses");
      await db.run(
        "insert into sessions (id, user_id, token_hash, created_at, expires_at, user_agent) values (?, ?, ?, ?, ?, ?)",
        [
          id,
          input.userId,
          input.tokenHash,
          new Date().toISOString(),
          input.expiresAt,
          input.userAgent ?? null,
        ],
      );
      return id;
    },
    async findValid(tokenHash: string) {
      const session = await db.get<SessionRow>(
        "select * from sessions where token_hash = ? and expires_at > ?",
        [tokenHash, new Date().toISOString()],
      );
      if (!session) return null;
      const user = await db.get<UserRow>("select * from users where id = ?", [session.user_id]);
      if (!user) return null;
      return { session, user };
    },
    async deleteById(id: string) {
      await db.run("delete from sessions where id = ?", [id]);
    },
    async deleteByTokenHash(tokenHash: string) {
      await db.run("delete from sessions where token_hash = ?", [tokenHash]);
    },
    async deleteByUserId(userId: string) {
      await db.run("delete from sessions where user_id = ?", [userId]);
    },
    async deleteExpired() {
      await db.run("delete from sessions where expires_at <= ?", [new Date().toISOString()]);
    },
  };

  const places = {
    async listByUser(userId: string): Promise<Place[]> {
      const rows = await db.all<PlaceRow>(
        `select ${PLACE_COLUMNS} from places where user_id = ? order by name asc`,
        [userId],
      );
      return rows.map(toPlace);
    },
    async findById(userId: string, id: string): Promise<Place | null> {
      const row = await db.get<PlaceRow>(
        `select ${PLACE_COLUMNS} from places where user_id = ? and id = ?`,
        [userId, id],
      );
      return row ? toPlace(row) : null;
    },
    async findByProviderId(
      userId: string,
      provider: string,
      providerPlaceId: string,
    ): Promise<Place | null> {
      const row = await db.get<PlaceRow>(
        `select ${PLACE_COLUMNS} from places where user_id = ? and provider = ? and provider_place_id = ?`,
        [userId, provider, providerPlaceId],
      );
      return row ? toPlace(row) : null;
    },
    async insert(place: Place): Promise<Place> {
      await db.run(
        `insert into places (${PLACE_COLUMNS}) values (${columnPlaceholders(PLACE_COLUMNS)})`,
        placeValues(place),
      );
      return place;
    },
    async update(userId: string, id: string, patch: Partial<Place>): Promise<Place | null> {
      const { assignments, values } = placeAssignments(patch);
      if (assignments.length === 0) return places.findById(userId, id);
      await db.run(`update places set ${assignments.join(", ")} where user_id = ? and id = ?`, [
        ...values,
        userId,
        id,
      ]);
      return places.findById(userId, id);
    },
    async delete(userId: string, id: string): Promise<void> {
      await db.run("delete from places where user_id = ? and id = ?", [userId, id]);
    },
    async countByUser(userId: string): Promise<number> {
      const row = await db.get<{ count: number }>(
        "select count(*) as count from places where user_id = ?",
        [userId],
      );
      return Number(row?.count ?? 0);
    },
  };

  const cuisines = {
    async listActive(userId: string) {
      return db.all<CuisineCatalogRow>(
        "select * from cuisine_catalog where user_id = ? order by name asc",
        [userId],
      );
    },
    async findById(userId: string, id: string) {
      return db.get<CuisineCatalogRow>(
        "select * from cuisine_catalog where user_id = ? and id = ?",
        [userId, id],
      );
    },
    async create(userId: string, name: string, normalizedName: string) {
      const id = newId("cuisine");
      const now = new Date().toISOString();
      await db.run(
        "insert into cuisine_catalog (id, user_id, name, normalized_name, created_at, updated_at) values (?, ?, ?, ?, ?, ?)",
        [id, userId, name, normalizedName, now, now],
      );
      return (await cuisines.findById(userId, id)) as CuisineCatalogRow;
    },
    async rename(userId: string, id: string, name: string, normalizedName: string) {
      await db.run(
        "update cuisine_catalog set name = ?, normalized_name = ?, updated_at = ? where user_id = ? and id = ?",
        [name, normalizedName, new Date().toISOString(), userId, id],
      );
    },
    async remove(userId: string, id: string) {
      await db.run("delete from cuisine_catalog where user_id = ? and id = ?", [userId, id]);
    },
  };

  const visits = {
    async listByUser(userId: string): Promise<Visit[]> {
      const rows = await db.all<VisitRow>(
        `select ${VISIT_COLUMNS} from visits where user_id = ? order by visited_at desc`,
        [userId],
      );
      return rows.map(toVisit);
    },
    async listByPlace(userId: string, placeId: string): Promise<Visit[]> {
      const rows = await db.all<VisitRow>(
        `select ${VISIT_COLUMNS} from visits where user_id = ? and place_id = ? order by visited_at desc`,
        [userId, placeId],
      );
      return rows.map(toVisit);
    },
    async findById(userId: string, id: string): Promise<Visit | null> {
      const row = await db.get<VisitRow>(
        `select ${VISIT_COLUMNS} from visits where user_id = ? and id = ?`,
        [userId, id],
      );
      return row ? toVisit(row) : null;
    },
    async insert(visit: Visit): Promise<Visit> {
      await db.run(
        `insert into visits (${VISIT_COLUMNS}) values (${columnPlaceholders(VISIT_COLUMNS)})`,
        [
          visit.id,
          visit.userId,
          visit.placeId,
          visit.visitedAt,
          visit.occasion,
          visit.partySize,
          visit.rating,
          visit.thoughts,
          visit.spendPerPerson,
          visit.wouldReturn === null ? null : visit.wouldReturn ? 1 : 0,
          encodeJson(visit.tags),
          visit.createdAt,
        ],
      );
      return visit;
    },
    async update(userId: string, id: string, patch: Partial<Visit>): Promise<void> {
      const map: Record<string, string> = {
        visitedAt: "visited_at",
        occasion: "occasion",
        partySize: "party_size",
        rating: "rating",
        thoughts: "thoughts",
        spendPerPerson: "spend_per_person",
        wouldReturn: "would_return",
        tags: "tags",
      };
      const assignments: string[] = [];
      const values: SqlValue[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        const value = patch[key as keyof Visit];
        assignments.push(`${column} = ?`);
        if (key === "tags") values.push(encodeJson(value));
        else if (key === "wouldReturn") values.push(value === null ? null : value ? 1 : 0);
        else values.push((value ?? null) as SqlValue);
      }
      if (assignments.length === 0) return;
      await db.run(`update visits set ${assignments.join(", ")} where user_id = ? and id = ?`, [
        ...values,
        userId,
        id,
      ]);
    },
    async delete(userId: string, id: string): Promise<void> {
      await db.run("delete from visits where user_id = ? and id = ?", [userId, id]);
    },
  };

  const foodItems = {
    async listByUser(userId: string): Promise<FoodItem[]> {
      const rows = await db.all<FoodItemRow>(
        `select ${FOOD_ITEM_COLUMNS} from food_items where user_id = ? order by created_at desc`,
        [userId],
      );
      return rows.map(toFoodItem);
    },
    async listByVisit(userId: string, visitId: string): Promise<FoodItem[]> {
      const rows = await db.all<FoodItemRow>(
        `select ${FOOD_ITEM_COLUMNS} from food_items where user_id = ? and visit_id = ?`,
        [userId, visitId],
      );
      return rows.map(toFoodItem);
    },
    async listByPlace(userId: string, placeId: string): Promise<FoodItem[]> {
      const rows = await db.all<FoodItemRow>(
        `select ${FOOD_ITEM_COLUMNS} from food_items where user_id = ? and place_id = ? order by rating desc`,
        [userId, placeId],
      );
      return rows.map(toFoodItem);
    },
    async insertMany(items: FoodItem[]): Promise<FoodItem[]> {
      for (const item of items) {
        await db.run(
          `insert into food_items (${FOOD_ITEM_COLUMNS}) values (${columnPlaceholders(FOOD_ITEM_COLUMNS)})`,
          [
            item.id,
            item.userId,
            item.visitId,
            item.placeId,
            item.name,
            item.category,
            item.rating,
            item.comment,
            item.isHighlight ? 1 : 0,
            item.price,
            item.createdAt,
          ],
        );
      }
      return items;
    },
    async deleteByVisit(userId: string, visitId: string): Promise<void> {
      await db.run("delete from food_items where user_id = ? and visit_id = ?", [userId, visitId]);
    },
    async delete(userId: string, id: string): Promise<void> {
      await db.run("delete from food_items where user_id = ? and id = ?", [userId, id]);
    },
    async update(userId: string, id: string, patch: Partial<FoodItem>): Promise<void> {
      const map: Record<string, string> = {
        name: "name",
        category: "category",
        rating: "rating",
        comment: "comment",
        isHighlight: "is_highlight",
        price: "price",
      };
      const assignments: string[] = [];
      const values: SqlValue[] = [];
      for (const [key, column] of Object.entries(map)) {
        if (!(key in patch)) continue;
        const value = patch[key as keyof FoodItem];
        assignments.push(`${column} = ?`);
        if (key === "isHighlight") values.push(value ? 1 : 0);
        else values.push((value ?? null) as SqlValue);
      }
      if (assignments.length === 0) return;
      await db.run(`update food_items set ${assignments.join(", ")} where user_id = ? and id = ?`, [
        ...values,
        userId,
        id,
      ]);
    },
  };

  /** `shared_circle_members` holds accepted members only; the shared demo login never shares with anyone. */
  const circles = {
    async listForUser(userId: string) {
      return db.all<{
        id: string;
        name: string;
        owner_user_id: string;
        owner_name: string;
        member_count: number;
      }>(
        `select c.id, c.name, c.owner_user_id, owner.name as owner_name, count(members.user_id) as member_count
         from shared_circles c
         join shared_circle_members mine on mine.circle_id = c.id and mine.user_id = ?
         join users owner on owner.id = c.owner_user_id
         join shared_circle_members members on members.circle_id = c.id
         group by c.id, c.name, c.owner_user_id, owner.name
         order by c.created_at desc`,
        [userId],
      );
    },
    async create(ownerUserId: string, name: string) {
      const id = newId("circle");
      const now = new Date().toISOString();
      await db.run(
        "insert into shared_circles (id, owner_user_id, name, created_at) values (?, ?, ?, ?)",
        [id, ownerUserId, name.trim(), now],
      );
      await db.run(
        "insert into shared_circle_members (circle_id, user_id, role, joined_at) values (?, ?, 'owner', ?)",
        [id, ownerUserId, now],
      );
      return id;
    },
    /** Records an invitation only; nothing is shared until that person accepts. */
    async inviteByEmail(circleId: string, actorUserId: string, email: string) {
      const circle = await db.get<{ owner_user_id: string }>(
        "select owner_user_id from shared_circles where id = ?",
        [circleId],
      );
      if (!circle) return { status: "not_found" as const };
      if (circle.owner_user_id !== actorUserId) return { status: "forbidden" as const };
      const user = await users.findByEmail(email);
      if (!user) return { status: "user_not_found" as const };
      if (user.id === actorUserId) return { status: "self" as const };
      const member = await db.get<{ matched: number }>(
        "select 1 as matched from shared_circle_members where circle_id = ? and user_id = ?",
        [circleId, user.id],
      );
      if (member) return { status: "already_member" as const, userId: user.id };
      await db.run(
        "insert into shared_circle_invitations (circle_id, user_id, invited_at) values (?, ?, ?) on conflict(circle_id, user_id) do nothing",
        [circleId, user.id, new Date().toISOString()],
      );
      return { status: "invited" as const, userId: user.id };
    },
    async addMember(circleId: string, userId: string) {
      await db.run(
        "insert into shared_circle_members (circle_id, user_id, role, joined_at) values (?, ?, 'member', ?) on conflict(circle_id, user_id) do nothing",
        [circleId, userId, new Date().toISOString()],
      );
    },
    async hasInvitation(circleId: string, userId: string): Promise<boolean> {
      const row = await db.get<{ matched: number }>(
        "select 1 as matched from shared_circle_invitations where circle_id = ? and user_id = ?",
        [circleId, userId],
      );
      return Boolean(row);
    },
    async deleteInvitation(circleId: string, userId: string) {
      await db.run("delete from shared_circle_invitations where circle_id = ? and user_id = ?", [circleId, userId]);
    },
    async listInvitationsForUser(userId: string) {
      return db.all<{ circle_id: string; name: string; owner_name: string; invited_at: string }>(
        `select invites.circle_id, circles.name, owner.name as owner_name, invites.invited_at
         from shared_circle_invitations invites
         join shared_circles circles on circles.id = invites.circle_id
         join users owner on owner.id = circles.owner_user_id
         where invites.user_id = ?
         order by invites.invited_at desc`,
        [userId],
      );
    },
    /** Pending invitations, visible only to the circle's owner. */
    async listPendingInvitees(circleId: string, ownerUserId: string) {
      return db.all<{ user_id: string; name: string; email: string }>(
        `select invites.user_id, users.name, users.email
         from shared_circle_invitations invites
         join shared_circles circles on circles.id = invites.circle_id and circles.owner_user_id = ?
         join users on users.id = invites.user_id
         where invites.circle_id = ?
         order by invites.invited_at asc`,
        [ownerUserId, circleId],
      );
    },
    async leave(circleId: string, userId: string) {
      const member = await db.get<{ role: string }>(
        "select role from shared_circle_members where circle_id = ? and user_id = ?",
        [circleId, userId],
      );
      if (!member) return { status: "not_found" as const };
      if (member.role === "owner") return { status: "owner" as const };
      await db.run("delete from shared_circle_members where circle_id = ? and user_id = ?", [circleId, userId]);
      return { status: "left" as const };
    },
    async listMembers(circleId: string, actorUserId: string) {
      return db.all<{
        user_id: string;
        name: string;
        email: string;
        role: string;
      }>(
        `select members.user_id, users.name, users.email, members.role
         from shared_circle_members members
         join shared_circle_members mine on mine.circle_id = members.circle_id and mine.user_id = ?
         join users on users.id = members.user_id
         where members.circle_id = ?
         order by case members.role when 'owner' then 0 else 1 end, users.name asc`,
        [actorUserId, circleId],
      );
    },
    async removeMember(circleId: string, actorUserId: string, memberUserId: string) {
      const circle = await db.get<{ owner_user_id: string }>(
        "select owner_user_id from shared_circles where id = ?",
        [circleId],
      );
      if (!circle) return { status: "not_found" as const };
      if (circle.owner_user_id !== actorUserId) return { status: "forbidden" as const };
      if (circle.owner_user_id === memberUserId) return { status: "owner" as const };
      await db.run(
        "delete from shared_circle_members where circle_id = ? and user_id = ?",
        [circleId, memberUserId],
      );
      await db.run(
        "delete from shared_circle_invitations where circle_id = ? and user_id = ?",
        [circleId, memberUserId],
      );
      return { status: "removed" as const };
    },
    async delete(circleId: string, actorUserId: string) {
      const circle = await db.get<{ owner_user_id: string }>(
        "select owner_user_id from shared_circles where id = ?",
        [circleId],
      );
      if (!circle) return { status: "not_found" as const };
      if (circle.owner_user_id !== actorUserId) return { status: "forbidden" as const };
      await db.run("delete from shared_circles where id = ?", [circleId]);
      return { status: "deleted" as const };
    },
    async accessibleUserIds(userId: string): Promise<string[]> {
      const rows = await db.all<{ user_id: string }>(
        `select distinct peers.user_id
         from shared_circle_members mine
         join users me on me.id = mine.user_id and me.is_demo = 0
         join shared_circle_members peers on peers.circle_id = mine.circle_id
         join users peer_user on peer_user.id = peers.user_id and peer_user.is_demo = 0
         where mine.user_id = ?`,
        [userId],
      );
      return [...new Set([userId, ...rows.map((row) => row.user_id)])];
    },
    async sharesCircle(userId: string, otherUserId: string): Promise<boolean> {
      const row = await db.get<{ matched: number }>(
        `select 1 as matched
         from shared_circle_members mine
         join users me on me.id = mine.user_id and me.is_demo = 0
         join shared_circle_members peer on peer.circle_id = mine.circle_id
         join users peer_user on peer_user.id = peer.user_id and peer_user.is_demo = 0
         where mine.user_id = ? and peer.user_id = ?
         limit 1`,
        [userId, otherUserId],
      );
      return Boolean(row);
    },
  };

  const refreshes = {
    async insert(entry: {
      userId: string;
      placeId: string;
      source: string;
      status: string;
      changedFields: string[];
      preservedFields: string[];
      message?: string | null;
    }) {
      await db.run(
        `insert into place_refreshes (id, user_id, place_id, source, status, changed_fields, preserved_fields, message, created_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId("ref"),
          entry.userId,
          entry.placeId,
          entry.source,
          entry.status,
          encodeJson(entry.changedFields),
          encodeJson(entry.preservedFields),
          entry.message ?? null,
          new Date().toISOString(),
        ],
      );
    },
    async listByPlace(userId: string, placeId: string, limit = 5): Promise<PlaceRefreshRow[]> {
      return db.all<PlaceRefreshRow>(
        `select * from place_refreshes where user_id = ? and place_id = ? order by created_at desc limit ${Number(limit) || 5}`,
        [userId, placeId],
      );
    },
  };

  const venueLinkSubmissions = {
    async create(input: { userId: string; googleMapsUrl: string; note: string | null; latitude: number | null; longitude: number | null }) {
      const id = newId("submission");
      const createdAt = new Date().toISOString();
      await db.run(
        "insert into venue_link_submissions (id, user_id, google_maps_url, note, latitude, longitude, status, created_at) values (?, ?, ?, ?, ?, ?, 'pending', ?)",
        [id, input.userId, input.googleMapsUrl, input.note, input.latitude, input.longitude, createdAt],
      );
      return id;
    },
    async listAll(): Promise<VenueLinkSubmission[]> {
      const rows = await db.all<{
        id: string; user_id: string; submitter_name: string; google_maps_url: string; note: string | null;
        latitude: number | null; longitude: number | null; status: string; review_note: string | null;
        reviewed_by: string | null; reviewed_at: string | null; created_at: string;
      }>(`select s.*, u.name as submitter_name from venue_link_submissions s join users u on u.id = s.user_id
          order by case s.status when 'pending' then 0 when 'in_review' then 1 else 2 end, s.created_at asc`);
      return rows.map((row) => ({ id: row.id, userId: row.user_id, submitterName: row.submitter_name, googleMapsUrl: row.google_maps_url, note: row.note, latitude: row.latitude, longitude: row.longitude, status: row.status as VenueLinkSubmissionStatus, reviewNote: row.review_note, reviewedBy: row.reviewed_by, reviewedAt: row.reviewed_at, createdAt: row.created_at }));
    },
    async listByUserIds(userIds: string[]): Promise<VenueLinkSubmission[]> {
      if (userIds.length === 0) return [];
      const placeholders = userIds.map(() => "?").join(", ");
      const rows = await db.all<{
        id: string; user_id: string; submitter_name: string; google_maps_url: string; note: string | null;
        latitude: number | null; longitude: number | null; status: string; review_note: string | null;
        reviewed_by: string | null; reviewed_at: string | null; created_at: string;
      }>(`select s.*, u.name as submitter_name from venue_link_submissions s join users u on u.id = s.user_id
          where s.user_id in (${placeholders})
          order by case s.status when 'pending' then 0 when 'in_review' then 1 else 2 end, s.created_at asc`, userIds);
      return rows.map((row) => ({ id: row.id, userId: row.user_id, submitterName: row.submitter_name, googleMapsUrl: row.google_maps_url, note: row.note, latitude: row.latitude, longitude: row.longitude, status: row.status as VenueLinkSubmissionStatus, reviewNote: row.review_note, reviewedBy: row.reviewed_by, reviewedAt: row.reviewed_at, createdAt: row.created_at }));
    },
    async findById(id: string): Promise<VenueLinkSubmission | null> {
      const rows = await db.all<{
        id: string; user_id: string; submitter_name: string; google_maps_url: string; note: string | null;
        latitude: number | null; longitude: number | null; status: string; review_note: string | null;
        reviewed_by: string | null; reviewed_at: string | null; created_at: string;
      }>(`select s.*, u.name as submitter_name from venue_link_submissions s join users u on u.id = s.user_id where s.id = ?`, [id]);
      const row = rows[0];
      return row ? { id: row.id, userId: row.user_id, submitterName: row.submitter_name, googleMapsUrl: row.google_maps_url, note: row.note, latitude: row.latitude, longitude: row.longitude, status: row.status as VenueLinkSubmissionStatus, reviewNote: row.review_note, reviewedBy: row.reviewed_by, reviewedAt: row.reviewed_at, createdAt: row.created_at } : null;
    },
    async update(id: string, reviewerId: string, input: { status: VenueLinkSubmissionStatus; reviewNote: string | null }) {
      await db.run("update venue_link_submissions set status = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? where id = ?", [input.status, input.reviewNote, reviewerId, new Date().toISOString(), id]);
    },
  };

  const adminAudit = {
    async insert(actorId: string, targetId: string | null, action: "password_reset" | "password_reset_denied" | "admin_granted") {
      await db.run(
        "insert into admin_audit_log (id, actor_user_id, target_user_id, action, created_at) values (?, ?, ?, ?, ?)",
        [newId("audit"), actorId, targetId, action, new Date().toISOString()],
      );
    },
    async recentFailedResets(actorId: string, since: string) {
      const row = await db.get<{ count: number }>(
        "select count(*) as count from admin_audit_log where actor_user_id = ? and action = 'password_reset_denied' and created_at >= ?",
        [actorId, since],
      );
      return Number(row?.count ?? 0);
    },
  };

  return { db, users, sessions, places, cuisines, visits, foodItems, refreshes, circles, venueLinkSubmissions, adminAudit };
}

export type Repositories = ReturnType<typeof createRepositories>;

export async function withRepositories<T>(
  fn: (repos: Repositories) => Promise<T>,
  db: SqlClient = getDb(),
): Promise<T> {
  await ensureMigrations(db);
  return fn(createRepositories(db));
}

function placeValues(place: Place): SqlValue[] {
  return (Object.keys(PLACE_FIELD_MAP) as (keyof Place)[]).map((key) => {
    const value = place[key];
    if (PLACE_JSON_FIELDS.has(key)) return encodeJson(value ?? null);
    return (value ?? null) as SqlValue;
  });
}

function placeAssignments(patch: Partial<Place>) {
  const assignments: string[] = [];
  const values: SqlValue[] = [];
  for (const key of Object.keys(patch) as (keyof Place)[]) {
    const column = PLACE_FIELD_MAP[key];
    if (!column || key === "id" || key === "userId" || key === "createdAt") continue;
    assignments.push(`${column} = ?`);
    const value = patch[key];
    values.push(
      PLACE_JSON_FIELDS.has(key) ? encodeJson(value ?? null) : ((value ?? null) as SqlValue),
    );
  }
  return { assignments, values };
}

function columnPlaceholders(columns: string): string {
  return columns.split(",").map(() => "?").join(", ");
}
