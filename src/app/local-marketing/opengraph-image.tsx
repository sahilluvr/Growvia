import { ogCard, OG_SIZE } from "@/lib/site/og";
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Growvia local marketing guides for the USA and UAE";
export default function Image() {
  return ogCard("Local marketing for the USA and the UAE.", "Los Angeles, Houston, Chicago, Miami, Dubai, Abu Dhabi, Sharjah and more — competition, seasons and local rules.", "Local playbooks");
}
