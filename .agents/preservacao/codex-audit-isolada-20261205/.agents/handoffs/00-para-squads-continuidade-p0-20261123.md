De: 00 — continuidade operacional
Para: 00, 02/03, 05, 07, 09, 21/22, 50/52/55, 90/94, 98/99
Onda: DEM-20261123-001
Status: aberto
Prioridade: bloqueador
Bloqueador-ref: P0-01, P0-02, P0-06, P0-07 e Docker TCP 2375

## Problema

O candidato `32c02d41a3bfc3539dea06b7544bb083e973d4f9` combina as quatro
missões localmente. Ainda há validações de segurança, borda e integração
pendentes. A revisão técnica do papel 09 cobriu P0-01 e P0-06. O parecer
formal fica com Silas e depende da revisão exata a promover.

## Arquivos envolvidos e alteração necessária

| Responsável | Escopo | Evidência de aceite |
|---|---|---|
| Humano / 90 | Investigação Docker, SSH e rotação | Contenção LAN aceita pelo Orquestrador. Comprometimento anterior não descartado. Chave SSH recusada na tentativa somente leitura. Aplicar o plano de rotação após aceite individual por lote. |
| 90 / 94 | `nginx/birthhub360.conf`, `vercel.json`, distribuição de `dist` | Conteúdo protegido passa pelo controle de acesso em cada borda aplicável. Assets públicos e SPA mantêm o comportamento. Evidências em Linux e Windows/NTFS. Confirmar se Vercel faz parte da topologia. |
| 98 / 99 | `scripts/security/credential-script-guards.ts`, runbook de rotação e workflow Semgrep | Handshake isolado aceita CA privada confiável e rejeita CA incorreta ou nome incompatível. Documentar `PGSSLROOTCERT`, permissões do PEM e controle da exceção insegura. Anexar Semgrep do SHA com as regras do workflow. |
| 50 / 52 / 55 | Download Bitrix, allowlist global e sanitização de e-mail | Verificar formatos, cabeçalhos e vínculo à organização no download. Cobrir allowlist vazia, tenant negado e tenant permitido no backend. Revisar sanitização orientada a parser e renderização no consumidor. |
| 02 / 03 | Vitest e Prisma gerado no ambiente isolado | Publicar suíte completa, cobertura e comparação com a base para falhas remanescentes, incluindo `dsrRequest.service.test.ts` se falhar. |
| 21 / 22 / 07 | `src/shared/middlewares/errorHandler.ts` | Definir política para query no campo RFC 7807 `instance` e verificar minimização de dados e negociação de conteúdo. |
| 05 | E2E e visual de Login e Automações | Executar com navegador, fixtures e serviços isolados. Revisar diffs com os baselines existentes. |
| 09 / 00 | Parecer final e protocolo | Resolver referência antiga a 24 pelo §40 do `AGENTS.md`. Registrar parecer formal do 09 no SHA efetivamente avaliado. |

## Retomada

Começar pelo SHA candidato e pelo relatório A–E. O checkout de auditoria usa os
objetos do repositório original por um alternate Git. Manter esse armazenamento
acessível ou materializar uma cópia independente antes de mover o checkout.
Usar as branches originais como referência de autoria. Toda promoção exige
decisão humana posterior.

`candidato-p0.bundle` transporta o commit e o delta de objetos a partir de
`0d790443d`. O segundo pré-requisito, `35cbd356d`, é ancestral da base.
`documentacao-p0.patch` contém os arquivos de documentação e deve ser
aplicado sobre o candidato em uma cópia de validação. Os logs ficam junto
desses artefatos. O bundle e o patch são entregas locais.

## Registro posterior à contenção

- Testes com nginx real em loopback, Express e sessão Better Auth em PostgreSQL sintético passaram na cópia de borda. As 194 regressões direcionadas do Express também passaram. A proposta exclui os dois diretórios da distribuição estática e do precache. Revisar a topologia efetiva, artefatos e caches anteriores antes de qualquer operação de promoção.
- O SHA original permanece em `audit-isolada`. A revisão de borda final `c286185c` está em `audit-edge`. Ela sucede `b96f3fd5` e fecha a lacuna de query e cache encontrada pelo revisor. `correcao-borda-final-p0.bundle` e `correcao-borda-final-p0.patch` são incrementais a partir de `32c02d41`. O patch documental inclui riscos, plano, pareceres, ficha, índice, relatório e handoff.
- Preservar logs em `gate-docker-lan-independente.log` e `gate-docker-ssh-readonly.log`. A primeira prova confirma o bloqueio a partir de MARKS. A segunda confirma recusa da autenticação por chave e deixa a autorização Docker via SSH pendente.
- A integração Git posterior deve aplicar os artefatos em uma revisão de validação dedicada. Confrontar os gates Linux da base, do candidato e da correção de borda antes do parecer formal no SHA final.
- O rollback da borda precisa conservar a retirada dos assets privados e o controle de acesso. Validar artefato da imagem Docker, compatibilidade de entrega estática, caches legados e a configuração efetiva de cada proxy antes do agendamento.
