/* Customer stories (v087). Add a story only with the customer's written permission and real numbers they agree to publish.
   Each entry becomes /customers/<slug>. Leave the list empty until there's a real one — the page then invites customers to share. */
export type CaseStudy = {
  slug: string;
  company: string;            // as the customer wants it shown
  who: string;                // e.g. "Web design agency, Austin TX"
  person?: string;            // name and role, only with permission
  summary: string;            // one sentence for the card
  results: { value: string; label: string }[];   // e.g. { value: "14", label: "calls booked in 30 days" }
  challenge: string;
  approach: string[];         // what they did in Growvia, step by step
  outcome: string;
  quote?: string;             // exact words, approved by the customer
  published: string;          // YYYY-MM-DD
};

export const CASE_STUDIES: CaseStudy[] = [];
