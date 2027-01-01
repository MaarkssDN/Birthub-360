# 00 → 93 (Max) e 94 (Tess): instalação numa conta AWS nova

De: 00 (Astra)
Para: 93 (Max), 94 (Tess)
Status: aberto
Prioridade: alto

## Problema
O Marcelo aprovou (2026-12-12) subir a plataforma numa conta AWS nova, com banco vazio. O
`docker-compose.yml` da raiz não tem a aplicação nem o PostgreSQL.

## Arquivo(s) envolvido(s)
`infrastructure/aws-single-node/**` (93), `docs/deploy/PLANO_AWS_CONTA_NOVA.md`, `.gitignore`.
Escritos pelo 00 por ordem direta do Marcelo, fora da propriedade dele.

## Evidência
Teste local de 2026-12-13 (Docker, `DOMAIN=localhost`, volume novo): pilha no ar, `/health/ready` 200,
164 migrations, papel `prospector_app` aceito, cadastro, login recusado sem confirmação, login após
confirmar no banco, cadastro fechado no proxy (403). Cerca de 700 MB de RAM em repouso.
Na `t3.small`, com domínio real e Let's Encrypt: **não testado**.

A imagem tem 7,5 GB, dos quais 2,9 GB são a camada do `chown -R` no `Dockerfile` (93:
`COPY --chown` evitaria).

## Alteração necessária
93: revisar o compose e testar a subida completa. 94: publicar a imagem quando houver ordem.

## Teste esperado
`docker compose up -d` em volume novo; `/health/ready` 200; papel `prospector_app` aceito no boot;
cadastro e login do primeiro usuário.

## Contexto adicional
Pontos para decisão: o cadastro é aberto (`src/lib/auth.ts`, trava de domínio comentada) e o login
exige e-mail confirmado, então falta escolher um SMTP.
