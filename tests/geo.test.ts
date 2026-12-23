import { describe, expect, it } from "vitest";
import { CITY_CENTROIDS, distanceFromOrigin, resolveOrigin, searchVariants } from "@/lib/domain/geo";
import { makePlace } from "./fixtures";

describe("resolveOrigin", () => {
  const places = [
    makePlace({ id: "a", area: "Kakopetria", city: "Nicosia", latitude: 34.98, longitude: 32.9 }),
    makePlace({ id: "b", area: "Kakopetria", city: "Nicosia", latitude: 35, longitude: 32.92 }),
  ];

  it("has no origin, and so no distance, until the user gives one", () => {
    expect(resolveOrigin(places)).toBeNull();
    expect(resolveOrigin(places, { originArea: " " })).toBeNull();
    expect(distanceFromOrigin(places[0], null)).toBeNull();
  });

  it("prefers an exact point, then a known area, then the middle of the saved places there", () => {
    const point = { latitude: 35.1, longitude: 33.3 };
    expect(resolveOrigin(places, { origin: point, originArea: "Paphos" })).toEqual(point);
    expect(resolveOrigin(places, { originArea: "Lemesos" })).toEqual(CITY_CENTROIDS.Limassol);
    expect(resolveOrigin(places, { originArea: "kakopetria" })).toEqual({
      latitude: expect.closeTo(34.99, 5),
      longitude: expect.closeTo(32.91, 5),
    });
  });

  it("does not guess an area it does not know", () => {
    expect(resolveOrigin(places, { originArea: "pol" })).toBeNull();
  });
});

describe("searchVariants", () => {
  it("knows the Greek and local spellings of a town", () => {
    expect(searchVariants("lefkosia")).toEqual(["lefkosia", "nicosia"]);
    expect(searchVariants("λεμεσος")).toEqual(["λεμεσος", "limassol"]);
    expect(searchVariants("pizza")).toEqual(["pizza"]);
  });
});
