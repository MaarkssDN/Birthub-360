import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/styles/globals.css"), "utf8");
const block = css.slice(css.indexOf("@media print"));

describe("camada print (id4254)", () => {
  it("existe @page e bloco print forçando paleta clara também no dark", () => {
    expect(css).toMatch(/@page\s*{[^}]*margin:\s*12mm/);
    expect(block).toMatch(/:root,\s*\.dark\s*{[^}]*color-scheme:\s*light/);
    expect(block).toMatch(/:root,\s*\.dark\s*{[^}]*--ink:\s*#0b132b/);
  });

  it("libera altura/overflow do shell e esconde chrome e controles", () => {
    expect(block).toMatch(/\.bh-app-canvas\s*{[^}]*overflow:\s*visible !important/);
    expect(block).toMatch(/nav,[^}]*\.bh-topbar,[^}]*display:\s*none !important/);
    expect(block).toMatch(/\*,\s*\*::before,[^}]*animation:\s*none !important/);
  });

  it("pagina tabelas/cards e preserva cor informativa e URL externa", () => {
    expect(block).toMatch(/thead\s*{[^}]*display:\s*table-header-group/);
    expect(block).toMatch(/\.bh-platform-card\s*{[^}]*break-inside:\s*avoid/);
    expect(block).toMatch(/canvas,[^}]*print-color-adjust:\s*exact/);
    expect(block).toContain('a[href^="http"]::after');
  });
});
