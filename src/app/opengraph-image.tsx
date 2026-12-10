import { ogCard, OG_SIZE } from "@/lib/site/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Growvia — find local businesses, reach them, win clients";

export default function Image() {
  return ogCard("Find businesses. Reach them. Win clients.", "Leads from Google Maps with their emails, personal campaigns from your own mailbox, prospect audits and one inbox.");
}
