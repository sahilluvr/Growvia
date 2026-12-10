import type { Metadata } from "next";
import { requireBusiness } from "@/lib/data";
import { supabaseServer } from "@/lib/data/supabase";
import { Suspense } from "react";
import { PageHeader } from "@/components/app/PageHeader";
import { EmailNav } from "@/components/app/EmailNav";
import { ensureStarterTemplates } from "@/app/email-actions";
import { TemplatesClient } from "./TemplatesClient";
import type { Template } from "@/lib/email/types";

export const metadata: Metadata = { title: "Templates" };

export default async function TemplatesPage() {
  const { business } = await requireBusiness();
  await ensureStarterTemplates();
  const { data } = await supabaseServer().from("email_templates").select("*").order("category").order("name");
  return (
    <>
      <Suspense fallback={null}><EmailNav /></Suspense>
      <PageHeader title="Templates" sub="Reusable emails for campaigns, replies and one-off messages. Use {{first_name}}-style fields to personalise. A new campaign copies the template, so editing a template later doesn't change campaigns you already created; edit the email inside the campaign instead." />
      <TemplatesClient templates={(data ?? []) as Template[]} businessName={business.name} />
    </>
  );
}
