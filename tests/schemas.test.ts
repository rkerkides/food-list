import { describe, expect, it } from "vitest";
import { addPlaceSchema, manualPlaceSchema, placeStatusSchema, updatePlaceSchema, visitSchema } from "@/lib/domain/schemas";

const searchResult = {
  provider: "manual" as const,
  providerPlaceId: "manual-1",
  name: "Range Taverna",
  category: "restaurant" as const,
  cuisines: [],
};

const schemas = [
  { name: "addPlaceSchema", schema: addPlaceSchema, base: { result: searchResult } },
  { name: "manualPlaceSchema", schema: manualPlaceSchema, base: { name: "Range Taverna" } },
  { name: "updatePlaceSchema", schema: updatePlaceSchema, base: {} },
] as const;

describe.each(schemas)("$name spend range", ({ schema, base }) => {
  const parse = (expectedSpendMin: number | string | null, expectedSpendMax: number | string | null) =>
    schema.safeParse({ ...base, expectedSpendMin, expectedSpendMax });

  it("accepts a minimum below the maximum", () => {
    expect(parse(15, 25).success).toBe(true);
  });

  it("accepts an equal minimum and maximum", () => {
    expect(parse(20, 20).success).toBe(true);
  });

  it("accepts a range with only one side set", () => {
    expect(parse(15, null).success).toBe(true);
    expect(parse(null, 25).success).toBe(true);
    expect(parse("15", "").success).toBe(true);
  });

  it("rejects a minimum above the maximum on expectedSpendMax", () => {
    const result = parse(40, 20);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]).toMatchObject({ path: ["expectedSpendMax"], message: "Minimum can't exceed maximum" });
  });

  it("rejects an inverted range given as strings", () => {
    const result = parse("40", "20");
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toBe("Minimum can't exceed maximum");
  });
});

describe("placeStatusSchema", () => {
  it.each(["wishlist", "saved", "favourite", "archived"])("accepts %s", (status) => {
    expect(placeStatusSchema.safeParse(status).success).toBe(true);
  });

  it.each(["deleted", "", "Saved", null, 1])("rejects %j", (status) => {
    expect(placeStatusSchema.safeParse(status).success).toBe(false);
  });
});

describe("typed text", () => {
  const manual = (extra: object) => manualPlaceSchema.safeParse({ name: "Range Taverna", ...extra });
  const visit = (extra: object) => visitSchema.safeParse({ placeId: "plc_1", visitedAt: "2026-01-10", ...extra });
  const message = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message;

  it("reads ratings and coordinates typed with a decimal comma", () => {
    const parsed = updatePlaceSchema.parse({ publicRating: "4,6", latitude: "35,166", longitude: "33.36" });
    expect(parsed).toMatchObject({ publicRating: 4.6, latitude: 35.166, longitude: 33.36 });
    expect(updatePlaceSchema.safeParse({ publicRating: "4,6,1" }).success).toBe(false);
  });

  it("reads a decimal comma and refuses text that is not one number", () => {
    expect(visit({ spendPerPerson: "12,50" }).data?.spendPerPerson).toBe(12.5);
    expect(message(visit({ spendPerPerson: "12-15" }))).toMatch(/^Spend per person needs a single amount/);
    expect(message(visit({ partySize: 2.5 }))).toBe("The number of people must be a whole number.");
  });

  it("completes a website and refuses a script link", () => {
    expect(manual({ website: "costas.com.cy" }).data?.website).toBe("https://costas.com.cy");
    expect(message(manual({ googleMapsUrl: "javascript:alert(1)" }))).toMatch(/Google Maps link/);
  });

  it("says which field is too long", () => {
    expect(message(manual({ name: "x".repeat(121) }))).toMatch(/name to 120/);
    expect(message(visit({ thoughts: "x".repeat(2001) }))).toMatch(/thoughts to 2000/);
  });

  it("accepts only a real date that is not in the future", () => {
    expect(visit({}).success).toBe(true);
    for (const visitedAt of ["", "2026-02-31", "0026-01-01", "2999-01-01"]) {
      expect(message(visit({ visitedAt }))).toBe("Choose the date you went, today or earlier.");
    }
  });
});
