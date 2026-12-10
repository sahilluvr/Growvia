import { describe, it, expect } from "vitest";
import { LOCAL_PAGES } from "@/lib/local/pages.generated";
import { authorOf, TEAM, AUTHOR } from "@/lib/blog";

describe("local market pages", () => {
  const uae = LOCAL_PAGES.filter((p) => p.country === "United Arab Emirates");
  it("has the UAE emirate and city guides, credited to the Growvia Team", () => {
    expect(uae.map((p) => p.slug).sort()).toEqual(["abu-dhabi-uae", "ajman-uae", "al-ain-uae", "dubai-uae", "fujairah-uae", "ras-al-khaimah-uae", "sharjah-uae", "umm-al-quwain-uae"]);
    for (const p of uae) {
      expect(authorOf(p)).toBe(TEAM);
      expect(p.body).toMatch(/## Frequently asked questions/);
      expect(p.body).toMatch(/^::finder /m);
    }
  });
  it("US pages keep their country and the Growvia Team byline", () => {
    const us = LOCAL_PAGES.filter((p) => p.country === "United States");
    expect(us.length).toBe(25);
    for (const p of us) expect(authorOf(p)).toBe(TEAM);
    expect(AUTHOR).toBe(TEAM);
  });
  it("every local page has its own publish date", () => {
    const dates = LOCAL_PAGES.filter((p) => p.country !== "United States").map((p) => p.published);
    expect(new Set(dates).size).toBe(dates.length);
  });
});
