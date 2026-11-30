"use client";
// "My programme or level isn't listed" (owner, 30 Nov 2026): 19 students signed in and left at the first
// screen, most likely because their programme or level isn't offered yet, with no way to say so. Their
// answer goes to the admin's app feedback (page "/welcome#not-listed").
import { useState } from "react";

export function NotListed() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");

  async function send() {
    if (!text.trim() || state === "busy") return;
    setState("busy");
    try {
      const res = await fetch("/api/app-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: `Programme or level not listed: ${text.trim()}`, page: "/welcome#not-listed" }),
      });
      setState(res.ok ? "sent" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "sent") {
    return (
      <p className="mt-5 text-center text-sm text-muted">
        Thanks. We&apos;ll email you when it&apos;s added. Until then, you can pick the closest programme to look around.
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-5 w-full text-center text-sm text-muted underline underline-offset-4 hover:text-ink">
        My programme or level isn&apos;t listed
      </button>
    );
  }
  return (
    <div className="mt-5 w-full">
      <label htmlFor="not-listed" className="block text-left text-sm text-muted">
        What do you study, and which level?
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="not-listed"
          value={text}
          maxLength={200}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="e.g. Law, 300 level"
          className="min-w-0 flex-1 rounded-full border border-line-strong bg-card px-4 py-2.5 text-base text-ink outline-none placeholder:text-muted/60 focus:border-brand focus:ring-4 focus:ring-pau-200"
        />
        <button type="button" onClick={send} disabled={!text.trim() || state === "busy"} className="rounded-full border border-line-strong px-4 py-2.5 text-sm font-medium text-ink hover:border-brand disabled:opacity-60">
          {state === "busy" ? "Sending…" : "Send"}
        </button>
      </div>
      {state === "error" && <p className="mt-2 text-left text-sm text-red-600">Couldn&apos;t send it. Try again.</p>}
    </div>
  );
}
