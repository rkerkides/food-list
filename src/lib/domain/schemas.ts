import { z } from "zod";
import {
  CYPRUS_CITIES,
  FOOD_ITEM_CATEGORIES,
  PLACE_CATEGORIES,
  PLACE_STATUSES,
  VISIT_OCCASIONS,
} from "./types";
import { amountMessage, parseAmount } from "@/lib/utils/amount";
import { normalizeWebUrl } from "@/lib/utils/url";

const optionalString = z
  .string()
  .trim()
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

/** Longest values the screens are designed to show. */
const LIMITS = { name: 120, short: 100, address: 200, note: 2000, comment: 500, url: 2000, tag: 40 } as const;

const tooLong = (label: string, max: number) => `Keep the ${label} to ${max} characters or fewer.`;

const limitedText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, tooLong(label, max))
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional();

const webUrl = (label: string) =>
  z
    .string()
    .trim()
    .max(LIMITS.url, tooLong(label, LIMITS.url))
    .transform((value, ctx) => {
      if (value.length === 0) return null;
      const url = normalizeWebUrl(value);
      if (url) return url;
      ctx.addIssue({ code: "custom", message: `The ${label} does not look like a web address.` });
      return z.NEVER;
    })
    .nullable()
    .optional();

const googleMapsUrl = webUrl("Google Maps link");

const tagList = z
  .array(z.string().trim().max(LIMITS.tag, tooLong("tags", LIMITS.tag)))
  .max(12, "Use up to 12 tags.")
  .optional();

const cuisineList = z.array(z.string()).max(12, "Choose up to 12 cuisines.").optional();

/** A number, or text a person typed. Text that is not clearly one number is an error, never dropped. */
const numeric = (
  min: number,
  max: number,
  label: string,
  read: (text: string) => number,
  unreadable = `${label} needs a single number.`,
) => {
  const range = `${label} must be between ${min} and ${max}.`;
  return z
    .union([z.number({ error: unreadable }), z.string()], { error: unreadable })
    .transform((value, ctx) => {
      if (typeof value === "string" && value.trim() === "") return null;
      const parsed = typeof value === "number" ? value : read(value);
      if (Number.isFinite(parsed)) return parsed;
      ctx.addIssue({ code: "custom", message: unreadable });
      return z.NEVER;
    })
    .refine((value) => value === null || (value >= min && value <= max), { message: range })
    .nullable()
    .optional();
};

/** Plain numbers such as ratings and coordinates; phone keypads in Cyprus often offer only a comma. */
const optionalNumber = (min: number, max: number, label = "This number") =>
  numeric(min, max, label, (text) => Number(text.trim().replace(",", ".")));

const optionalInteger = (min: number, max: number, label: string) =>
  optionalNumber(min, max, label).refine((value) => value == null || Number.isInteger(value), {
    message: `${label} must be a whole number.`,
  });

/** Euro as typed: "24", "12,50", "€1.234,50". */
const optionalAmount = (max: number, label: string) =>
  numeric(
    0,
    max,
    label,
    (text) => {
      const amount = parseAmount(text);
      return amount.ok ? (amount.value ?? NaN) : NaN;
    },
    amountMessage(label),
  );

const spendFields = {
  expectedSpendMin: optionalAmount(2000, "Expected spend"),
  expectedSpendMax: optionalAmount(2000, "Expected spend"),
};

export const placeStatusSchema = z.enum(PLACE_STATUSES);

export const SPEND_RANGE_MESSAGE = "Minimum can't exceed maximum";

/** Shared rule for every place schema: when both spends are set, the minimum may not exceed the maximum. */
const spendRange = (
  value: { expectedSpendMin?: number | null; expectedSpendMax?: number | null },
  ctx: z.RefinementCtx,
) => {
  const { expectedSpendMin: min, expectedSpendMax: max } = value;
  if (min != null && max != null && min > max) {
    ctx.addIssue({ code: "custom", path: ["expectedSpendMax"], message: SPEND_RANGE_MESSAGE });
  }
};

export const placeSearchResultSchema = z.object({
  provider: z.enum(["osm", "demo", "google", "manual"]),
  providerPlaceId: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(PLACE_CATEGORIES),
  cuisines: z.array(z.string()).default([]),
  address: optionalString,
  city: optionalString,
  area: optionalString,
  district: optionalString,
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  publicRating: z.number().nullable().optional(),
  publicRatingCount: z.number().nullable().optional(),
  priceLevel: z.number().nullable().optional(),
  website: optionalString,
  phone: optionalString,
  openingHours: z.any().nullable().optional(),
  photoRef: optionalString,
  externalMeta: z.record(z.string(), z.unknown()).nullable().optional(),
});

const placeName = z.string().trim().min(2, "Give the place a name.").max(LIMITS.name, tooLong("name", LIMITS.name));

export const addPlaceSchema = z.object({
  result: placeSearchResultSchema,
  name: placeName.optional(),
  city: limitedText("city", LIMITS.short),
  area: limitedText("area", LIMITS.short),
  address: limitedText("address", LIMITS.address),
  googleMapsUrl,
  website: webUrl("website"),
  phone: limitedText("phone number", LIMITS.short),
  ...spendFields,
  cuisines: cuisineList,
  tags: tagList,
  note: limitedText("note", LIMITS.note),
  savedReason: limitedText("reason", LIMITS.note),
  status: z.enum(PLACE_STATUSES).optional(),
  category: z.enum(PLACE_CATEGORIES).optional(),
  /** Set when the user has been warned about a likely duplicate and confirmed. */
  force: z.boolean().optional(),
}).superRefine(spendRange);

export const manualPlaceSchema = z.object({
  name: placeName,
  category: z.enum(PLACE_CATEGORIES).default("restaurant"),
  cuisines: cuisineList,
  address: limitedText("address", LIMITS.address),
  city: z.enum(CYPRUS_CITIES).nullable().optional(),
  area: limitedText("area", LIMITS.short),
  district: limitedText("district", LIMITS.short),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  googleMapsUrl,
  website: webUrl("website"),
  phone: limitedText("phone number", LIMITS.short),
  ...spendFields,
  tags: tagList,
  note: limitedText("note", LIMITS.note),
  savedReason: limitedText("reason", LIMITS.note),
  status: z.enum(PLACE_STATUSES).optional(),
  force: z.boolean().optional(),
}).superRefine(spendRange);

const CIRCLE_NAME_MESSAGE = "Give the circle a name between 2 and 60 characters.";
export const circleNameSchema = z.string().trim().min(2, CIRCLE_NAME_MESSAGE).max(60, CIRCLE_NAME_MESSAGE);
export const circleInviteSchema = z.object({
  circleId: z.string().min(1),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
});
export const circleResponseSchema = z.object({ circleId: z.string().min(1), accept: z.boolean() });

export const venueLinkSubmissionSchema = z.object({
  googleMapsUrl: z
    .string()
    .trim()
    .max(LIMITS.url, tooLong("link", LIMITS.url))
    .transform((value) => normalizeWebUrl(value) ?? "")
    .refine((value) => {
      if (!value) return false;
      const host = new URL(value).hostname.toLowerCase();
      return host === "maps.app.goo.gl" || host === "goo.gl" || host.endsWith(".google.com") || host === "google.com";
    }, "Paste a Google Maps place link"),
  note: optionalString.pipe(z.string().max(1000).nullable().optional()),
});

export const VENUE_NAME_MESSAGE = "Add the venue name before completing the review.";
export const VENUE_TYPE_MESSAGE = "Choose a valid venue type.";
export const VENUE_BUDGET_MESSAGE = "Enter a valid per-person budget.";

/** Trimmed text with a length cap; blank becomes null. */
const nullableText = (max: number, label: string) =>
  z
    .string({ error: `Enter a valid ${label}.` })
    .trim()
    .max(max, `Keep the ${label} to ${max} characters or fewer.`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable();

/** Reviewer note on a venue-link submission (status change or completed review). */
export const reviewNoteSchema = nullableText(1000, "review note");

/** Numbers only (no string coercion), then the shared 0–2000 bounds. */
const venueBudget = z
  .unknown()
  .refine((value): boolean => value == null || typeof value === "number", VENUE_BUDGET_MESSAGE)
  .pipe(optionalNumber(0, 2000));

/** Details a reviewer confirms when completing a venue-link review. */
export const venueReviewSchema = z.object({
  name: z
    .string({ error: VENUE_NAME_MESSAGE })
    .trim()
    .min(2, VENUE_NAME_MESSAGE)
    .max(120, "Keep the venue name to 120 characters or fewer."),
  category: z.enum(PLACE_CATEGORIES, { error: VENUE_TYPE_MESSAGE }).nullable(),
  cuisines: z
    .array(
      z
        .string({ error: "Choose valid cuisines." })
        .trim()
        .min(1, "Remove the empty cuisine.")
        .max(50, "Keep each cuisine to 50 characters or fewer."),
      { error: "Choose valid cuisines." },
    )
    .max(12, "Choose up to 12 cuisines."),
  address: nullableText(200, "address"),
  area: nullableText(100, "area"),
  expectedSpendMin: venueBudget,
  expectedSpendMax: venueBudget,
}).superRefine(spendRange);

export const updatePlaceSchema = z.object({
  name: placeName.optional(),
  category: z.enum(PLACE_CATEGORIES).optional(),
  cuisines: cuisineList,
  city: limitedText("city", LIMITS.short),
  area: limitedText("area", LIMITS.short),
  address: limitedText("address", LIMITS.address),
  latitude: optionalNumber(-90, 90, "Latitude"),
  longitude: optionalNumber(-180, 180, "Longitude"),
  publicRating: optionalNumber(0, 5, "The public rating"),
  publicRatingCount: optionalInteger(0, 10_000_000, "The number of ratings"),
  googleMapsUrl,
  website: webUrl("website"),
  phone: limitedText("phone number", LIMITS.short),
  ...spendFields,
  tags: tagList,
  note: limitedText("note", LIMITS.note),
  savedReason: limitedText("reason", LIMITS.note),
  status: z.enum(PLACE_STATUSES).optional(),
}).superRefine(spendRange);

const rating = z.number().min(1, "Ratings go from 1 to 5.").max(5, "Ratings go from 1 to 5.").nullable().optional();

export const foodItemSchema = z.object({
  name: z.string().trim().min(1, "Name the dish.").max(LIMITS.name, tooLong("dish name", LIMITS.name)),
  category: z.enum(FOOD_ITEM_CATEGORIES).nullable().optional(),
  rating,
  comment: limitedText("dish comment", LIMITS.comment),
  isHighlight: z.boolean().optional(),
  price: optionalAmount(2000, "The dish price"),
});

/** A real calendar date, no later than tomorrow so time zones never block "today". */
const visitDate = z.string().refine((value) => {
  const day = value.slice(0, 10);
  const time = Date.parse(`${day}T12:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(time)) return false;
  if (new Date(time).toISOString().slice(0, 10) !== day) return false;
  return day >= "1950-01-01" && time <= Date.now() + 36 * 3_600_000;
}, "Choose the date you went, today or earlier.");

export const visitSchema = z.object({
  placeId: z.string().min(1),
  visitedAt: visitDate,
  occasion: z.enum(VISIT_OCCASIONS).nullable().optional(),
  partySize: optionalInteger(1, 50, "The number of people"),
  rating,
  thoughts: limitedText("thoughts", LIMITS.note),
  spendPerPerson: optionalAmount(5000, "Spend per person"),
  wouldReturn: z.boolean().nullable().optional(),
  tags: tagList,
  items: z.array(foodItemSchema).max(30, "Log up to 30 dishes per visit.").default([]),
});

export const decideSchema = z.object({
  area: z.string().nullable().optional(),
  originLatitude: optionalNumber(-90, 90),
  originLongitude: optionalNumber(-180, 180),
  originLabel: optionalString,
  city: z.string().nullable().optional(),
  maxDistanceKm: z.number().min(0.5).max(200).nullable().optional(),
  cuisines: z.array(z.string()).optional(),
  foodQuery: z.string().nullable().optional(),
  maxSpend: z.number().min(1).max(1000).nullable().optional(),
  categories: z.array(z.enum(PLACE_CATEGORIES)).optional(),
  visitState: z.enum(["any", "visited", "unvisited"]).optional(),
  minPublicRating: z.number().min(0).max(5).nullable().optional(),
  minPersonalRating: z.number().min(0).max(5).nullable().optional(),
  occasion: z.enum(VISIT_OCCASIONS).nullable().optional(),
  vibe: z.enum(["quick", "casual", "nicer", "any"]).optional(),
  openNow: z.boolean().optional(),
  favouritesOnly: z.boolean().optional(),
  wishlistOnly: z.boolean().optional(),
  surprise: z.boolean().optional(),
  limit: z.number().int().min(1).max(10).optional(),
});

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(8, "Use at least 8 characters").max(200, "Use at most 200 characters"),
  name: z.string().trim().max(80, tooLong("name", 80)).optional(),
});

/** What the forms send: amounts and links exactly as typed, checked on the server. */
export type AddPlaceForm = z.input<typeof addPlaceSchema>;
export type ManualPlaceForm = z.input<typeof manualPlaceSchema>;
export type UpdatePlaceForm = z.input<typeof updatePlaceSchema>;
export type VisitForm = z.input<typeof visitSchema>;

export type AddPlaceInput = z.infer<typeof addPlaceSchema>;
export type ManualPlaceInput = z.infer<typeof manualPlaceSchema>;
export type VenueLinkSubmissionInput = z.infer<typeof venueLinkSubmissionSchema>;
export type UpdatePlaceInput = z.infer<typeof updatePlaceSchema>;
export type VisitInput = z.infer<typeof visitSchema>;
export type DecideInput = z.infer<typeof decideSchema>;
