"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import {
  addPlaceSchema,
  manualPlaceSchema,
  placeStatusSchema,
  reviewNoteSchema,
  SPEND_RANGE_MESSAGE,
  updatePlaceSchema,
  VENUE_BUDGET_MESSAGE,
  venueLinkSubmissionSchema,
  venueReviewSchema,
  type AddPlaceForm,
  type ManualPlaceForm,
  type UpdatePlaceForm,
} from "@/lib/domain/schemas";
import {
  VENUE_LINK_SUBMISSION_STATUSES,
  type PlaceStatus,
  type VenueLinkSubmissionStatus,
} from "@/lib/domain/types";
import {
  addPlaceFromProvider,
  createManualPlace,
  deletePlace,
  refreshPlace,
  setPlaceStatus,
  updatePlace,
} from "@/lib/services/places";
import { validateCuisines, validatePlaceCuisines } from "@/lib/services/cuisines";
import { resolveEditablePlace } from "@/lib/services/sharing";
import type { DuplicateMatch } from "@/lib/domain/place-merge";
import { enqueueLinkedVenueForReview, reviewVenueLink, submitVenueLink } from "@/lib/services/venue-link-submissions";
import { completeVenueReview, dismissVenueReviewContradiction, type VenueReviewDetails } from "@/lib/services/venue-review";

const SHARED_EDITING_DISABLED = "This shared place can only be edited by its owner.";

export async function submitVenueLinkAction(input: { googleMapsUrl: string; note?: string | null }) {
  const user = await requireUser();
  const parsed = venueLinkSubmissionSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Enter a valid link." };
  await submitVenueLink(user.id, parsed.data);
  revalidatePath("/profile/review-queue");
  return { ok: true as const };
}

export async function enqueueLinkedVenueForReviewAction(placeId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const result = await enqueueLinkedVenueForReview(user.id, placeId);
  if (result.status === "queued") {
    revalidatePath("/profile/review-queue");
    return { ok: true };
  }
  return { ok: false, error: result.status === "already_queued" ? "This venue is already in the review queue." : result.status === "forbidden" ? "Only the person who saved this place can change it." : result.status === "no_link" ? "This venue has no Google Maps link." : "That venue could not be found." };
}

export async function reviewVenueLinkAction(id: string, status: VenueLinkSubmissionStatus, reviewNote: string | null) {
  const user = await requireUser();
  // Completing adds the venue, so it only happens through completeVenueLinkReviewAction.
  if (!(VENUE_LINK_SUBMISSION_STATUSES as readonly string[]).includes(status) || status === "completed") {
    return { ok: false as const, error: "Choose a valid review status." };
  }
  const note = reviewNoteSchema.safeParse(reviewNote);
  if (!note.success) return { ok: false as const, error: note.error.issues[0]?.message ?? "Enter a valid review note." };
  const result = await reviewVenueLink(id, user.id, status, note.data);
  if (result.status === "forbidden") return { ok: false as const, error: "Only you or someone in a shared circle can review this suggestion." };
  if (result.status === "not_found") return { ok: false as const, error: "That suggestion no longer exists." };
  revalidatePath("/profile/review-queue");
  return { ok: true as const };
}

/** First venue-review issue as a user-facing message; budget bounds share one message, the range rule keeps its own. */
function venueReviewError(issues: { path: PropertyKey[]; message: string }[]) {
  const issue = issues[0];
  if (!issue) return "Could not complete this review.";
  const field = issue.path[0];
  if ((field === "expectedSpendMin" || field === "expectedSpendMax") && issue.message !== SPEND_RANGE_MESSAGE) {
    return VENUE_BUDGET_MESSAGE;
  }
  return issue.path.length === 0 ? "Could not complete this review." : issue.message;
}

export async function completeVenueLinkReviewAction(
  id: string,
  details: VenueReviewDetails,
  reviewNote: string | null,
): Promise<{ ok: true; placeId: string; added: string[]; contradictions: number } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = venueReviewSchema.safeParse(details);
  if (!parsed.success) return { ok: false, error: venueReviewError(parsed.error.issues) };
  const note = reviewNoteSchema.safeParse(reviewNote);
  if (!note.success) return { ok: false, error: note.error.issues[0]?.message ?? "Enter a valid review note." };
  const outcome = await completeVenueReview(user.id, id, {
    ...parsed.data,
    expectedSpendMin: parsed.data.expectedSpendMin ?? null,
    expectedSpendMax: parsed.data.expectedSpendMax ?? null,
  }, note.data);
  if (outcome.status === "forbidden") return { ok: false, error: "Only you or someone in a shared circle can complete this review." };
  if (outcome.status === "not_found") return { ok: false, error: "That suggestion no longer exists." };
  if (outcome.status === "invalid_cuisines") return { ok: false, error: outcome.error };
  if (outcome.status === "duplicate") return { ok: false, error: "This venue matches another saved place. Open that place and complete the review there." };
  if (outcome.status !== "completed") return { ok: false, error: "Could not complete this review." };
  revalidatePath("/");
  revalidatePath("/places");
  revalidatePath(`/places/${outcome.placeId}`);
  revalidatePath("/profile/review-queue");
  return { ok: true, placeId: outcome.placeId, added: outcome.added, contradictions: outcome.contradictions.length };
}

export async function dismissVenueReviewContradictionAction(
  placeId: string,
  contradictionId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const outcome = await dismissVenueReviewContradiction(user.id, placeId, contradictionId);
  if (outcome !== "dismissed") return { ok: false, error: outcome === "forbidden" ? "You cannot dismiss this reference." : "That reference no longer exists." };
  revalidatePath(`/places/${placeId}`);
  return { ok: true };
}

export type AddPlaceResult =
  | { ok: true; placeId: string }
  | {
      ok: false;
      error: string;
      code?: "duplicate" | "validation" | "provider";
      duplicate?: { placeId: string; name: string; reason: string };
    };

/** Names the first thing to fix. A problem inside the search result itself is not something the user can edit. */
function placeValidationError(issues: { path: PropertyKey[]; message: string }[]) {
  const issue = issues[0];
  if (!issue || issue.path[0] === "result") return "That search result could not be read. Go back and choose it again.";
  return issue.message;
}

export async function addPlaceAction(input: AddPlaceForm): Promise<AddPlaceResult> {
  const user = await requireUser();
  const parsed = addPlaceSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: placeValidationError(parsed.error.issues), code: "validation" };
  }

  const cuisineCheck = await validatePlaceCuisines(
    user.id,
    parsed.data.cuisines ?? parsed.data.result.cuisines,
    parsed.data.result.cuisines,
  );
  if (!cuisineCheck.ok) return { ok: false, error: cuisineCheck.error, code: "validation" };
  parsed.data.cuisines = cuisineCheck.cuisines;

  try {
    const outcome = await addPlaceFromProvider(user.id, parsed.data);
    if (outcome.status === "created") {
      revalidatePath("/");
      revalidatePath("/places");
      return { ok: true, placeId: outcome.place.id };
    }

    return {
      ok: false,
      code: "duplicate",
      error: "That place looks like a duplicate.",
      duplicate: {
        placeId: outcome.duplicate.place.id,
        name: outcome.duplicate.place.name,
        reason:
          outcome.status === "already_saved"
            ? "It is already in your list"
            : duplicateReason(outcome.duplicate.reason),
      },
    };
  } catch (error) {
    console.error("addPlaceAction failed", error);
    return { ok: false, error: "Could not save that place. Please try again.", code: "provider" };
  }
}

export async function createManualPlaceAction(input: ManualPlaceForm): Promise<AddPlaceResult> {
  const user = await requireUser();
  const parsed = manualPlaceSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: placeValidationError(parsed.error.issues), code: "validation" };
  }

  const cuisineCheck = await validateCuisines(user.id, parsed.data.cuisines ?? []);
  if (!cuisineCheck.ok) return { ok: false, error: cuisineCheck.error, code: "validation" };
  parsed.data.cuisines = cuisineCheck.cuisines;

  const outcome = await createManualPlace(user.id, parsed.data);
  if (outcome.status === "created") {
    revalidatePath("/");
    revalidatePath("/places");
    return { ok: true, placeId: outcome.place.id };
  }

  return {
    ok: false,
    code: "duplicate",
    error: "That place looks like a duplicate.",
    duplicate: {
      placeId: outcome.duplicate.place.id,
      name: outcome.duplicate.place.name,
      reason:
        duplicateReason(outcome.duplicate.reason),
    },
  };
}

export async function updatePlaceAction(
  placeId: string,
  input: UpdatePlaceForm,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = updatePlaceSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Those details were not valid." };
  }

  const access = await resolveEditablePlace(user.id, placeId);
  if (access.access === "forbidden") return { ok: false, error: SHARED_EDITING_DISABLED };
  if (access.access === "not_found" || !access.ownerUserId) {
    return { ok: false, error: "That place could not be found." };
  }

  const storedMin = access.place?.expectedSpendMin;
  const newMax = parsed.data.expectedSpendMax;
  if (parsed.data.expectedSpendMin === undefined && typeof newMax === "number" && storedMin != null && storedMin > newMax) {
    return { ok: false, error: SPEND_RANGE_MESSAGE };
  }

  if (parsed.data.cuisines !== undefined) {
    const cuisineCheck = await validatePlaceCuisines(
      access.ownerUserId,
      parsed.data.cuisines,
      access.place?.cuisines ?? [],
    );
    if (!cuisineCheck.ok) return { ok: false, error: cuisineCheck.error };
    parsed.data.cuisines = cuisineCheck.cuisines;
  }

  const updated = await updatePlace(access.ownerUserId, placeId, parsed.data);
  if (!updated) return { ok: false, error: "That place is not in your list." };

  revalidatePath("/");
  revalidatePath("/places");
  revalidatePath(`/places/${placeId}`);
  revalidatePath("/profile/data-status");
  return { ok: true };
}

export async function setPlaceStatusAction(
  placeId: string,
  status: PlaceStatus,
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const parsedStatus = placeStatusSchema.safeParse(status);
  if (!parsedStatus.success) return { ok: false, error: "Choose a valid status." };
  const access = await resolveEditablePlace(user.id, placeId);
  if (access.access !== "allowed" || !access.ownerUserId) {
    return { ok: false, error: access.access === "forbidden" ? SHARED_EDITING_DISABLED : "That place could not be found." };
  }
  await setPlaceStatus(access.ownerUserId, placeId, parsedStatus.data);
  revalidatePath("/");
  revalidatePath("/places");
  revalidatePath(`/places/${placeId}`);
  revalidatePath("/profile/data-status");
  return { ok: true };
}

export async function deletePlaceAction(placeId: string): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const access = await resolveEditablePlace(user.id, placeId);
  if (access.access === "not_found" || !access.ownerUserId) {
    return { ok: false, error: "That place could not be found." };
  }
  if (access.ownerUserId !== user.id) {
    return { ok: false, error: "Only the owner can permanently delete a shared place." };
  }
  await deletePlace(access.ownerUserId, placeId);
  revalidatePath("/");
  revalidatePath("/places");
  return { ok: true };
}

export interface RefreshActionResult {
  ok: boolean;
  status: string;
  message: string;
  changed: string[];
  preserved: string[];
}

export async function refreshPlaceAction(placeId: string): Promise<RefreshActionResult> {
  const user = await requireUser();
  const access = await resolveEditablePlace(user.id, placeId);
  if (access.access !== "allowed" || !access.ownerUserId) {
    return {
      ok: false,
      status: access.access,
      message: access.access === "forbidden" ? SHARED_EDITING_DISABLED : "That place could not be found.",
      changed: [],
      preserved: [],
    };
  }
  const outcome = await refreshPlace(access.ownerUserId, placeId);
  revalidatePath(`/places/${placeId}`);
  revalidatePath("/places");

  return {
    ok: outcome.status === "updated" || outcome.status === "unchanged",
    status: outcome.status,
    message: outcome.message,
    changed: outcome.changed,
    preserved: outcome.preserved,
  };
}

function duplicateReason(reason: DuplicateMatch["reason"]): string {
  switch (reason) {
    case "provider_id":
      return "It is the same venue";
    case "same_name_nearby":
      return "Same name, very close by";
    case "same_name_address":
      return "Same name in the same city";
    case "same_name_only":
      return "Same name, and no city to tell them apart";
  }
}
