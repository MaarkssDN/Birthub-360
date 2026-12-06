# Registro de riscos e decisão do orquestrador

| Item | Estado | Evidência e limite | Próxima decisão |
|---|---|---|---|
| Docker TCP 2375 pela LAN | **CONTIDA** | MARKS confirmou bloqueio a partir de outra máquina em 23/11 às 11:21 -03. O orquestrador aceitou a contenção. Escuta em loopback conforme relato do operador. | Preservar logs, configuração e resultado da verificação |
| Comprometimento durante a janela anterior | **NÃO DESCARTADO** | O teste de conectividade posterior não mede ações anteriores. A ausência de anomalias observadas não completa a cobertura de auditoria. | Investigar com os responsáveis por host, identidade e segredos |
| Rotação de credenciais | **PENDENTE** | Lotes, consumidores, pré-requisitos de migração e recuperação documentados. | Autorizar uma janela por grupo de dependências |
| Docker via SSH | **NÃO VALIDADO** | TCP 22 acessível. SSH com chave em modo batch devolveu exit 255. Prova de autorização ao daemon não obtida. | Confirmar usuário, provisionamento de chave, políticas e executar teste somente leitura |
| P0-07 nginx | **Correção local validada em fixture** | Configuração antiga lê diretamente de dist. `c286185c` isola os assets, corrige cache e encaminha os namespaces ao Express. nginx real em Linux e Windows passou com fixture. Em Linux também passou com Express e Better Auth reais no PostgreSQL sintético. | Verificar imagem Docker final, topologia efetiva, releases anteriores e caches existentes |
| Artefatos de runtime em dist | **Limite de rollout** | O build também produz artefatos do servidor em dist, sob o root estático versionado. A auditoria examinou a configuração do repositório. | Confirmar separação de runtime e root público na topologia efetiva e validar a política de publicação |
| P0-02 | **APROVADO no escopo técnico** | Parecer 09 de `32c02d41`, com TLS PostgreSQL, Semgrep, Bitrix e Timeline. Serviço Bitrix e identidade sintéticos. | Conservar os limites e validar implantação real quando aplicável |
| P0-06 | **BLOQUEADO no último parecer** | Parecer 09 identifica o candidato e a cobertura direcionada. | Reconciliar suíte global e cobertura de Linux com a base |
| Release Birthub 360 | **NO-GO** | Candidato e correção de borda preservados em cópias isoladas. | Liberar apenas o SHA que cumprir o gate final com parecer independente |
