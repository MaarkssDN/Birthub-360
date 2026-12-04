# SQUAD 100 — Plano de Expansão (a partir do ID 131)

## 1. Princípio

O elenco inicial 100–130 não é um limite. O Squad 100 pode expandir
mediante **necessidade comprovada**, registrada e aprovada pelo
Orquestrador Humano quando envolver nova célula ou novo domínio.

## 2. Quando expandir

- Falhas recorrentes em domínio sem célula dedicada.
- Necessidade de especialista em módulo específico (ex.: billing,
  integrações exóticas, compatibilidade, confiabilidade).
- Capacidade insuficiente: fila de estabilização maior que a capacidade
  de 30 agentes.
- Bloqueio que exija perfil inexistente (ex.: engenheiro de dados,
  especialista em migração, revisor de segurança dedicado).

## 3. Procedimento de criação de novo agente

1. **Justificativa:** 100 — Catarina registra em `.agents/runs/squad-100/`
   a necessidade comprovada (evidências de falhas, filas, bloqueios).
2. **Aprovação:** Orquestrador Humano aprova a expansão (nova célula ou
   novo papel dentro de célula existente).
3. **ID:** próximo disponível a partir de 131, verificado contra
   `AGENTS.md` e `.agents/prompts/`.
4. **Nome e papel:** nome humano exclusivo, cargo, célula e papel no
   trio (ou papel especial se não for trio).
5. **Prompt mestre:** criar `.agents/prompts/100-production-recovery-quality/<id>-papel-especifico.md`
   seguindo o modelo dos 31 existentes, com especialização real.
6. **Registro:** atualizar `AGENTS.md` §3, `.agents/MATRIZ_PROPRIEDADE.md`,
   `squad-100-manifest.json` e `01-CADASTRO-AGENTES.md`.
7. **Roster do bus:** adicionar entrada em `.agents/bus/roster.json`.
8. **Validação:** executar checklist de criação (ver §5) e registrar
   estado real.

## 4. Tipos de expansão previstos

- **Nova célula completa** (3 agentes): quando um domínio exigir trio
  próprio (ex.: Célula 11 — Dados e Migrações, Célula 12 — Compatibilidade).
- **Especialista avulso**: quando uma célula precisar de reforço
  pontual (ex.: revisor de segurança, engenheiro de confiabilidade).
- **Coordenador adjunto**: se o volume exigir delegação de parte do
  comando de Catarina (somente com aprovação humana).

## 5. Checklist de validação de novo agente

- [ ] ID único e disponível.
- [ ] Prompt mestre completo e especializado (não genérico).
- [ ] Registrado em AGENTS.md, MATRIZ_PROPRIEDADE.md e manifest.json.
- [ ] Entrada no roster.json (se bus ativo).
- [ ] Estado real classificado honestamente (DEFINIDO→OPERACIONAL).
- [ ] Teste de convocação executado quando a infraestrutura permitir.

## 6. Limites operacionais

- Não presumir sessões simultâneas ilimitadas: a capacidade real é a
  dos runtimes disponíveis; a fila priorizada em `.agents/runs/squad-100/backlog.md`
  controla a demanda.
- Expansão sem registro em `.agents/` não é oficial.
