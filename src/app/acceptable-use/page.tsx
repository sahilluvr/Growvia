import type { Metadata } from "next";
import { LegalPage } from "@/components/site/Legal";
import { CONTACT_EMAIL } from "@/lib/site/features";

export const metadata: Metadata = { title: "Acceptable use", description: "What you can and can't do with Growvia's lead finder, email campaigns, WhatsApp and social tools, and how we protect recipients and your sender reputation.", alternates: { canonical: "/acceptable-use" } };

export default function AcceptableUse() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <LegalPage title="Acceptable use" updated="12 December 2026">
      <section><p>Growvia helps you find businesses and reach them with relevant, honest messages. These rules keep recipients safe and keep your email domain out of spam folders. They&apos;re part of our <a href="/terms">terms of service</a>.</p></section>
      <section>
        <h2>Outreach you can do</h2>
        <ul>
          <li>Email businesses about something relevant to their work, using contact details they publish (for example on their website or Google profile).</li>
          <li>Follow up a few times, and stop when someone replies or asks you to stop.</li>
          <li>Email people who asked to hear from you: customers, enquiries, newsletter sign-ups.</li>
        </ul>
      </section>
      <section>
        <h2>Not allowed</h2>
        <ul>
          <li>Bought or scraped lists of personal email addresses, or emailing consumers who never asked to hear from you.</li>
          <li>Misleading subject lines, fake “Re:” or “Fwd:” threads, or hiding who you are.</li>
          <li>Removing or hiding the unsubscribe link or your postal address, or emailing anyone who opted out.</li>
          <li>Phishing, malware, illegal products, adult content, gambling, debt or get-rich-quick offers, or anything that breaks the law where you or your recipients are.</li>
          <li>Using several mailboxes or projects to get around sending limits or a pause.</li>
        </ul>
      </section>
      <section>
        <h2>What Growvia does automatically</h2>
        <ul>
          <li>Adds an unsubscribe link and your business postal address to every campaign email (required by the US CAN-SPAM Act).</li>
          <li>Keeps an account-wide do-not-email list: people who unsubscribed, bounced or marked you as spam are never emailed by your campaigns again.</li>
          <li>Starts new mailboxes with a warm-up, so sending grows gradually.</li>
          <li>Pauses a mailbox&apos;s campaigns if more than 3% of emails bounce in a week, or after a spam complaint, and tells you why.</li>
        </ul>
      </section>
      <section>
        <h2>Laws to know</h2>
        <p>You&apos;re responsible for following the rules where you send: the CAN-SPAM Act in the US, the UAE&apos;s data protection law and telemarketing rules, GDPR and PECR in the UK and EU, and CASL in Canada (which needs consent before most commercial email). When in doubt, ask a lawyer.</p>
      </section>
      <section>
        <h2>If rules are broken</h2>
        <p>We may pause campaigns, limit sending or close accounts that break these rules, without refunds for the current period. To report abuse, email {mail}.</p>
      </section>
    </LegalPage>
  );
}
