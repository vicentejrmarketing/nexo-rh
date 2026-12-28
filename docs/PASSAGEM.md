# NEXO RH — Documento de passagem (dezembro de 2026)

Este documento é para o Claude que vai continuar o projeto em outra conta (Claude, GitHub e Supabase novos).
O dono do sistema é o mesmo. Leia tudo antes de agir.

## 1. O que é o sistema

Sistema de recrutamento e seleção para várias lojas: vagas, candidatos, funil Kanban, entrevistas,
WhatsApp oficial (Meta Cloud API), portal público de vagas, contratados com documentos de admissão,
teste comportamental, recrutador de IA (Gemini), relatórios e controle de acesso por usuário.

- **Site em produção:** https://nexo-rh-beta.vercel.app (Vercel, região `gru1`). O site **continua nesta Vercel**.
- **Stack:** Next.js 16 (App Router, Cache Components), TypeScript, Tailwind 4, PostgreSQL (Supabase), Prisma 7 com `@prisma/adapter-pg`, Vitest.
- **Identidade visual:** preto e amarelo (#111216, #F5B900, #FFFFFF, #F5F5F7).
- **Publicação:** cada push na `main` publica em produção automaticamente (integração GitHub → Vercel).

Documento original de arquitetura e plano: `docs/ARQUITETURA.md`.

### Histórico de entregas (todas no ar)
Etapas 1 a 7 do plano (fundação, gestão, funil, entrevistas, WhatsApp oficial, portal público, relatórios) e depois:
CPF no formulário do portal; exclusão de lojas e candidatos; Contratados com link de documentos de admissão
(conferência, aprovação/recusa, todos os formatos de imagem); Teste Comportamental; Recrutador de IA (Gemini, com
painel de validação); acesso personalizado por usuário (o administrador escolhe as partes do sistema);
contrato de experiência 30/90 dias com avisos; pasta do colaborador com download .zip; ferramenta de migração;
"Esqueci minha senha" por e-mail via Gmail (SMTP_USER/SMTP_PASSWORD na Vercel; tela Configurações → E-mail do sistema).

## 2. Regras do dono (valem sempre)

- Não publicar em produção, não alterar o banco e não contratar/gerar custos **sem autorização explícita**.
- Não executar alterações destrutivas no banco sem aprovação. Alterações estruturais: pedir aprovação antes.
- Nunca expor chaves/tokens no chat, no frontend ou no repositório. Não guardar tokens em texto aberto no banco.
- Não usar dados fictícios para simular funcionalidade real; não simular integrações ("Não conectado" + instruções).
- Não usar automações improvisadas via WhatsApp Web.
- Teste comportamental/IA: não usar idade, gênero, raça, religião ou outras características protegidas;
  não inferir condições psicológicas/médicas; não reprovar automaticamente; não afirmar alta precisão sem validação.
- O dono não é técnico: explique em português simples, passo a passo, e confirme antes de agir.

**Jeito de trabalhar combinado:** planejar → dono aprova → construir e testar localmente → enviar para um branch →
pedir autorização para publicar → aplicar mudança no banco (se houver) **antes** do código → juntar na `main` → conferir.
Lição aprendida: nunca publicar código que depende de coluna nova antes de a migração estar aplicada.

## 3. Situação em 24/12/2026

| Branch | Conteúdo | Situação |
| --- | --- | --- |
| `main` | Tudo até a Parte 1 (contrato de experiência 30/90 dias, pasta do colaborador) | **No ar** |
| `ferramenta-migracao` | Tela de migração de dados para o Supabase novo + este documento | Pronto, testado, **não publicado** |
| `em-teste-decisoes` | Parte 2: etapa "Em teste" (início, situação, contratação prevista, observação) e decisão de cada período da experiência (prorrogar/efetivar/desligar). Tem migração nova `20261217194233_em_teste_e_decisoes` (só adiciona colunas opcionais) | Pronto, testado, **não publicado** |

Sobre a Parte 2: o dono recebeu o SQL dela para aplicar no banco **antigo**, mas não foi confirmado se aplicou.
Com a mudança de banco isso deixa de importar: a estrutura do banco **novo** já deve ser criada com todas as
migrações, inclusive essa, e a Parte 2 é publicada depois da troca de banco.

## 4. Plano da mudança (na ordem que o dono escolheu: Claude → Supabase → GitHub)

O repositório é público: o Claude novo consegue ler o código antes da transferência do GitHub.
Enquanto o GitHub não for transferido, o Claude novo **não publica código**; tudo o que precisa ser feito no site
nessa fase (variáveis da Vercel) o dono faz no painel da Vercel. A ferramenta de migração **já está publicada**.


### 4.1 Supabase novo — estrutura (Claude novo, com o conector do Supabase da conta nova)
1. Projeto novo na região **sa-east-1**, plano gratuito (confirmar com o dono que não há custo).
2. Aplicar **todas** as migrações de `prisma/migrations/` **em ordem**, usando os arquivos do branch
   `em-teste-decisoes` (que tem todas, inclusive a da Parte 2). Cada arquivo já inclui RLS e a policy
   `nexo_app_all` (`current_user = 'nexo_app'`) para as tabelas novas.
3. Registrar cada migração em `_prisma_migrations` (crie a tabela como a Prisma cria; `checksum` = SHA-256 do arquivo
   `migration.sql`, `applied_steps_count` = 1). Alternativa: rodar `node scripts/db/migrate.mjs deploy` com a URL do banco novo.
4. Papel da aplicação: criar o papel `nexo_app` com LOGIN e senha forte **escolhida pelo dono** (ele mesmo roda
   `ALTER ROLE nexo_app PASSWORD '...'` no SQL Editor, para a senha não passar pelo chat) e dar:
   `GRANT USAGE ON SCHEMA public`, `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public`,
   `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public` e os `ALTER DEFAULT PRIVILEGES` equivalentes.
   O app **não** precisa de permissão de DDL.
5. Storage: bucket **privado** `curriculos`, limite de 4 MiB por arquivo (4194304), tipos permitidos:
   `application/pdf, image/jpeg, image/png, image/webp, image/heic, image/heif, image/avif, image/gif, image/bmp, image/tiff`.
6. **Não** rodar o seed: os dados (inclusive usuários, perfis e permissões) vêm da migração de dados.

### 4.2 Cópia dos dados e arquivos (tela "Configurações → Migração")
1. Na Vercel, criar as variáveis (o dono cola os valores direto na Vercel, nunca no chat):
   - `MIGRACAO_DATABASE_URL` — banco novo com o papel `postgres` (session pooler, porta 5432).
   - `MIGRACAO_SUPABASE_URL` — `https://<ref-novo>.supabase.co`
   - `MIGRACAO_SUPABASE_SECRET_KEY` — chave secreta (service role / `sb_secret_...`) do projeto novo.
2. A tela já está no ar (Configurações → Migração); aparece só para administradores e só depois dessas variáveis + um redeploy.
3. Num horário sem uso: **Verificar → Copiar os dados → Copiar os arquivos → Conferir**.
   - O banco atual é só lido. A cópia dos dados é uma transação única no destino (tudo ou nada).
   - Os arquivos são copiados em lotes e podem ser repetidos (o que já existe é pulado).
   - Diferenças em `activity_logs`, `sessions`, `login_attempts`, `rate_limit_hits` e `notifications` são normais (uso durante a cópia).
   - Para recomeçar: "Limpar o banco novo" (digitar LIMPAR BANCO NOVO). A ferramenta recusa destino igual ao banco atual.

**Alternativa sem chaves na Vercel (download):** em Configurações → Migração, "Baixar os dados" gera
`nexo-rh-dados-AAAA-MM-DD.ndjson.gz` e "Baixar os arquivos" gera um .zip com os caminhos do bucket.
Importar os dados no banco novo (já com a estrutura): `node scripts/db/import-export.mjs apply <arquivo> <url>`
(transação única) ou `node scripts/db/import-export.mjs sql <arquivo> <pasta>` para gerar partes SQL e rodar via
conector/SQL Editor na ordem. A 1ª parte recusa banco com usuários/candidatos/lojas/vagas e troca os registros de
catálogo criados pelas migrações (permissões) pelos da cópia. Arquivos: enviar as pastas do .zip para o bucket `curriculos`.

### 4.3 Troca de banco (com autorização)
Na Vercel, trocar: `DATABASE_URL` (papel `nexo_app` no banco novo, no mesmo formato da URL atual — confira se é
pooler de transação, porta 6543), `SUPABASE_URL`, `SUPABASE_SECRET_KEY`. Fazer um redeploy e conferir login,
funil, contratados, abrir um currículo e um documento de admissão.

**Não trocar** `ENCRYPTION_KEY` (dados criptografados, como o token do WhatsApp, ficariam ilegíveis),
`FORM_SECRET`, `ADMISSION_SECRET`, `BEHAVIORAL_SECRET`, `GEMINI_API_KEY`, `PUBLIC_SITE_URL`.

### 4.4 Repositório (feito pelo dono, por último)
Transferir `vicentejrmarketing/nexo-rh` para a conta nova do GitHub (Settings → General → Transfer ownership).
Depois, na Vercel (projeto nexo-rh → Settings → Git), religar ao repositório no novo endereço.
Conferir com um push simples que a Vercel volta a publicar.

### 4.5 Depois (com o GitHub novo já ligado à Vercel)
1. Publicar a Parte 2 (`em-teste-decisoes`) com autorização: o banco novo já tem as colunas.
   O branch foi criado a partir de um `main` anterior; junte com a `main` atual e rode os testes antes.
2. Remover a ferramenta de migração (pasta `src/app/(app)/configuracoes/migracao`, `src/server/modules/migration`,
   `tests/migracao.test.ts`, o item em `configuracoes/page.tsx`) e as variáveis `MIGRACAO_*` da Vercel.
3. Manter o Supabase antigo intacto como cópia de segurança até o dono confirmar que está tudo certo.
4. Webhook do WhatsApp: a URL é do site (Vercel), então não muda.

## 5. Ambiente de desenvolvimento (dicas que economizam tempo)

- `npm ci --ignore-scripts` (o download de binários da Prisma pode ser bloqueado) e depois
  `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 PRISMA_SCHEMA_ENGINE_BINARY=/bin/true npx prisma generate`.
- Migrações: `node scripts/db/migrate.mjs create <nome>` e `node scripts/db/migrate.mjs deploy [--test]`
  (motor da Prisma em Wasm; acrescenta RLS + policy às tabelas novas automaticamente).
- `.env` local: `DATABASE_URL`, `TEST_DATABASE_URL` (precisa ser outro banco), `ADMIN_EMAIL`, `ADMIN_INITIAL_PASSWORD`,
  `STORAGE_DRIVER=local`, `LOCAL_STORAGE_DIR`, `FORM_SECRET`, `ENCRYPTION_KEY`.
- Antes de enviar: `npx next typegen`, `npx tsc --noEmit`, `npx eslint src tests --quiet`, `npx vitest run`, `npm run build`.
- Next 16: leituras dentro de `<Suspense>`; `refresh()` de `next/cache` nas server actions; tipos `PageProps`/`RouteContext` via typegen.
- Permissões: catálogo em `src/server/authz/catalog.ts`; acesso personalizado por usuário usa um perfil oculto `BASE~userId`.
- Respostas da Vercel têm limite de 4,5 MB: downloads grandes (ex.: ZIP da pasta do colaborador) são em streaming.
- Fuso: use os utilitários de `src/lib/period.ts` (São Paulo).
