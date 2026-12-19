/**
 * Prova sintética do desenho Bitrix batch (Agente 52, Lino) — ver
 * ../BITRIX-BATCH-DESENHO-52.md. Modelo de referência executável, sem
 * dependências e sem dado real: `node --test <este arquivo>`.
 *
 * Não é código de produção e não é coletado pelo Vitest (include só cobre
 * tests/unit/** e src/**). A fatia de implementação converte estes casos
 * em testes Vitest sobre o motor real (extractionPagination.ts).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

const PAGE = 3;
const ids = (rows) => rows.map((r) => r.ID);

/** Fonte sintética ordenada por ID ASC, como o order atual (extractionPagination.ts:88). */
function makeSource(initialIds) {
  const rows = new Map(initialIds.map((id) => [id, { ID: id }]));
  return {
    rows,
    /** Paginação atual: offset `start`/`next`. */
    fetchOffset(start) {
      const all = [...rows.values()].sort((a, b) => a.ID - b.ID);
      const page = all.slice(start, start + PAGE);
      const next = start + PAGE < all.length ? start + PAGE : null;
      return { result: page, next, total: all.length };
    },
    /** Paginação desenhada: keyset `>ID` a partir do último ID confirmado. */
    fetchKeyset(lastId) {
      const all = [...rows.values()]
        .filter((r) => r.ID > lastId)
        .sort((a, b) => a.ID - b.ID);
      return { result: all.slice(0, PAGE), total: rows.size };
    },
  };
}

describe('offset start/next (motor atual) sob mutação entre páginas', () => {
  it('exclusão de registro já lido pula um registro nunca lido', () => {
    const src = makeSource([1, 2, 3, 4, 5, 6]);
    const seen = [];
    let page = src.fetchOffset(0);
    seen.push(...ids(page.result)); // 1,2,3
    src.rows.delete(1); // exclusão no portal entre páginas desloca o offset
    page = src.fetchOffset(page.next);
    seen.push(...ids(page.result)); // offset 3 sobre [2,3,4,5,6] -> 5,6 (4 pulado)
    assert.deepEqual(seen, [1, 2, 3, 5, 6]);
    assert.ok(!seen.includes(4), 'ID 4 nunca foi lido: lacuna silenciosa');
  });

  it('inserção antes do offset duplica registro', () => {
    const src = makeSource([2, 3, 4, 5, 6, 7]);
    const seen = [];
    let page = src.fetchOffset(0);
    seen.push(...ids(page.result)); // 2,3,4
    src.rows.set(1, { ID: 1 }); // registro antigo/importado entra antes do offset
    page = src.fetchOffset(page.next);
    seen.push(...ids(page.result)); // offset 3 sobre [1..7] -> 4,5,6 (4 duplicado)
    assert.equal(seen.filter((id) => id === 4).length, 2);
  });
});

describe('keyset >ID (desenho) sob as mesmas mutações', () => {
  it('exclusão de já lido não pula ninguém; inserção antiga não duplica', () => {
    const src = makeSource([2, 3, 4, 5, 6, 7]);
    const seen = [];
    let cursor = 0;
    let page = src.fetchKeyset(cursor);
    seen.push(...ids(page.result));
    cursor = Math.max(...ids(page.result)); // 4
    src.rows.delete(2);
    src.rows.set(1, { ID: 1 }); // <= cursor: fora da janela, sem duplicar
    page = src.fetchKeyset(cursor);
    seen.push(...ids(page.result));
    assert.deepEqual(seen, [2, 3, 4, 5, 6, 7]);
    assert.equal(new Set(seen).size, seen.length);
  });

  it('registro novo com ID maior entra na mesma corrida, uma vez', () => {
    const src = makeSource([1, 2, 3, 4]);
    const seen = [];
    let cursor = 0;
    for (;;) {
      const page = src.fetchKeyset(cursor);
      if (page.result.length === 0) break;
      seen.push(...ids(page.result));
      cursor = Math.max(...ids(page.result));
      if (cursor === 3) src.rows.set(9, { ID: 9 });
    }
    assert.deepEqual(seen, [1, 2, 3, 4, 9]);
  });
});

/**
 * Retomada intra-run desenhada: ordem de escrita por página é
 * (1) append no spool, (2) persistir cursor. Dedup por ID reconstruído do
 * spool na retomada torna os dois pontos de crash idempotentes.
 */
function runKeysetExtraction(src, state, { crashAfterPages = Infinity } = {}) {
  let pages = 0;
  for (;;) {
    const page = src.fetchKeyset(state.cursor);
    if (page.result.length === 0) {
      state.pagesExhausted = true;
      return state;
    }
    for (const row of page.result) {
      if (!state.spoolIds.has(row.ID)) {
        state.spoolIds.add(row.ID);
        state.spool.push(row.ID);
      }
    }
    pages++;
    if (pages === crashAfterPages && state.crashPoint === 'after-spool-before-cursor') {
      throw new Error('crash simulado: spool gravado, cursor não');
    }
    state.cursor = Math.max(state.cursor, ...ids(page.result));
    if (pages === crashAfterPages && state.crashPoint === 'after-cursor') {
      throw new Error('crash simulado: cursor gravado');
    }
  }
}

describe('retomada intra-run + idempotência (desenho)', () => {
  const fresh = (crashPoint) => ({
    cursor: 0,
    spool: [],
    spoolIds: new Set(),
    pagesExhausted: false,
    crashPoint,
  });

  it('crash após cursor: retoma do cursor, sem reler nem duplicar', () => {
    const src = makeSource([1, 2, 3, 4, 5, 6, 7]);
    const state = fresh('after-cursor');
    assert.throws(() => runKeysetExtraction(src, state, { crashAfterPages: 1 }));
    assert.equal(state.cursor, 3);
    runKeysetExtraction(src, state);
    assert.deepEqual(state.spool, [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(state.pagesExhausted, true);
  });

  it('crash entre spool e cursor: relê a página e o dedup absorve', () => {
    const src = makeSource([1, 2, 3, 4, 5, 6, 7]);
    const state = fresh('after-spool-before-cursor');
    assert.throws(() => runKeysetExtraction(src, state, { crashAfterPages: 2 }));
    assert.equal(state.cursor, 3); // página 2 no spool, cursor ainda na página 1
    runKeysetExtraction(src, state);
    assert.deepEqual(state.spool, [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(new Set(state.spool).size, state.spool.length);
  });

  it('reprocessar a corrida inteira (retry) não duplica o spool', () => {
    const src = makeSource([1, 2, 3, 4, 5]);
    const state = fresh('none');
    runKeysetExtraction(src, state);
    state.cursor = 0; // retry do zero sobre spool preservado
    runKeysetExtraction(src, state);
    assert.deepEqual(state.spool, [1, 2, 3, 4, 5]);
  });
});

describe('completude (desenho)', () => {
  it('teto de páginas sem esgotar não avança checkpoint de data', () => {
    const state = { pagesExhausted: false, checkpointTo: null };
    const advance = (s, to) => {
      if (s.pagesExhausted) s.checkpointTo = to;
    };
    advance(state, '2026-12-13T00:00:00.000Z');
    assert.equal(state.checkpointTo, null);
  });

  it('total divergente do portal marca INCOMPLETE em vez de completed', () => {
    const validate = (expected, extracted) =>
      extracted < expected ? 'INCOMPLETE' : 'COMPLETED';
    assert.equal(validate(10, 7), 'INCOMPLETE');
    assert.equal(validate(10, 10), 'COMPLETED');
  });
});
