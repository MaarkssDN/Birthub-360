import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const html = readFileSync(join(root, "index.html"), "utf8");

function jsonLdBlocks(): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  for (const match of html.matchAll(re)) {
    blocks.push(JSON.parse(match[1]) as Record<string, unknown>);
  }
  return blocks;
}

describe("JSON-LD mínimo do index.html (id4337)", () => {
  it("tem um único bloco ld+json válido com Organization/WebSite/SoftwareApplication", () => {
    const blocks = jsonLdBlocks();
    expect(blocks).toHaveLength(1);
    expect(blocks[0]["@context"]).toBe("https://schema.org");
    const graph = blocks[0]["@graph"] as Array<Record<string, unknown>>;
    expect(graph.map((node) => node["@type"])).toEqual([
      "Organization",
      "WebSite",
      "SoftwareApplication",
    ]);
  });

  it("usa só nome/descrição/logo já publicados, sem dado inventado", () => {
    const graph = jsonLdBlocks()[0]["@graph"] as Array<
      Record<string, unknown>
    >;
    const description =
      "Birth Hub 360° conecta dados, inteligência artificial, CRM, automação e execução comercial em um único centro de comando.";
    expect(html).toContain(`content="${description}"`);
    for (const node of graph) {
      expect(node.name).toBe("Birth Hub 360°");
      // Sem domínio canônico registrado: nada de url/@id absoluto nem
      // sameAs/offers/rating/endereço/contato inventados.
      for (const forbidden of [
        "url",
        "sameAs",
        "offers",
        "aggregateRating",
        "address",
        "telephone",
        "email",
        "taxID",
      ]) {
        expect(node).not.toHaveProperty(forbidden);
      }
      expect(String(node["@id"])).toMatch(/^#/);
    }
    expect(graph[0].description).toBe(description);
    expect(graph[2].description).toBe(description);
    expect(graph[0].logo).toBe("/brand/birthhub360-icone.svg");
    expect(existsSync(join(root, "public/brand/birthhub360-icone.svg"))).toBe(
      true,
    );
  });

  it("declara pt-BR, o idioma do documento", () => {
    expect(html).toContain('<html lang="pt-BR">');
    const graph = jsonLdBlocks()[0]["@graph"] as Array<
      Record<string, unknown>
    >;
    expect(graph[1].inLanguage).toBe("pt-BR");
    expect(graph[2].inLanguage).toBe("pt-BR");
  });
});
