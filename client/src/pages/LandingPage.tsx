import { ArrowRight, CheckCircle2, FileSearch, Layers, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-12 py-4">
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-12 shadow-sm sm:px-12 sm:py-16">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Explainable NLP &amp; reproducible scoring
          </p>
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
            Know your exact skill gaps — and why every score exists.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
            SkillGraph extracts explicit, inferred, and semantically suggested skills from your
            resume, lets you verify and rate every skill, and compares your confirmed profile
            against structured engineering roles with transparent formulas.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to={user ? "/resume/upload" : "/register"}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-900"
            >
              {user ? "Upload your resume" : "Create free account"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to="/roles"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              Explore target roles
            </Link>
          </div>
          <p className="mt-5 text-xs text-slate-500">
            Privacy first: raw PDF files are parsed in memory and immediately deleted. No inferred
            or suggested skill counts toward your score until you confirm it.
          </p>
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-3" aria-label="How SkillGraph works">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-800">
            <FileSearch className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">
            1. Three-tier extraction
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Separates exact PhraseMatcher mentions (<span className="font-medium">explicit</span>),
            rule-derived dependencies (<span className="font-medium">inferred</span>), and
            embedding similarity matches (<span className="font-medium">suggested</span>).
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">
            2. Human-in-the-loop review
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Inspect the exact resume snippet behind every candidate, reject false positives, and
            rate proficiency. Unrated mentions default to level 1 (provisional).
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-800">
            <Layers className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">
            3. Reproducible gap scoring
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Every analysis stores your exact input snapshot alongside dataset, model, and scoring
            versions — with transfer credit clearly labeled as &ldquo;related experience&rdquo;.
          </p>
        </article>
      </section>
    </div>
  );
}
