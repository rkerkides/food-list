import { describe, expect, it } from "vitest";
import { addCuisineToCatalog, listCuisineCatalog, validatePlaceCuisines } from "@/lib/services/cuisines";
import { createTestContext } from "./helpers";

describe("validatePlaceCuisines", () => {
  it("accepts a venue's own label and adds it to the user's catalogue", async () => {
    const { repos, userId } = await createTestContext();
    expect(await validatePlaceCuisines(userId, ["Souvlaki"], ["Souvlaki"], repos)).toEqual({
      ok: true,
      cuisines: ["Souvlaki"],
    });
    expect(await listCuisineCatalog(userId, repos)).toContainEqual(
      expect.objectContaining({ name: "Souvlaki", source: "custom" }),
    );
  });

  it("folds common OpenStreetMap spellings into the standard labels", async () => {
    const { repos, userId } = await createTestContext();
    const labels = ["Coffee Shop", "Steak House", "Fish", "Seafood", "Kebab"];
    expect(await validatePlaceCuisines(userId, labels, labels, repos)).toEqual({
      ok: true,
      cuisines: ["Coffee", "Steakhouse", "Seafood", "Kebab"],
    });
  });

  it("still asks the user to add a name they typed themselves", async () => {
    const { repos, userId } = await createTestContext();
    expect(await validatePlaceCuisines(userId, ["Souvlaki", "Martian"], ["Souvlaki"], repos)).toMatchObject({ ok: false });
  });

  it("drops a provider label the catalogue cannot hold rather than refusing the venue", async () => {
    const { repos, userId } = await createTestContext();
    const long = "x".repeat(60);
    expect(await validatePlaceCuisines(userId, ["Pizza", long], ["Pizza", long], repos)).toEqual({ ok: true, cuisines: ["Pizza"] });
  });

  it("keeps the user's own label when an alias would rename it", async () => {
    const { repos, userId } = await createTestContext();
    await repos.cuisines.create(userId, "Fish", "fish");
    expect(await validatePlaceCuisines(userId, ["Fish"], ["Fish"], repos)).toEqual({ ok: true, cuisines: ["Fish"] });
    expect((await addCuisineToCatalog(userId, "Meze", repos)).ok).toBe(true);
  });
});
