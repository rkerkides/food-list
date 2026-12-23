import { describe, expect, it } from "vitest";
import { AmountError, parseAmount, readAmount } from "@/lib/utils/amount";
import { formatBudgetRange, formatEur } from "@/lib/utils/format";

describe("parseAmount", () => {
  it.each([
    ["24", 24], ["12.5", 12.5], ["12,50", 12.5], ["€24", 24], ["24€", 24], ["24 euro", 24],
    ["24 ευρώ", 24], ["1.234,50", 1234.5], ["1,234.50", 1234.5], ["1.200", 1200], [" 8 ", 8], ["", null], ["  ", null],
  ])("reads %j as %j", (raw, value) => expect(parseAmount(raw)).toEqual({ ok: true, value }));

  it.each(["15-20", "-5", "abc", "about 20", "1.2.3", "12,,5", "€", "10/20"])("refuses %j instead of guessing", (raw) =>
    expect(parseAmount(raw)).toEqual({ ok: false }),
  );

  it("names the field in the message", () => {
    expect(() => readAmount("15-20", "Spend per person")).toThrow(AmountError);
    expect(() => readAmount("15-20", "Spend per person")).toThrow(/^Spend per person needs a single amount/);
  });
});

describe("money display", () => {
  it("keeps the cents someone entered", () => {
    expect(formatEur(12.5)).toBe("€12.50");
    expect(formatEur(12)).toBe("€12");
    expect(formatBudgetRange(9.5, 12)).toBe("€9.50–€12/person");
  });
});
