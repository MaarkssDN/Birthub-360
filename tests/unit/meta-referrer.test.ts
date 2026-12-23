import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const indexHtml = readFileSync(join(process.cwd(), "index.html"), "utf8");

describe("meta referrer do index.html", () => {
  it("declara exatamente uma meta referrer", () => {
    const matches = indexHtml.match(/<meta\s+name="referrer"/g) ?? [];
    expect(matches).toHaveLength(1);
  });

  it("usa strict-origin-when-cross-origin (cross-origin só vaza a origem)", () => {
    expect(indexHtml).toContain(
      '<meta name="referrer" content="strict-origin-when-cross-origin" />',
    );
  });

  it("fica no head, antes do title", () => {
    const referrerAt = indexHtml.indexOf('name="referrer"');
    const titleAt = indexHtml.indexOf("<title>");
    expect(referrerAt).toBeGreaterThan(-1);
    expect(titleAt).toBeGreaterThan(referrerAt);
  });
});
