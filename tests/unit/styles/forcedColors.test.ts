import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/styles/globals.css"), "utf8");
const block = css.slice(css.indexOf("@media (forced-colors: active)"));

describe("camada forced-colors (id4196)", () => {
  it("existe bloco forced-colors com foco Highlight vencendo outline-none/ring", () => {
    expect(block).toContain("@media (forced-colors: active)");
    expect(block).toMatch(/:focus-visible\s*{[^}]*outline:\s*2px solid Highlight !important/);
    expect(block).toMatch(/:focus-visible\s*{[^}]*box-shadow:\s*none !important/);
  });

  it("controles ganham contorno ButtonText e disabled usa GrayText", () => {
    expect(block).toMatch(/button,[^}]*border:\s*1px solid ButtonText/);
    expect(block).toMatch(/:disabled,[^}]*color:\s*GrayText/);
  });

  it("Toggle e selected usam Highlight/HighlightText, não só cor de fundo", () => {
    expect(block).toMatch(/\[role="switch"\]\[aria-checked="true"\]\s*{[^}]*background:\s*Highlight/);
    expect(block).toMatch(/\[aria-selected="true"\][^}]*background:\s*Highlight/);
  });
});
