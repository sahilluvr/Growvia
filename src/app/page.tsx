import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import { AiAnswerDemo } from "@/components/AiAnswerDemo";
import { LeadsSpotlight } from "@/components/LeadsSpotlight";
import { SecuritySpotlight } from "@/components/SecuritySpotlight";
import { Hero } from "@/components/Hero";
import { Problem } from "@/components/Problem";
import { HowItWorks } from "@/components/HowItWorks";
import { Team } from "@/components/Team";
import { Features } from "@/components/Features";
import { PlanBuilder } from "@/components/PlanBuilder";
import { Compare } from "@/components/Compare";
import { Pricing } from "@/components/Pricing";
import { Faq } from "@/components/Faq";
import { FinalCta } from "@/components/FinalCta";
import { Footer } from "@/components/Footer";
import { ResultsCounter } from "@/components/ResultsCounter";

// The homepage owns its canonical (it used to live in the root layout and leak onto other pages).
export const metadata: Metadata = { alternates: { canonical: "/" } };
// Rebuilt at most once a day (the results counter reads real totals).
export const revalidate = 86400;

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <div className="cv-auto"><LeadsSpotlight /></div>
        <div className="cv-auto"><HowItWorks /></div>
        <ResultsCounter />
        <div className="cv-auto"><SecuritySpotlight /></div>
        <div className="cv-auto"><AiAnswerDemo /></div>
        <div className="cv-auto"><Problem /></div>
        <div className="cv-auto"><Features /></div>
        <div className="cv-auto"><Team /></div>
        <div className="cv-auto"><PlanBuilder /></div>
        <div className="cv-auto"><Compare /></div>
        <div className="cv-auto"><Pricing /></div>
        <div className="cv-auto"><Faq /></div>
        <div className="cv-auto"><FinalCta /></div>
      </main>
      <div className="cv-auto"><Footer /></div>
    </>
  );
}
