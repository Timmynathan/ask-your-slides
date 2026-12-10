"use client";

// My courses (new version, 10 Dec 2026): every course as a book cover (as on the home page), with New course.
import { BookOpen, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageFrame } from "@/components/account/page-frame";
import type { HomeSet } from "@/lib/study-sets/home";
import { NewStudySet } from "./new-set";

const COVERS = ["bg-[#f5a46c]", "bg-[#8fb8f0]", "bg-[#9ad3a6]", "bg-[#c6a7f0]", "bg-[#f2cf63]", "bg-[#f19fb5]", "bg-[#7fcfd3]"];

export function AllCourses({ courses, blocked, planLine }: { courses: HomeSet[]; blocked: string | null; planLine: string | null }) {
  const [adding, setAdding] = useState(courses.length === 0);
  return (
    <PageFrame title="My courses">
      <div className="mt-1 flex items-center justify-between gap-3">
        <p className="text-[14.5px] text-muted">
          {courses.length} course{courses.length === 1 ? "" : "s"}
        </p>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[14px] font-medium text-brand-ink transition hover:opacity-90">
            <Plus size={16} aria-hidden /> New course
          </button>
        )}
      </div>
      {adding && (
        <div className="mt-5">
          <NewStudySet blocked={blocked} startOpen />
        </div>
      )}
      <ul className="mt-6 grid grid-cols-2 gap-5 sm:grid-cols-3">
        {courses.map((c) => (
          <li key={c.id}>
            <Link href={`/sets/${c.id}`} className="group block">
              <span className={`relative block aspect-[3/4] rounded-2xl ${COVERS[c.cover % COVERS.length]} shadow-sm transition group-hover:-translate-y-0.5 group-hover:shadow-md`}>
                <span className="absolute inset-y-3 right-0 w-2 rounded-l-md bg-white/70" aria-hidden />
                <BookOpen size={20} absoluteStrokeWidth strokeWidth={1.5} className="absolute left-3 top-3 text-black/45" aria-hidden />
              </span>
              <span className="mt-2.5 block truncate text-[14.5px] font-medium text-ink">{c.title}</span>
              <span className="block truncate text-[13px] text-muted">
                {[c.school, `${c.files} material${c.files === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
              </span>
              <span className="block truncate text-[12.5px] text-muted">{c.when}</span>
            </Link>
          </li>
        ))}
      </ul>
      {planLine && <p className="mt-10 text-[13px] text-muted">{planLine}</p>}
    </PageFrame>
  );
}
