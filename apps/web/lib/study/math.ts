// Maths in answers (calculation courses, Nov 2026): $$…$$, inline or on its own line. The markdown
// reader keeps single dollars as text, so "$500" or "a $2 fee" in a finance answer is never read as
// maths; dollarMath (below) first turns the bot's single-dollar maths ($R$, $[MLT^{-2}]$) into $$…$$.
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { Options } from "react-markdown";

export const MATH_REMARK: NonNullable<Options["remarkPlugins"]> = [remarkGfm, [remarkMath, { singleDollarTextMath: false }]];
// throwOnError false: a half-streamed or malformed formula shows as red source text, never a crash.
export const MATH_REHYPE: NonNullable<Options["rehypePlugins"]> = [[rehypeKatex, { throwOnError: false, strict: "ignore", output: "html" }]];

// The prompt asks for $$…$$, but Haiku sometimes writes $R$ (feedback, 30 Nov 2026: a physics answer
// showed raw "$[MLT^{-2}]$"). A pair of single dollars becomes $$…$$ when it reads as maths, the way
// Pandoc decides: the opening $ is followed by a non-space, the closing $ follows a non-space and is
// not followed by a digit, both on one line. Money stays text: "$5 and $10", "$1,000 or $2,000",
// "$5-$10", "US$5". Code (``` and `) and existing $$…$$ are left alone.
const KEEP = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|\$\$[\s\S]*?(?:\$\$|$))/;
const MAX_INLINE = 300;

export function dollarMath(md: string): string {
  if (!md.includes("$")) return md;
  return md
    .split(KEEP)
    .map((part, i) => (i % 2 === 1 ? part : singles(part)))
    .join("");
}

function singles(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c !== "$" || s[i - 1] === "\\" || s[i + 1] === "$" || !s[i + 1] || /\s/.test(s[i + 1])) {
      out += c;
      i++;
      continue;
    }
    let j = i + 1;
    while (j < s.length && j - i <= MAX_INLINE && s[j] !== "$" && s[j] !== "\n") j++;
    const body = s.slice(i + 1, j);
    const ok =
      s[j] === "$" &&
      s[j - 1] !== "\\" &&
      !/\s/.test(s[j - 1]) &&
      !/[\d$]/.test(s[j + 1] ?? "") &&
      // "$5…$" is money unless it is plainly a formula ($2^n$, $3x = 6$).
      (!/^\d/.test(body) || /[\\^_{}=]/.test(body));
    if (ok) {
      out += `$$${body}$$`;
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
