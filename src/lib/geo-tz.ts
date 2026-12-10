/*
 * A best guess at a business's time zone from its Google Maps address, so campaign emails arrive in its business
 * hours. Covers the US (by state), Canada, the UAE, India and other common markets. Unknown → null (the campaign's
 * own time zone is used).
 */
const US: Record<string, string> = {
  CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York", GA: "America/New_York", ME: "America/New_York", MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", NH: "America/New_York", NJ: "America/New_York", NY: "America/New_York", NC: "America/New_York", OH: "America/New_York", PA: "America/New_York", RI: "America/New_York", SC: "America/New_York", VT: "America/New_York", VA: "America/New_York", WV: "America/New_York", IN: "America/Indiana/Indianapolis", KY: "America/New_York",
  AL: "America/Chicago", AR: "America/Chicago", IL: "America/Chicago", IA: "America/Chicago", KS: "America/Chicago", LA: "America/Chicago", MN: "America/Chicago", MS: "America/Chicago", MO: "America/Chicago", NE: "America/Chicago", ND: "America/Chicago", OK: "America/Chicago", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", WI: "America/Chicago",
  AZ: "America/Phoenix", CO: "America/Denver", ID: "America/Boise", MT: "America/Denver", NM: "America/Denver", UT: "America/Denver", WY: "America/Denver",
  CA: "America/Los_Angeles", NV: "America/Los_Angeles", OR: "America/Los_Angeles", WA: "America/Los_Angeles", AK: "America/Anchorage", HI: "Pacific/Honolulu",
};
const CA_PROV: Record<string, string> = { ON: "America/Toronto", QC: "America/Toronto", NS: "America/Halifax", NB: "America/Moncton", NL: "America/St_Johns", PE: "America/Halifax", MB: "America/Winnipeg", SK: "America/Regina", AB: "America/Edmonton", BC: "America/Vancouver" };
const COUNTRY: [RegExp, string][] = [
  [/united arab emirates|\buae\b|dubai|abu dhabi|sharjah|ajman|ras al khaimah|fujairah|umm al quwain|al ain/i, "Asia/Dubai"],
  [/\bindia\b/i, "Asia/Kolkata"], [/united kingdom|\buk\b|england|scotland|wales/i, "Europe/London"], [/\bireland\b/i, "Europe/Dublin"],
  [/saudi arabia/i, "Asia/Riyadh"], [/\bqatar\b/i, "Asia/Qatar"], [/\bkuwait\b/i, "Asia/Kuwait"], [/\boman\b/i, "Asia/Muscat"], [/\bbahrain\b/i, "Asia/Bahrain"],
  [/singapore/i, "Asia/Singapore"], [/malaysia/i, "Asia/Kuala_Lumpur"], [/philippines/i, "Asia/Manila"], [/pakistan/i, "Asia/Karachi"], [/nigeria/i, "Africa/Lagos"], [/kenya/i, "Africa/Nairobi"], [/south africa/i, "Africa/Johannesburg"],
  [/germany/i, "Europe/Berlin"], [/france/i, "Europe/Paris"], [/spain/i, "Europe/Madrid"], [/netherlands/i, "Europe/Amsterdam"], [/new zealand/i, "Pacific/Auckland"],
];

export function guessTimezone(address: string | null | undefined): string | null {
  const a = String(address ?? "");
  if (!a) return null;
  const us = a.match(/,\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?(?:,\s*(?:USA|United States))?\s*$/) ?? a.match(/,\s*([A-Z]{2})\s+\d{5}/);
  if (us && US[us[1]]) return US[us[1]];
  const ca = a.match(/,\s*([A-Z]{2})\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d/);
  if (ca && CA_PROV[ca[1]]) return CA_PROV[ca[1]];
  for (const [re, tz] of COUNTRY) if (re.test(a)) return tz;
  return null;
}
