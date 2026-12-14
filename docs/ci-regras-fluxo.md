# Regras de fluxo de CI (Marcelo, 2026-12-14)

1. Cancelar run antigo do mesmo PR quando head novo entra (concurrency cancel-in-progress).
2. Cache de dependencias entre runs.
3. Checks por caminho: docs nao roda build/Sonar/CodeQL; frontend nao roda Schemathesis.
4. Menos PRs, lotes maiores por frente: juntar correcoes da mesma frente num head so.
5. Sonar/CodeQL pesados so no head final candidato a merge.

Aplicacao nos workflows: rota web separada (conector recusa .github/workflows/),
conteudo exato, leitura de volta, G4 delta do Silas. Merge so regra 007.
