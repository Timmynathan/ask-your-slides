import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { MATH_REHYPE, MATH_REMARK, dollarMath } from "@/lib/study/math";

const render = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: MATH_REMARK, rehypePlugins: MATH_REHYPE }, md));

describe("maths in answers", () => {
  it("renders $$…$$ inline and on its own line with KaTeX", () => {
    expect(render("So $$K_e = \\frac{D_1}{P_0} + g$$ here.")).toContain('class="katex"');
    expect(render("$$\nWACC = \\sum w_i k_i\n$$")).toContain("katex-display");
  });

  it("leaves money alone: single dollars are text", () => {
    const html = render("The prize is $1,000,000 a year or $10,000,000 today.");
    expect(html).not.toContain("katex");
    expect(html).toContain("$1,000,000 a year or $10,000,000 today");
  });

  it("single-dollar maths from the bot shows as maths (El-Shaddai's physics answer, 30 Nov 2026)", () => {
    const line = "Here $R$ is a force, $[MLT^{-2}]$. $L$ is $[L]$, $V$ is $[LT^{-1}]$, $\\rho$ is $[ML^{-3}]$ and $X = C\\,(X_1^{a} X_2^{b})$.";
    const html = render(dollarMath(line));
    expect(html.match(/class="katex"/g)).toHaveLength(9);
    expect(html).not.toContain("$");
    expect(dollarMath("costs $2^n$ steps")).toBe("costs $$2^n$$ steps");
  });

  it("dollarMath leaves money, code and $$…$$ alone", () => {
    for (const money of [
      "The prize is $1,000,000 a year or $10,000,000 today.",
      "between $5 and $10",
      "$5-$10 a month",
      "US$5 and US$6",
      "a $2 fee, then $3 more",
      "costs $5",
      "earn $50k and spend $30k",
      "price \\$x\\$ here",
    ])
      expect(dollarMath(money)).toBe(money);
    expect(dollarMath("Use `echo $HOME$PATH` here")).toBe("Use `echo $HOME$PATH` here");
    expect(dollarMath("```bash\necho $a$\n```")).toBe("```bash\necho $a$\n```");
    expect(dollarMath("So $$K = 1$$ and $x$.")).toBe("So $$K = 1$$ and $$x$$.");
    expect(dollarMath("$$\nW = \\sum w_i\n$$\nwith $w_i$")).toBe("$$\nW = \\sum w_i\n$$\nwith $$w_i$$");
    expect(dollarMath("half-streamed $R")).toBe("half-streamed $R");
  });

  it("a half-streamed or broken formula never throws", () => {
    expect(() => render("Then $$\\frac{1}{")).not.toThrow();
    expect(() => render("$$\\badcommand{x}$$")).not.toThrow();
  });
});
