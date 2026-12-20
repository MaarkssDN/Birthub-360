# Runbook — backup/restore sintético do Infisical

> Item 10/15 da fila de 15 itens · MSG-20261214-0010 · Agente 98 SAFIRA
> Base: `main` @ `604368e5cab577d5831b2ed565a35be1f0af9072` · Data: 14/12/2026
> Custódia: Marcelo + Safira 98.
>
> **Escopo:** ensaio com **dados sintéticos apenas**. Nenhum segredo real entra
> neste procedimento. Restore real e qualquer operação sobre cofre com valores
> reais são decisão **G7** do Marcelo. Spec em
> `../INFISICAL_SECRET_ZERO_SPEC.md`; inventário em
> `../INVENTARIO_FONTES_SEGREDO.md`.

## Objetivo

Provar, sem risco e sem custo, que o backup do projeto Infisical pode ser
restaurado e conferido — antes de o Infisical virar fonte única de qualquer
ambiente. O ensaio usa um projeto descartável só com nomes e valores falsos
gerados na hora.

## Pré-requisitos

- Instância Infisical local/loopback descartável (o serviço já existe em
  `docker-compose.services.yml`; exposição deve ser só loopback/admin).
- Projeto sintético criado só para o ensaio, com nomes fictícios
  (por exemplo `EXEMPLO_SINTETICO_UM`, `EXEMPLO_SINTETICO_DOIS`) e valores falsos
  gerados localmente — nunca reutilizar valor real nem de outro ambiente.
- Secret-zero do ensaio também sintético, gerado para a instância descartável e
  descartado ao fim. O secret-zero real **não** participa do ensaio.

## Procedimento de backup (sintético)

1. Registrar a lista de **nomes** do projeto sintético e a contagem total
   (nomes e contagem podem ir para o registro do ensaio; valores, nunca).
2. Exportar o projeto sintético em formato cifrado, usando a função de
   exportação/backup da própria instância.
3. Guardar o arquivo exportado fora do repositório, em local temporário do
   ensaio. Nunca commitar export, mesmo sintético, para não criar o hábito.
4. Registrar: data/hora, contagem de nomes, tamanho do arquivo e hash do arquivo
   exportado (hash do arquivo, não dos valores).

## Procedimento de restore (sintético)

1. Subir uma segunda instância descartável, loopback, limpa, com secret-zero
   sintético próprio do ensaio.
2. Importar/restaurar o arquivo exportado do passo anterior.
3. Conferir por **contagem e nomes**: a lista de nomes restaurada deve ser
   idêntica à registrada no backup, com a mesma contagem.
4. Conferir funcionamento sem expor valor: um consumidor sintético lê um nome do
   projeto restaurado e confirma sucesso/falha de leitura — o valor não é
   impresso em log, terminal compartilhado ou documento.
5. Destruir as duas instâncias descartáveis e o arquivo exportado ao fim do
   ensaio. Registrar o resultado (passou/falhou, contagens, tempos).

## Critérios de aceite do ensaio

- Contagem de nomes antes = contagem depois; nenhum nome a mais ou a menos.
- Leitura sintética pós-restore funciona sem imprimir valor.
- Nenhum valor (nem sintético) foi commitado, colado em chat ou documento.
- Tempo total do restore registrado, para dimensionar janela futura.

Se qualquer critério falhar, o backup **não** está provado: corrigir o
procedimento e repetir o ensaio sintético antes de pensar em uso real.

## Frequência sugerida

- Ensaio sintético: a cada mudança relevante de versão/configuração do Infisical
  e, no mínimo, trimestral enquanto ele for candidato a fonte única.
- Backup real (quando e se ativado por decisão G7): frequência e retenção serão
  definidas na decisão de ativação, com custódia Marcelo + Safira.

## Limites

- Este runbook **não** autoriza backup nem restore de segredo real.
- Perda do secret-zero real significa perda do cofre; por isso o ensaio sintético
  é pré-requisito, não substituto, da custódia descrita na spec.
- Qualquer desvio — valor real no ensaio, export commitado, instância exposta fora
  do loopback — interrompe o ensaio e é registrado como incidente de processo.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Runbook sintético conferido: nenhum ensaio foi executado nesta
revalidação e nenhum backup/restore real é autorizado por este
documento. Ensaio e restore reais seguem decisão G7 de Marcelo.
