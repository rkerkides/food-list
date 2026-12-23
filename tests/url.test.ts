import { describe, expect, it } from "vitest";
import { displayUrl, normalizeWebUrl } from "@/lib/utils/url";

describe("normalizeWebUrl", () => {
  it.each([
    ["costas.com.cy", "https://costas.com.cy"],
    [" www.costas.com.cy/menu ", "https://www.costas.com.cy/menu"],
    ["http://costas.cy", "http://costas.cy"],
    ["https://a.cy; https://b.cy", "https://a.cy"],
  ])("makes %j a working link", (input, expected) => {
    expect(normalizeWebUrl(input)).toBe(expected);
  });

  it.each(["", null, "javascript:alert(1)", "data:text/html,x", "mailto:a@b.cy", "not a site", "https://user:pw@a.cy", "localhost"])(
    "refuses %j",
    (input) => expect(normalizeWebUrl(input)).toBeNull(),
  );

  it("shortens a link for display", () => {
    expect(displayUrl("https://www.costas.com.cy/")).toBe("costas.com.cy");
  });
});
