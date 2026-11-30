// Screenshots of the signed-in app in dark mode (or light, with --light), for a visual check. Signs a
// temporary student in, chooses the theme the way a student does (saved on the device), seeds one chat
// with an answer (citations + a beyond-the-slides box), shoots every page, then deletes the student.
//
//   BASE=http://localhost:3000 node scripts/dark-shots.mts <out-dir> [--light]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync } from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";
import { chromium, type Page } from "playwright";

nextEnv.loadEnvConfig(path.resolve(import.meta.dirname, "../../.."));
const BASE = process.env.BASE ?? "http://localhost:3000";
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const theme = process.argv.includes("--light") ? "light" : "dark";
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const email = `dark-shots-${Date.now()}@pau.edu.ng`;

async function cookiesFor(addr: string) {
  await admin.auth.admin.createUser({ email: addr, email_confirm: true });
  const { data } = await admin.auth.admin.generateLink({ type: "magiclink", email: addr });
  const res = await fetch(`${BASE}/api/auth/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: addr, code: data.properties!.email_otp }) });
  if (!res.ok) throw new Error(`sign-in failed: ${res.status}`);
  const { data: u } = await admin.from("profiles").select("id").eq("email", addr).single();
  await admin.from("profiles").update({ onboarded: true, display_name: "Dami", study_partner: "zara", department: "Computer Science", programme: "computer-science", level: 400 }).eq("id", u!.id);
  const url = new URL(BASE);
  return res.headers.getSetCookie().map((c) => {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    return { name: pair.slice(0, i), value: pair.slice(i + 1), domain: url.hostname, path: "/" };
  });
}

const shot = (p: Page, name: string) => p.screenshot({ path: `${out}/${theme}-${name}.png` });
async function step(name: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    console.log(`  skipped ${name}: ${(e as Error).message.split("\n")[0]}`);
  }
}

const browser = await chromium.launch();
try {
  const cookies = await cookiesFor(email);
  const { data: me } = await admin.from("profiles").select("id").eq("email", email).single();
  const { data: course } = await admin.from("courses").select("id").eq("code", "CSC420").eq("programme", "computer-science").single();
  const { data: topic } = await admin.from("topics").select("id").eq("course_id", course!.id).eq("topic_order", 1).single();
  const { data: conv, error: convErr } = await admin.from("conversations").insert({ user_id: me!.id, course_id: course!.id, topic_id: topic!.id, title: "What does ACID stand for?" }).select("id").single();
  if (convErr) throw convErr;
  const cite = (n: number) => ({ slide_key: `CSC420-02-${n}`, material_title: "Transactions and Indexing", material_kind: "slides", slide_number: n, topic_title: "Transactions and indexing" });
  const { error: msgErr } = await admin.from("messages").insert([
    { conversation_id: conv!.id, user_id: me!.id, role: "user", content: "What does ACID stand for?", citations: [] },
    {
      conversation_id: conv!.id, user_id: me!.id, role: "assistant", citations: [cite(5), cite(6)],
      content: "ACID stands for **Atomicity, Consistency, Isolation and Durability**. [[s:CSC420-02-5]]\n\n| Letter | Meaning |\n|---|---|\n| A | All or nothing |\n| D | Survives a crash |\n\nYour slides define each one briefly. [[s:CSC420-02-6]] The cost is $O(\\log n)$ per lookup.\n<general>\nThink of a bank transfer: either both the debit and the credit happen, or neither does.\n\n`BEGIN; UPDATE ...; COMMIT;`\n</general>\n\n1. Which property stops half-finished transfers?\n<answer>Atomicity.</answer>",
    },
  ]);
  if (msgErr) throw msgErr;

  for (const [w, h, tag] of [[1440, 900, "lap"], [390, 844, "phone"]] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    await ctx.addCookies(cookies);
    await ctx.addInitScript(([t, addr]) => {
      localStorage.setItem("ays-theme", t);
      for (const k of ["ays-menu-tip-seen", "ays-study-tour-seen", "ays-laptop-tour-seen", "ays-partner-hint-seen", "ays-device-seen"]) {
        localStorage.setItem(k, "1");
        localStorage.setItem(`${k}:${addr}`, "1");
      }
    }, [theme, email] as const);
    const p = await ctx.newPage();
    for (const [route, name] of [["/dashboard", "dashboard"], ["/chat", "chat"], ["/past-questions", "past-questions"], ["/leaderboard", "leaderboard"], ["/pricing", "pricing"], ["/profile", "profile"], ["/settings", "settings"], ["/pay", "pay"]] as const) {
      await step(name, async () => {
        await p.goto(`${BASE}${route}`);
        await p.waitForLoadState("networkidle").catch(() => {});
        await p.waitForTimeout(800);
        await shot(p, `${tag}-${name}`);
      });
    }
    await step("study chat", async () => {
      await p.goto(`${BASE}/study/CSC420?topic=1&chat=${conv!.id}`);
      await p.locator("li[data-message]").first().waitFor({ timeout: 20000 });
      await p.waitForTimeout(1200);
      await shot(p, `${tag}-study-chat`);
      await p.getByText("Show answer").first().click().catch(() => {});
      await p.waitForTimeout(300);
      await p.screenshot({ path: `${out}/${theme}-${tag}-study-chat-full.png`, fullPage: true });
    });
    await step("empty topic", async () => {
      await p.goto(`${BASE}/study/CSC420?topic=2`);
      await p.waitForTimeout(1500);
      await shot(p, `${tag}-study-empty`);
    });
    await step("account menu", async () => {
      await p.goto(`${BASE}/dashboard`);
      await p.waitForTimeout(800);
      if (tag === "phone") {
        await p.getByRole("button", { name: "Open menu" }).first().click();
        await p.waitForTimeout(400);
        await shot(p, "phone-drawer");
      }
      await p.locator('button[aria-label="Account"]:visible').first().evaluate((b) => (b as HTMLButtonElement).click()); // the dev-mode badge sits on top of it
      await p.waitForTimeout(400);
      await shot(p, `${tag}-account-menu`);
    });
    await ctx.close();
  }
  // The landing page and sign-in must stay light even when the student chose dark.
  const lctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await lctx.addInitScript((t) => localStorage.setItem("ays-theme", t), theme);
  const lp = await lctx.newPage();
  for (const [route, name] of [["/", "landing"], ["/sign-in", "signin"]] as const) {
    await lp.goto(`${BASE}${route}`);
    await lp.waitForTimeout(700);
    const dark = await lp.evaluate(() => document.documentElement.classList.contains("dark"));
    console.log(`  ${name}: ${dark ? "DARK (wrong)" : "light"}`);
    await shot(lp, `lap-${name}`);
  }
  await lctx.close();
} finally {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const u = data?.users.find((x) => x.email === email);
  if (u) await admin.auth.admin.deleteUser(u.id);
  await browser.close();
}
console.log(`${theme} screenshots in ${out}`);
