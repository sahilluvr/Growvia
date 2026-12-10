import { track } from "@/lib/events";
import "server-only";
import { repo, siteOrigin } from "@/lib/data";
import { buildCampaign, buildPlan } from "@/lib/engine";
import type { BusinessInput } from "@/lib/data/types";
import { sendTo, p as para } from "@/lib/notify";
import { afterReply } from "@/lib/server/host";
import { startFirstReport } from "@/lib/first-report";

/** Saves the business, builds the plan + first campaign, sends the welcome email and starts the Growth Report.
 *  Returns where to send the user next. Shared by the onboarding form and the one-step sign-up. */
export async function completeOnboarding(r: ReturnType<typeof repo>, input: BusinessInput, o: { newProject?: boolean; workspaceId?: string; plan?: string; interval?: string } = {}): Promise<string> {
  if (o.newProject) {
    const { workspaces } = await r.listWorkspaces();
    const ws = workspaces.find((w) => w.id === o.workspaceId) ?? workspaces[0] ?? (await r.createWorkspace("My workspace"));
    await r.createBusiness(input, ws.id); // also switches to it
  } else {
    await r.saveBusiness(input);
  }
  const plan = buildPlan(input);
  const first = buildCampaign(input, plan.opportunities[0]);
  await Promise.all([
    r.savePlan(plan),
    r.createCampaign({ name: first.name, objective: first.objective, channels: first.channels }, first.items),
    r.addActivity([
      { agent: "Strategist", text: `Built your growth plan — ${plan.opportunities.length} opportunities found.`, tag: "Plan ready" },
      { agent: "Creator", text: `Drafted ${first.items.length} pieces for “${first.name}”. Ready for your review.`, tag: "Content" },
    ]),
  ]);
  const user = await r.getUser();
  const biz = await r.getBusiness();
  if (!o.newProject && user && biz) {
    await afterReply(sendTo({
      ownerId: user.id, businessId: biz.id, type: "welcome", to: user.email, dedupe: user.id,
      subject: `Welcome to Growvia, ${user.name.split(" ")[0]} — your first 20 leads are a click away`,
      title: `Your Growth Report for ${input.name} is being prepared`,
      body: para(`Hi ${user.name.split(" ")[0]}, Growvia is checking how Google and AI assistants see ${input.name}, measuring your website speed and writing your action plan.`) +
        para("<b>Your first clients in four steps:</b><br>1. Connect your mailbox, so emails go from your own address.<br>2. Find 20 businesses you want as clients — Growvia finds their emails.<br>3. Let AI write the campaign (and audit each prospect's website for a reason to write).<br>4. Launch to your first 10 and watch replies land in your inbox."),
      cta: { label: "Find your first leads", url: `${siteOrigin()}/app` },
    }).catch(() => null));
  }
  const started = user && biz ? await startFirstReport(biz as never, user.id).catch(() => false) : false;
  const planQ = ["pro", "growth", "sentinel"].includes(o.plan ?? "") ? `&plan=${o.plan}&interval=${o.interval === "year" ? "year" : "month"}` : "";
  if (user && !o.newProject) await track(user.id, "signup");
  void started; // the website report keeps running in the background; Home leads with finding clients
  if (planQ) return `/app/billing?welcome=1${planQ}#upgrade`;
  return "/app?welcome=1";
}
