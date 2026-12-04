# PARECER 09 — AMOSTRA SHA-256 DO ACERVO `D:\Birthub-360-ARQUIVO`

**Data:** 2026-11-28  
**Auditor:** Agente 09 — Silas (auditoria independente, somente leitura)  
**Missão:** verificar integridade do acervo documental antes do commit das remoções da deliberação D-C  
**Objeto:** `D:\Birthub-360-ARQUIVO`, manifestos `DEVIN-EXEC-20261127`, índice do acervo, instruções/script de restauração e contexto `PENDENCIAS_DELIBERACAO_20261128.md`  
**Natureza:** parecer de amostra + integridade estrutural; não é autoaprovação do executor e não executa restauração.

## Veredito

**APROVADO_COM_RESSALVAS**

O acervo está íntegro o suficiente para liberar o commit de remoção das **1.518 deleções tracked**, desde que as ressalvas não-bloqueantes abaixo sejam registradas/tratadas. A amostra criptográfica não encontrou divergência de SHA-256; a conferência estrutural encontrou correspondência exata entre manifesto, acervo temático e quarentena. A única divergência nominal é metadado de `status_git` no índice JSON, já explicada pela reconciliação da Fase 02 e sem impacto no hash/conteúdo preservado.

## Escopo e método

Foram lidas e comparadas, sem modificação:

- `D:\Birthub-360-ARQUIVO\21-Manifestos-de-Arquivamento\DEVIN-EXEC-20261127\06_MANIFESTO_SHA256.csv`
- `D:\Birthub-360-ARQUIVO\21-Manifestos-de-Arquivamento\DEVIN-EXEC-20261127\06_MANIFESTO_SHA256.json`
- `D:\Birthub-360-ARQUIVO\BIRTHUB360_INDICE_ACERVO.json`
- `D:\Birthub-360-ARQUIVO\21-Manifestos-de-Arquivamento\DEVIN-EXEC-20261127\INSTRUCOES_RESTAURACAO.md`
- `D:\Birthub-360-ARQUIVO\21-Manifestos-de-Arquivamento\DEVIN-EXEC-20261127\14_RESTAURAR_ACERVO.ps1`
- `D:\AUDITORIA_GLOBAL_WORKTREES\PENDENCIAS_DELIBERACAO_20261128.md` item D-C
- Pacotes auxiliares `FASE02-AUDITORIA-20261128` e `FASE03-PRESERVACAO-20261128` para contexto de incidentes/decisões já documentadas.

Método executado em modo somente leitura:

1. Parsing dos manifestos CSV/JSON e do índice JSON.
2. Enumeração recursiva de todos os arquivos sob as categorias temáticas e sob `_quarentena\DEVIN-EXEC-20261127`.
3. Comparação exata de conjuntos de caminhos relativos, tamanhos e soma de bytes.
4. Amostra estratificada determinística com seed `20261128`: 5 arquivos por cada uma das 9 categorias não vazias = **45 arquivos únicos**; para cada um, SHA-256 recomputado na cópia temática **e** na cópia de quarentena = **90 verificações de hash**.
5. Verificação dirigida do único arquivo de 0 bytes.
6. Revisão estática do script de restauração; **o script não foi executado**.

## Resultados estruturais

| Verificação | Resultado |
|---|---:|
| Registros no manifesto CSV | 1.521 |
| Registros no manifesto JSON | 1.521 |
| CSV × JSON — divergências de campos | 0 |
| Itens no índice `BIRTHUB360_INDICE_ACERVO.json` | 1.521 |
| Soma de bytes declarada no manifesto | 182.750.411 |
| Cópias temáticas esperadas/presentes | 1.521 / 1.521 |
| Cópias de quarentena esperadas/presentes | 1.521 / 1.521 |
| Bytes reais — acervo temático | 182.750.411 |
| Bytes reais — quarentena | 182.750.411 |
| Caminhos do manifesto ausentes no disco | 0 |
| Arquivos de payload no disco ausentes do manifesto | 0 |
| Divergências de tamanho manifesto × disco | 0 |
| Arquivos de payload com 0 bytes | 1 |
| Total de arquivos em `D:\Birthub-360-ARQUIVO` | 3.106 |
| Total de bytes em `D:\Birthub-360-ARQUIVO` | 392.928.176 |

Distribuição do payload por categoria:

| Categoria | Registros |
|---|---:|
| 01 - Auditorias | 117 |
| 02 - Relatórios | 21 |
| 03 - Roadmaps e planejamentos | 5 |
| 06 - Evidências visuais | 287 |
| 07 - Homologações | 31 |
| 08 - Documentação histórica | 918 |
| 09 - Protótipos descontinuados | 76 |
| 10 - Resultados de testes | 51 |
| 11 - Artefatos temporários | 15 |
| **Total** | **1.521** |

As pastas `00 - Inventário e restauração`, `04 - Brandbooks históricos`, `05 - Identidade visual histórica` e `12 - Outros documentos` estão vazias; não existem diretórios `13`–`20`. Isso é coerente com o manifesto, que só possui as 9 categorias acima. Os 64 arquivos adicionais do acervo fora do payload são documentais/operacionais: 61 sob `21-Manifestos-de-Arquivamento`/`21-Manifestos-de-arQUIVO` e 3 entregáveis na raiz (`BIRTHUB360_INDICE_ACERVO.html`, `BIRTHUB360_INDICE_ACERVO.json`, `BIRTHUB360_RELATORIO_FINAL_ARQUIVAMENTO.html`).

## Amostra SHA-256

Amostra: **45 arquivos únicos**, cobrindo todas as categorias não vazias, com alocação de 5 por categoria. Seed: `20261128`. Hash conferido nas duas vias de preservação (temática e quarentena).

| Categoria | Amostra |
|---|---:|
| 01 - Auditorias | 5 |
| 02 - Relatórios | 5 |
| 03 - Roadmaps e planejamentos | 5 |
| 06 - Evidências visuais | 5 |
| 07 - Homologações | 5 |
| 08 - Documentação histórica | 5 |
| 09 - Protótipos descontinuados | 5 |
| 10 - Resultados de testes | 5 |
| 11 - Artefatos temporários | 5 |
| **Total** | **45** |

Resultado: **90/90 hashes SHA-256 conferem** com o manifesto; **0 divergências**, **0 ausências**, **0 tamanhos divergentes** na amostra.

Arquivos sorteados:

- `01 - Auditorias`: `docs/auditorias/dividas-tecnicas/DIVIDAS-AGENTE-12.md`, `DIVIDAS-AGENTE-18.md`, `docs/audits/experience-360/23-ONDA1-READINESS-MATRIX.md`, `docs/audits/onda-42/03-para-00-campo-orcamento-organization.md`, `docs/audits/onda-42/11-relatorio-auditoria-n1.md`
- `02 - Relatórios`: `BirthHub360-TechDebt-Report-20260929-120403.html`, `docs/reports/AI_ENGINE_EVOLUTION_REPORT.md`, `COMPLIANCE_REPORT.md`, `RELATORIO_PERFORMANCE.md`, `RELATORIO_QA.md`
- `03 - Roadmaps e planejamentos`: os 5 documentos `BIRTHUB360_DOCUMENTO_MESTRE_OFICIAL_V4*.html` e `EXECUCAO-ONDAS.md`
- `06 - Evidências visuais`: 5 arquivos `design-system-capture/**` (PNG/JSON)
- `07 - Homologações`: 5 evidências `docs/homologacao/evidence-fase-05/*.png`
- `08 - Documentação histórica`: 5 arquivos `design-system-guide/**` (PNG/JSON)
- `09 - Protótipos descontinuados`: 5 evidências `docs/landing-v2/evidence/**.png`
- `10 - Resultados de testes`: 4 relatórios `visual-regression-report/data/*.md` + `visual-regression-report/index.html`
- `11 - Artefatos temporários`: `dbg-eval.mjs`, `raw_login.html`, `scratch-connect.ts`, `scratch.ts`, `tsconfig.tsbuildinfo`

Verificação dirigida adicional: `11 - Artefatos temporários\tsc_out.txt` tem 0 bytes no manifesto e no disco; SHA-256 real e manifesto = `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` (hash de entrada vazia), tanto na cópia temática quanto na quarentena. Trata-se de artefato vazio legítimo, não de corrupção.

## Divergências nominais

### D-09-01 — Índice JSON com `status_git` defasado em 1 arquivo

- Arquivo: `docs/audits/prontidao-producao-20261017/02-inventario-arquitetural-modulos-integrações.md`
- Índice `BIRTHUB360_INDICE_ACERVO.json`: `status_git = "untracked"`
- Manifesto CSV/JSON `06_MANIFESTO_SHA256.*`: `status_git = "tracked"`
- SHA-256 e bytes são idênticos nas duas fontes: `911cdf8d1205c314b21fd9388e57384526f6daa2d38ea94fc6f7c5fb4bef98c0`, 7.294 bytes.
- Contexto: a Fase 02 (`02_RECONCILIACAO_DIVERGENCIAS.md`, D1) já identificou que o manifesto CSV foi corrigido após escape UTF-8 do `git ls-files`; o índice HTML/JSON aparenta não ter sido regenerado/corrigido.
- Impacto: **não afeta integridade criptográfica nem restauração**; pode confundir consumidores que usem o índice para inferir tracked/untracked. Contagem autoritativa para a remoção permanece: CSV tracked = 1.518, untracked = 3.
- Recomendação: regenerar ou corrigir `BIRTHUB360_INDICE_ACERVO.json/.html` quando houver janela de escrita; até lá, tratar o CSV/JSON `06_MANIFESTO_SHA256` como fonte de verdade para `status_git`.

### D-09-02 — Risco operacional de dispositivo único

Os relatórios da Fase 02/03 documentam que repo + acervo + quarentena estavam no mesmo SSD USB e que houve incidente de I/O com perda de dados em 27/11. A Fase 03 afirma backup P0 em `C:\Birthub-360-PRESERVACAO-20261128` com re-hash integral OK, mas esta auditoria não revalidou o conteúdo de C:. Isso não é divergência de hash do acervo D:, mas permanece como risco operacional até confirmação de backup externo/nuvem.

## Revisão do script de restauração

`14_RESTAURAR_ACERVO.ps1` foi lido estaticamente e **não executado**.

Coerência verificada:

- Lê `06_MANIFESTO_SHA256.csv` e filtra `estado = RETIRADO`; todos os 1.521 registros estão `RETIRADO`.
- Reconstrói a fonte preferencial como `D:\Birthub-360-ARQUIVO\<categoria>\<caminho>` e o fallback como `D:\Birthub-360-ARQUIVO\_quarentena\DEVIN-EXEC-20261127\<caminho>`; ambos os conjuntos batem exatamente com o disco.
- Destino de restauração = `D:\Github\Birthub-360\<caminho>`.
- Verifica SHA-256 da fonte antes de restaurar, pula destino idêntico, aborta em destino divergente e re-verifica hash pós-restauração.
- Modo padrão é simulação; exige `-Execute` para alterar.
- Varredura de caminhos do manifesto: 0 caminhos absolutos/drive, 0 `..`, 0 curingas `[]*?`; logo, não há evidência de escape de diretório ou problema de `Test-Path` por wildcard.

Observação operacional: o script **move** a cópia de volta ao repositório (não copia), conforme descrito no cabeçalho. Isso é adequado para restauração, mas significa que executá-lo depletará a via temática/quarentena correspondente; não deve fazer parte do commit de remoção.

## Ressalvas

1. **R1 — Índice JSON/HTML defasado em `status_git`** para 1 arquivo (D-09-01). Não bloqueia o commit; recomendo correção/regeneração documental.
2. **R2 — Backup P0 em dispositivo distinto** foi reportado pela Fase 03, mas não foi objeto desta amostra. Confirmar que `C:\Birthub-360-PRESERVACAO-20261128` permanece íntegro e planejar cópia externa/nuvem antes de qualquer expurgo futuro do acervo D:.
3. **R3 — Escopo do parecer**: este parecer cobre exclusivamente a integridade do acervo `D:\Birthub-360-ARQUIVO`. Não audita a triagem dos 29 M / 487 ?? do checkout, não aprova merge de PR, não valida o conteúdo do commit de remoção em si e não executa restauração.

## Recomendação

**Liberar o commit de remoção das 1.518 deleções tracked**, porque:

- o manifesto CSV/JSON está íntegro e consistente (1.521 registros, 0 divergências CSV×JSON);
- todas as 1.521 vias temáticas e 1.521 vias de quarentena existem, sem ausências/órfãos/tamanhos divergentes;
- a amostra estratificada de 45 arquivos teve 90/90 hashes SHA-256 conformes;
- o único arquivo de 0 bytes é legítimo e corresponde ao hash de entrada vazia;
- o script de restauração é coerente com os caminhos e permanece fail-safe por padrão.

Condições de acompanhamento (não bloqueantes): registrar D-09-01 para saneamento do índice, manter o acervo até política de retenção/restore drill e confirmar backup externo antes de qualquer descarte do SSD USB.
