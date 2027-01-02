# Safira (98) — Especificação técnica de custódia da `AUTH_TOKEN_INDEX_KEY` (item 34b)

- **Decisão de origem:** Marcelo, 2026-12-12 21:06 -03, via Agente 00.
- **Estado:** especificação. **Nenhuma chave gerada, nenhum valor em artefato, nada ativado.** Geração em produção só com autorização específica de Marcelo.
- **Base técnica:** desenho do Pietro (11) em `~/workspace/mapa-plataforma-birthub360/ITEM34B-PIETRO-DESENHO.md` §2–§3, com incorporações de Nera (96) e Vera (12); custódia Tier 0 aprovada por Marcelo às 21:02 (`98-infisical-inventario-spec.md` §7).

## 1. Papéis

| Papel                                                                             | Responsável     |
| --------------------------------------------------------------------------------- | --------------- |
| Custódia administrativa (gerar, guardar, autorizar rotação/recuperação)           | **Marcelo**     |
| Procedimento técnico de segredos (esta spec, provisionamento, auditoria, rotação) | **Safira (98)** |
| Schema, `tokenHash`, script de backfill/re-hash                                   | Pietro (11)     |
| Auth, `storeIdentifier`, boot fail-closed em `config/env.ts`, getter runtime      | Nera (96)       |
| Migrations M1/M2, preflights guardados                                            | Vera (12)       |

Nenhum agente recebe, vê ou registra o valor da chave. Agente trabalha com nome, versão, contagens e evidência.

## 2. A chave

- **Independente:** não reusa `PII_BLIND_INDEX_KEY` nem `CREDENTIALS_ENCRYPTION_KEY`. Uma chave para Session e Verification, separação por prefixo de domínio no HMAC (`session-token:v1:`, `verification-identifier:v1:`), conforme desenho §2.
- **Formato:** base64 estrito de exatamente 32 bytes aleatórios. Validação fail-closed no boot de produção, estendendo o bloco existente em `config/env.ts`, abortando sem vazar valor; getter runtime no padrão de `piiIndex.ts`. Sem terceiro mecanismo.
- **Segregada por ambiente:** dev usa chave sintética fixa com aviso (nunca em produção, a trava de boot impede); teste usa chave efêmera/sintética; preparação e produção têm chaves distintas. **Nunca copiar a chave de produção para ambiente inferior**, nem o inverso. No cofre, namespace e identidade de máquina separados por ambiente, menor privilégio.
- **Versionada:** cada geração recebe identificador de versão (`v1`, `v2`, …) registrado com data e ambiente, sem valor. O prefixo do hash acompanha a versão da chave (`h1:` = v1; rotação gera `h2:` etc.), para a auditoria contar hashes por versão sem precisar da chave. Pietro/Nera confirmam a compatibilidade do prefixo por versão antes do Deploy A; a v1 já desenhada é `h1:`.

## 3. Custódia e cofre (R$ 0)

- **Custódia administrativa de Marcelo**, no mesmo arranjo Tier 0 aprovado às 21:02: primária no gerenciador de senhas pessoal dele, uma entrada por ambiente/versão, sem compartilhamento com agentes.
- **Cofre operacional R$ 0:** Infisical self-hosted núcleo MIT quando consolidado (spec `98-infisical-inventario-spec.md`); até lá, env do host provisionada pelo procedimento: arquivo de credencial 0600 do usuário de serviço, nunca argumento de CLI, nunca linha de cron, nunca shell interativo, mascaramento em log. Web **e** worker recebem a mesma versão do ambiente antes do Deploy A — divergência de versão entre web e worker é incidente (sessão criada num processo não é encontrada no outro).
- **Recuperação criptografada independente:** cópia de emergência cifrada/offline em domínio de falha distinto do host, do cofre e da custódia primária (mídia cifrada ou papel lacrado sob controle de Marcelo). Registra-se só o fato e a data; confirmação de recuperação a cada 6 meses, só como fato.
- **Perda da chave não é perda definitiva das sessões:** `Session.token` fica cifrado com `CREDENTIALS_ENCRYPTION_KEY` (outra chave), então a recuperação é gerar versão nova e re-hashear todas as sessões a partir do token decifrado (backfill de re-hash, §5). O que quebra na perda: buscas por `tokenHash` até o re-hash concluir e identifiers de Verification pendentes (vida ≤1h, usuário solicita novo reset). Isso não dispensa a cópia de emergência — ela evita o incidente inteiro.

## 4. Provisionamento (só com autorização específica p/ produção)

1. Marcelo gera a chave do ambiente e guarda na custódia dele; confirma só o fato, a versão e a cópia de emergência.
2. Safira define o caminho de provisionamento; quem opera o host injeta sem expor valor em chat, documento, log ou histórico de shell.
3. Conferência sem valor: boot de web e worker sobe (fail-closed provaria o contrário), versão registrada igual nos dois, smoke de login/reset com conta sintética.
4. Registro de auditoria do evento (§6) com data, ambiente, versão e operador — sem valor, sem hash, sem token.

## 5. Rotação versionada, com backfill e integridade

Gatilhos: suspeita de exposição, comprometimento de host/cofre, uso em break-glass com exposição, ou rotação programada decidida por Marcelo.

1. Marcelo gera a versão nova (vN+1) sob a mesma custódia; autorização específica se for produção.
2. Deploy com `AUTH_TOKEN_INDEX_KEY` = nova e `AUTH_TOKEN_INDEX_KEY_PREVIOUS` = anterior. Escrita sempre com a nova (`hN+1:`); leitura tenta hash da nova e da anterior (dual-try em Session).
3. **Backfill de re-hash:** job idempotente em lotes decifra `Session.token` e regrava `tokenHash` com a chave nova, com condição atômica por linha (padrão do desenho §6), pausa/retomada e contadores. Verification não tem backfill: identifiers pendentes da versão antiga expiram em ≤1h ou são invalidados na rotação — agendar em baixo tráfego e registrar; usuário solicita novo reset.
4. **Integridade, critérios de conclusão:** hashes da versão antiga = 0; `tokenHash` NULL = 0; duplicados = 0; fallback hits = 0 por 48h; contagens por prefixo conferidas antes/depois; prova em Postgres descartável do caminho completo antes de produção. Mensagens e logs só com contagens.
5. Remover `AUTH_TOKEN_INDEX_KEY_PREVIOUS` só após os critérios; registrar fim da rotação e aposentar a versão antiga na custódia (manter até a cópia de emergência da nova estar confirmada).
6. Se a rotação é por comprometimento: a chave antiga vazada não protege hash antigo já exposto em dump — tratar sessões como potencialmente enumeráveis, avaliar revogação em massa com Marcelo/Nera e rotacionar também credenciais do host/cofre envolvidas.

Rollback de rotação: voltar `AUTH_TOKEN_INDEX_KEY` para a anterior enquanto ela existir e os hashes antigos não tiverem sido todos regravados; após o re-hash completo, rollback é nova rotação no sentido inverso. Nunca restaurar token em claro.

## 6. Auditoria sem quebrar o sigilo

Registro append-only de eventos, fora do destino dos artefatos de backup:

- Eventos: geração (fato), provisionamento, início/fim de rotação, backfill (contagens), break-glass, confirmação de recuperação, alerta disparado/reconhecido, remoção da versão anterior.
- Campos: data/hora, ambiente, versão da chave, operador/responsável, contagens. **Nunca:** valor da chave, token, hash, identifier, e-mail de usuário.
- Acesso ao cofre/env auditado pelo mecanismo disponível (identidade de máquina por ambiente); onde não houver trilha nativa, o registro de eventos acima é a trilha mínima.
- Revisão da trilha a cada rotação e na confirmação semestral de recuperação.

## 7. Alertas — e-mail + Central de Notificações (crítica)

Canal decidido por Marcelo: **e-mail e Central de Notificações, severidade crítica**. Conteúdo só com ambiente, versão, contagens e ação esperada — nunca segredo, hash ou token.

Dispara alerta crítico quando:

- boot fail-closed por chave ausente/inválida em web ou worker, ou divergência de versão entre eles;
- fallback hits > 0 após backfill/re-hash completo;
- pendentes de backfill > 0 após 24h do início, ou janela de 7 dias do 34b a menos de 48h do fim com pendentes;
- erro no job de re-hash ou contagem de integridade fora do critério (§5.4);
- confirmação semestral de recuperação vencida;
- acesso break-glass à custódia (alerta posterior imediato, com registro).

## 8. Critérios de aceite desta spec

- Pietro, Nera e Vera confirmam compatibilidade: prefixo de hash por versão, dual-try de leitura, preflights M1/M2 e gate do `storeIdentifier` customizado no Better Auth 1.7.14 antes do Deploy A.
- Prova com chave sintética em Postgres descartável: login, reset legado e novo, rotação v1→v2 com re-hash e integridade zerando a versão antiga.
- Alerta crítico testado com falha simulada nos dois canais, sem dado sensível no corpo.
- Nenhum valor real gerado ou provisionado sem autorização específica de Marcelo para produção.

## 9. Decisões que restam

- Marcelo: autorização específica de geração/provisionamento quando for produção (não agora).
- Agente 00: sequenciar a confirmação de compatibilidade Pietro/Nera/Vera com a execução do 34b já despachada; dono do canal de alerta (e-mail + Central) na implementação.

## 10. Decisão de Marcelo registrada (recebida 2026-12-12 21:07:48 -03 neste chat; definição dada às 21:06)

Marcelo autorizou a definição: custódia administrativa dele; responsável técnico Safira (98); integração Pietro (11) com Nera (96) e Vera (12); armazenamento em cofre de segredos existente ou equivalente com custo incremental R$ 0; **canal primário de alerta: e-mail pessoal de Marcelo (endereço fora do repo, registrado no gerenciador de senhas dele)**; canal secundário: Central de Notificações do Birth Hub 360, prioridade crítica; contingência: cópia de recuperação criptografada sob custódia dele, em ambiente independente; rotação por procedimento documentado, com versionamento, backfill e validação de integridade; auditoria de acessos, alterações e rotações preservando o sigilo dos valores. Chave independente de `AUTH_SECRET` e `ENCRYPTION_KEY` (e, no app, de `BETTER_AUTH_SECRET` e `CREDENTIALS_ENCRYPTION_KEY`), com segregação por ambiente.

**Implementação e testes em ambiente isolado, com chaves sintéticas: autorizados.** Geração, instalação e rotação da chave definitiva de produção dependem de autorização específica. Produção permanece NO-GO. Astra registra a decisão e libera a continuidade do item 34b.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

`AUTH_TOKEN_INDEX_KEY` continua ausente do código em `src/` na main
viva: a spec segue preparação, sem provisionamento. Custódia e canal de
alerta seguem decisão de Marcelo; nenhum valor foi gerado ou lido.
