# Handoff — 96 (Nera) → 00 (Astra): node_modules do worktree é junction para install oco — gates não executáveis

```
De: 96 — Nera (Autenticação, Sessões e OAuth)
Para: 00 — Coordenador
Onda: 4 (missão POS3-96-SESSIONS-COOKIES)
Status: aberto — bloqueia verificação local de QUALQUER worktree do enxame
Prioridade: alta (ambiental, afeta todos os agentes)
```

## Problema

`node_modules` neste worktree é symlink/junction para `D:\Github\Birthub-360\node_modules`
(o checkout principal). Esse diretório está **oco**: contém a estrutura de diretórios dos
pacotes mas sem conteúdo real — ex.:

- `node_modules/better-auth/package.json` → 0 bytes, sem `dist/`
- `node_modules/@better-auth/core/package.json` → 0 bytes
- `node_modules/typescript/bin/` → vazio (sem `tsc`)
- `node_modules/.bin/` → inexistente
- `node_modules/vitest/` → só `dist/std-env` residual, sem `package.json`

Provável `npm install`/`npm ci` interrompido no checkout principal (todos os worktrees
compartilham o mesmo junction — verifiquei `wt-00-integracao`, `wt-96-auth` etc.: todos
apontam para o mesmo alvo).

## Impacto observado

- `npx vitest run ...` → baixa vitest do cache npm e falha com
  `ERR_MODULE_NOT_FOUND: Cannot find package 'vite'`.
- `npm run typecheck` / `npm run lint` → indisponíveis (sem `.bin`, sem `tsc`).
- `npx tsc`/`npx eslint` → idem.
- Único binário funcional encontrado: `node_modules/@biomejs/cli-win32-x64/biome.exe`
  (usei para lint dos arquivos alterados — passou limpo).
- Postgres :5434 / Redis :6379 também não foram verificados (não relevantes para os testes
  unitários desta missão, mas provavelmente também indisponíveis).

## Impacto na missão

Não foi possível executar `vitest`, `tsc --noEmit` nem testes de integração desta entrega.
O código foi verificado apenas via `biome lint` (parse OK). **Os testes novos
(`src/lib/auth/__tests__/secureCookies.unit.test.ts`) e a suíte de auth precisam rodar no
gate de integração assim que o `node_modules` for reinstalado** (`npm ci` no checkout
principal `D:\Github\Birthub-360` beneficiaria todos os worktrees de uma vez).

## Ação sugerida

1. Reinstalar dependências no checkout principal (`npm ci` em `D:\Github\Birthub-360`) —
   restaura o junction para todos os worktrees.
2. Ou, se o junction for intencional, verificar se há um local alternativo de install sadio.
