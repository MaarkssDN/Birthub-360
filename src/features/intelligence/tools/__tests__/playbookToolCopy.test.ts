import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PLAYBOOKS-39: a ferramenta de busca do playbook era a fronteira que
 * faltava — pergunta copiada (fullwidth/invisível) ia crua para a busca
 * híbrida (palavra-chave não casava o documento limpo), pergunta
 * só-invisível ainda pagava busca, e trecho legado com título/conteúdo na
 * variante era citado incasável, duplicado nas duas grafias ou quebrado
 * (conteúdo só-invisível). Pergunta/título casam a forma limpa; conteúdo é
 * texto livre (grafia preservada, só invisível sai); trecho sem conteúdo
 * real ou duplicado cai sem derrubar os demais.
 */
const similaritySearchMock = vi.fn();
vi.mock('../../../../lib/ai/vectorStore.js', () => ({
  vectorStore: { similaritySearch: (...args: unknown[]) => similaritySearchMock(...args) },
}));

import { searchPlaybookTool } from '../playbookTool.js';

beforeEach(() => {
  similaritySearchMock.mockReset();
});

describe('searchPlaybookTool cópia invisível/fullwidth (FIX-PLAYBOOKS-39)', () => {
  it('pergunta copiada busca na forma limpa e cita título/conteúdo limpos sem duplicar grafia', async () => {
    similaritySearchMock.mockResolvedValue([
      {
        id: 'chunk-1',
        content: 'Transportadoras\u200b em expansão são PIC1.',
        documentId: 'doc-1',
        documentTitle: 'Ｐｌａｙｂｏｏｋ\u200b Comercial',
        chunkIndex: 0,
        similarity: 0.9,
        matchedBy: ['semantic', 'keyword'],
      },
      {
        id: 'chunk-1b',
        content: 'Transportadoras em expansão são PIC1.',
        documentId: 'doc-1',
        documentTitle: 'Playbook Comercial',
        chunkIndex: 0,
        similarity: null,
        matchedBy: ['keyword'],
      },
      {
        id: 'chunk-2',
        content: '\u200b\ufeff',
        documentId: 'doc-2',
        documentTitle: 'Matriz de Objeções',
        chunkIndex: 0,
        similarity: 0.95,
        matchedBy: ['semantic'],
      },
    ]);

    const result = await searchPlaybookTool.invoke({
      query: 'Ｃｏｍｏ\u200b qualificar ＰＩＣ１？',
    });

    expect(similaritySearchMock).toHaveBeenCalledWith('Como qualificar PIC1?', 5);
    expect(result).toContain('Fonte: "Playbook Comercial"');
    expect(result).toContain('Transportadoras em expansão são PIC1.');
    expect(result).not.toContain('Matriz de Objeções');
    expect(result.match(/Trecho \d/g)).toHaveLength(1);
  });

  it('pergunta só-invisível não busca nem inventa fonte', async () => {
    const result = await searchPlaybookTool.invoke({ query: '\u200b\ufeff\u00ad' });

    expect(similaritySearchMock).not.toHaveBeenCalled();
    expect(result).toContain('Nenhum trecho do playbook encontrado');
    expect(result).not.toContain('Fonte:');
  });

  it('só trecho quebrado/duplicado abaixo do limiar não vira citação', async () => {
    similaritySearchMock.mockResolvedValue([
      {
        id: 'chunk-3',
        content: '\u200b',
        documentId: 'doc-3',
        documentTitle: 'Tabela de Códigos',
        chunkIndex: 0,
        similarity: null,
        matchedBy: ['keyword'],
      },
    ]);

    const result = await searchPlaybookTool.invoke({ query: 'código' });

    expect(result).toContain('Nenhum trecho do playbook encontrado');
    expect(result).not.toContain('Tabela de Códigos');
  });
});
