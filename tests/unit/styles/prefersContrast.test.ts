import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/styles/globals.css"), "utf8");
const block = css.slice(css.indexOf("@media (prefers-contrast: more)"));

describe("camada prefers-contrast (id4211)", () => {
  it("existe bloco more redefinindo tokens nos dois temas", () => {
    expect(block).toContain("@media (prefers-contrast: more)");
    expect(block).toMatch(/:root\s*{[^}]*--ink-2:\s*var\(--ink\)/);
    expect(block).toMatch(/\.dark\s*{[^}]*--ink-2:\s*var\(--ink\)/);
    expect(block).toMatch(/--line:\s*var\(--line-strong\)/);
    expect(block).toMatch(/--border-input:\s*var\(--ink\)/);
  });

  it("foco reforçado e placeholder legível", () => {
    expect(block).toMatch(/:focus-visible\s*{[^}]*outline:\s*3px solid var\(--ink\)/);
    expect(block).toMatch(/::placeholder\s*{[^}]*opacity:\s*1/);
  });

  it("disabled sem depender só de opacidade", () => {
    expect(block).toMatch(/:disabled,[^}]*opacity:\s*1/);
    expect(block).toMatch(/\[aria-disabled="true"\]\s*{[^}]*border-color:\s*var\(--line-strong\)/);
  });
});
