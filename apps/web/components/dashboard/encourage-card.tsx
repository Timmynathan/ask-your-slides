"use client";

// Every student's dashboard (owner, 22 Nov 2026; Free students too, as "Today's boost"): teal, with a
// short word of encouragement: five lines a day (new ones each day, matched to the exam countdown) that gently rotate every few seconds
// (fade and lift, like the best study apps' daily nudges). Dots let the student flip through. With
// "reduce motion" on, it changes without the movement and doesn't rotate on its own.
import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";

type Line = (name: string, days: number) => string;
// More than a week to go: steady habits.
const LINES: Line[] = [
  (n) => `You've got this${n ? `, ${n}` : ""}.`,
  () => "One study session today beats five tomorrow.",
  () => "Small steps every day. That's how A's are built.",
  () => "You don't have to be perfect. Just keep showing up.",
  () => "Future you is already thanking you.",
  () => "Understand it once, and it stays with you.",
  () => "Hard topic? Good. That's where you grow.",
  // No exam date (study sets accounts pass Infinity): the everyday line.
  (_, d) => (d > 1 && Number.isFinite(d) ? `${d} days is plenty if you start today.` : "Today counts. Make it a good one."),
  () => "Focus on the next slide, not the whole course.",
  () => "Consistency beats cramming. Every time.",
  () => "Rest counts too. Come back fresh.",
  () => "Every question you ask moves you forward.",
  (n) => `${n ? `${n}, you're` : "You're"} more ready than you think.`,
  () => "Start small. Momentum does the rest.",
  () => "Proud of you for being here.",
];
// The last week (owner, 3 Dec 2026: "add more fire to the student").
const COUNTDOWN: Line[] = [
  (_, d) => `${d} days. That's ${d} chances to turn a weak topic into a strong one.`,
  (_, d) => `${d} days left. The ones who finish strong start today, not tomorrow.`,
  () => "Pick the topic you've been avoiding. Start there.",
  () => "30 focused minutes now beats 3 panicked hours later.",
  () => "Close the other tabs. Open one lecture. Go.",
  (n) => `${n || "This"}${n ? ", this" : ""} is your season. Lock in.`,
  () => "Every slide you understand today is one less surprise in the hall.",
  () => "You're not behind. You're just getting started. Move.",
  () => "Don't just reread. Test yourself. That's how it sticks.",
  () => "Ask the question you've been putting off. That's the one that matters.",
  () => "Discipline now. Relief on results day.",
  (_, d) => (d <= 3 ? "Final stretch. No more 'later', just focused hours." : "This week decides a lot. Make today count."),
  () => "Somebody else is studying right now. So are you.",
];
// The day before.
const EVE: Line[] = [
  () => "Tomorrow it starts. Go over the big ideas once, then sleep well.",
  () => "You've done the work. Tonight: light review, early night.",
  (n) => `Big day tomorrow${n ? `, ${n}` : ""}. Walk in calm. You've prepared for this.`,
  () => "Don't stay up all night. A rested brain remembers more.",
  () => "Tomorrow, read each question twice. Answer exactly what's asked.",
];
// Exams under way.
const EXAMS: Line[] = [
  () => "One paper at a time. Finish this one strong.",
  () => "Done with a paper? Don't replay it. Get ready for the next.",
  (n) => `Deep breath${n ? `, ${n}` : ""}. You know more than you think.`,
  () => "Read every question twice. Then write with confidence.",
  () => "Eat, sleep, revise. Repeat until the last paper.",
  () => "Whether it's your first paper or your fifth, same energy.",
  () => "The finish line gets closer every day. Keep going.",
  () => "A tough paper doesn't define you. The next one is a fresh start.",
];
const ROTATE_MS = 7000;
const PER_DAY = 5;

/** The day's date in Lagos as a number (20261203), the seed for the day's lines. */
function lagosDay(): number {
  return Number(new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" }).replace(/-/g, ""));
}

/** Five lines for the day from the pool for where the student is in the countdown. Each day starts where the day
 *  before stopped, so every visit that day shows the same five and the next day brings the next five
 *  (owner, 3 Dec 2026: "it should change daily"). `day` is the Lagos date as 20261203. */
export function dayLines(name: string, days: number, day: number): string[] {
  const pool = days <= 0 ? EXAMS : days === 1 ? EVE : days <= 7 ? COUNTDOWN : LINES;
  const y = Math.floor(day / 10000), m = Math.floor(day / 100) % 100, d = day % 100;
  const n = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  const start = (((n * PER_DAY) % pool.length) + pool.length) % pool.length;
  return Array.from({ length: Math.min(PER_DAY, pool.length) }, (_, k) => pool[(start + k) % pool.length](name, days));
}

export function EncourageCard({ name, examsInDays, onFinals }: { name: string | null; examsInDays: number; onFinals: boolean }) {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  // The day is read after hydration (server and browser may disagree near midnight).
  const [day, setDay] = useState(0);
  const lines = useMemo(() => dayLines(first, examsInDays, day), [first, examsInDays, day]);
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setDay(lagosDay());
      setShown(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    let reduce = false;
    try {
      reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {}
    if (reduce || paused || !shown) return;
    const t = setInterval(() => setI((x) => (x + 1) % lines.length), ROTATE_MS);
    return () => clearInterval(t);
  }, [lines.length, paused, shown]);

  return (
    <div
      className="relative overflow-hidden rounded-3xl bg-aqua p-6 text-brand dark:text-white"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      {/* Soft light drifting behind the words. */}
      <span aria-hidden className="encourage-glow pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/40 blur-2xl dark:bg-white/5" />
      <p className="relative flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-wide text-brand/70 dark:text-white/75">
        <Sparkles size={16} absoluteStrokeWidth strokeWidth={1.6} className="encourage-twinkle" aria-hidden />
        {onFinals ? "Finals mode" : "Today's boost"}
      </p>
      <p aria-live="polite" className="relative mt-3 min-h-[3.4em] font-heading text-[22px] leading-snug">
        <span key={i} className={shown ? "encourage-in inline-block" : "opacity-0"}>
          {lines[i]}
        </span>
      </p>
      <div className="relative mt-4 flex gap-1.5" aria-label="More encouragement">
        {[0, 1, 2, 3, 4].map((k) => {
          const target = (i - (i % 5) + k) % lines.length;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setI(target)}
              aria-label={`Show message ${k + 1}`}
              className={`h-1.5 rounded-full transition-all ${i % 5 === k ? "w-5 bg-brand dark:bg-white" : "w-1.5 bg-brand/30 hover:bg-brand/50 dark:bg-white/30 dark:hover:bg-white/50"}`}
            />
          );
        })}
      </div>
    </div>
  );
}
