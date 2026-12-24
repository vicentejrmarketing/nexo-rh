> Cópia do documento "NEXO RH — Arquitetura e Plano de Implementação" (Claude Doc da conta antiga), exportada em 24/12/2026.

# NEXO RH — Arquitetura e Plano de Implementação

Nov 3, 2026 · @Isadora Cordova

## 1. Diagnóstico inicial

Não há código existente nem imagem de referência neste ambiente: o projeto parte do zero, com a stack sugerida no item 17 do briefing.

**Arquitetura existente.** O espaço de trabalho está vazio — nenhum repositório, arquivo de configuração ou banco foi encontrado. Não há o que preservar ou migrar; a Etapa 1 cria a fundação.

**Imagem de referência.** O briefing menciona um dashboard anexado, mas o arquivo não chegou. Até recebê-lo, adoto o padrão descrito no texto:

- Menu lateral fixo preto (#111216), logo NEXO RH em amarelo e branco, item ativo com ícone e barra amarela (#F5B900).
- Área de conteúdo em cinza muito claro (#F5F5F7), cards brancos com cantos de 12 px e borda discreta.
- Linha de 5 KPIs no topo, grade de gráficos abaixo (linha, barras, funil), listas laterais de atividades e próximas entrevistas.
- Verde e vermelho apenas como semântica (sucesso, erro, alerta).

**Decisões confirmadas em 03/11/2026.** Repositório privado novo `nexo-rh` no GitHub; projeto Supabase novo e exclusivo, sem nenhum vínculo com o Central de Tráfego; Inngest integrado à Vercel para tarefas em segundo plano. Nada será criado antes da sua aprovação deste planejamento.

## 2. Arquitetura recomendada

Um monólito modular em Next.js, com toda regra de negócio e permissão numa camada de serviços no servidor, PostgreSQL (Supabase) como fonte única de verdade e Inngest para todo processamento em segundo plano.

| Camada | Escolha | Motivo |
| --- | --- | --- |
| Interface | Next.js (App Router), TypeScript, Tailwind, componentes próprios no padrão preto/amarelo, Recharts | Stack do briefing; Server Components reduzem JavaScript no navegador |
| Validação | Zod, esquemas compartilhados entre formulário e servidor | Mesma regra no cliente (feedback) e no servidor (segurança) |
| Autenticação | Sessões próprias no banco (só o hash do token), login por e-mail e senha, Argon2id, bloqueio após tentativas | Revogáveis pelo administrador; Auth.js foi descartado porque seu login por senha não suporta sessão em banco |
| Autorização | RBAC: Role → Permission, mais escopo por loja (UserStore) | Checado no serviço, não na tela |
| Regras de negócio | Serviços por módulo em `src/server/modules` | Server Actions e rotas de API ficam finas e só chamam serviços |
| Banco | PostgreSQL + Prisma, migrações versionadas | Relacional, transações, índices |
| Arquivos | Supabase Storage, bucket privado (API compatível com S3) | Currículo só via URL assinada de curta duração, após checar permissão |
| Filas e tarefas | Inngest, integrado à Vercel | Retentativas por etapa, agendamentos e eventos sem servidor próprio |
| Exportação | ExcelJS (.xlsx) e @react-pdf/renderer (PDF) | Gerados no servidor, respeitando o escopo do usuário |
| Observabilidade | Logs estruturados (pino), Sentry opcional | Rastrear falhas de envio e webhooks |
| Testes | Vitest (serviços e permissões) e Playwright (fluxos ponta a ponta) | Cada etapa só avança com testes passando |

*Diagram: Toda regra de acesso passa pela camada de serviços (arquitetura do NEXO RH · 3 entradas, 1 camada de serviços, 3 armazenamentos)*

Equipe de RH · navegador, com login\
Candidatos · portal público, sem login\
Meta Cloud API · WhatsApp oficial\
webhook assinado\
Aplicação Next.js\
Telas e Server Actions · área logada e portal público\
Rotas de API · webhook WhatsApp, arquivos, exportações\
Camada de serviços por módulo · authorize() e scopeFor() em toda leitura e escrita; ActivityLog na mesma transação\
Supabase PostgreSQL · Prisma, fonte única\
Inngest · envios, webhooks, lembretes\
Supabase Storage · privado, URL assinada\
envio com reenvio

Telas, portal e webhook nunca falam direto com o banco: tudo passa pelos serviços, que aplicam permissão e escopo de loja.

**Permissões no servidor.** Toda leitura passa por um filtro de escopo: `scopeFor(user)` devolve as lojas permitidas e, para o recrutador, os processos sob sua responsabilidade. Toda escrita chama `authorize(user, "job.update", { storeId })` antes de tocar no banco. Um teste automatizado percorre cada perfil × cada ação.

**Auditoria.** Ações importantes gravam um `ActivityLog` (quem, o quê, entidade, antes/depois) na mesma transação da alteração — se a alteração falhar, o log também não é gravado.

**WhatsApp e webhooks.** O webhook confere a assinatura `X-Hub-Signature-256` com o App Secret, grava o evento bruto em `WebhookEvent` com chave única (id da mensagem ou do status), envia um evento ao Inngest com esse mesmo id e responde 200. Evento repetido é descartado duas vezes: pela chave única no banco e pelo id de evento no Inngest. Envios seguem o padrão *outbox*: a mensagem nasce no banco como `QUEUED` na mesma transação da ação (ex.: agendar entrevista) e uma função do Inngest a envia, com até 5 tentativas e espera crescente. Erros definitivos da Meta (número inválido, fora da janela de 24 h sem template) encerram sem nova tentativa e ficam registrados.

**Credenciais.** Tokens ficam em variáveis de ambiente. Se o administrador cadastrá-los pela tela de Configurações, são cifrados com AES-256-GCM usando uma chave que existe só no servidor; a tela mostra apenas os últimos 4 caracteres.

**Portal público.** Rotas sem login num grupo separado, com Cloudflare Turnstile (captcha invisível), campo-armadilha contra robôs, limite de inscrições por IP e telefone, e upload aceito só se o arquivo for PDF real (verificação de assinatura do arquivo, até 5 MB).

**Tempo quase real.** Dashboard recalculado a cada carregamento e atualizado a cada 60 s; central de mensagens atualizada a cada poucos segundos (ou via Supabase Realtime, se esse for o banco escolhido).

**Tarefas em segundo plano com Inngest.** Funções do Inngest cobrem: processar webhooks, enviar mensagens e reenviar falhas, lembretes de entrevista, alertas de candidatos parados, notificações e a rotina de retenção LGPD. O Inngest chama o próprio app na Vercel por uma rota assinada (`/api/inngest`), sem servidor extra. Em desenvolvimento roda o Inngest Dev Server local, sem custo.

**Limite do plano gratuito do Inngest.** A página oficial indica 50 mil execuções por mês no plano Free e informa que, ao atingir a cota, as execuções ficam pausadas até um upgrade ([Inngest — preços](https://www.inngest.com/pricing)). Como o banco é a fonte de verdade (outbox e `WebhookEvent`), nada se perde numa pausa: uma rotina de reconciliação reenvia ao Inngest o que ficou pendente. Um painel em Configurações mostrará o volume mensal para você acompanhar antes de chegar ao limite.

## 3. Estrutura de pastas

Rotas em `src/app` só montam telas; regra de negócio vive em `src/server/modules`, um diretório por módulo com serviço, esquemas e permissões.

```text
nexo-rh/
├─ prisma/
│  ├─ schema.prisma
│  ├─ migrations/
│  └─ seed.ts                  # só perfis, permissões, etapas do funil e 1º admin
├─ src/
│  ├─ app/
│  │  ├─ (auth)/login/          # login, recuperar senha
│  │  ├─ (app)/                 # área logada, layout com menu lateral
│  │  │  ├─ layout.tsx
│  │  │  ├─ visao-geral/
│  │  │  ├─ vagas/[id]/
│  │  │  ├─ candidatos/[id]/
│  │  │  ├─ funil/
│  │  │  ├─ banco-de-talentos/
│  │  │  ├─ entrevistas/
│  │  │  ├─ mensagens/
│  │  │  ├─ lojas/[id]/
│  │  │  ├─ relatorios/
│  │  │  └─ configuracoes/      # usuarios, permissoes, cargos, etapas,
│  │  │                         # modelos, whatsapp, notificacoes, empresa, auditoria
│  │  ├─ (public)/trabalhe-conosco/
│  │  │  ├─ page.tsx            # lista de vagas
│  │  │  ├─ [slug]/             # detalhe + formulário
│  │  │  └─ sucesso/
│  │  └─ api/
│  │     ├─ webhooks/whatsapp/route.ts   # GET verificação, POST eventos
│  │     ├─ files/[id]/route.ts          # URL assinada após checar permissão
│  │     ├─ exports/[report]/route.ts    # PDF e Excel
│  │     └─ inngest/route.ts             # endpoint assinado chamado pelo Inngest
│  ├─ server/
│  │  ├─ auth/                  # Auth.js, sessão, hash de senha
│  │  ├─ authz/                 # authorize(), scopeFor(), matriz de permissões
│  │  ├─ db/                    # cliente Prisma, helpers de transação
│  │  ├─ modules/
│  │  │  ├─ candidates/         # service.ts, schemas.ts, queries.ts, dedupe.ts
│  │  │  ├─ jobs/
│  │  │  ├─ stores/
│  │  │  ├─ pipeline/           # movimentação + StageHistory
│  │  │  ├─ interviews/
│  │  │  ├─ messages/
│  │  │  ├─ whatsapp/           # client.ts, webhook.ts, templates.ts, outbox.ts
│  │  │  ├─ talent-pool/
│  │  │  ├─ reports/
│  │  │  ├─ notifications/
│  │  │  ├─ privacy/            # consentimento, retenção, anonimização
│  │  │  └─ audit/
│  │  ├─ inngest/               # cliente, eventos tipados e funções (envios, webhooks, lembretes, alertas, retenção)
│  │  ├─ storage/               # cliente S3, upload, URL assinada
│  │  ├─ crypto/                # cifragem AES-256-GCM das credenciais
│  │  └─ errors/                # AppError, handler central
│  ├─ components/
│  │  ├─ ui/                    # botões, cards, tabelas, modais (preto/amarelo)
│  │  ├─ charts/                # wrappers Recharts com a paleta
│  │  └─ layout/                # Sidebar, Topbar, filtros de período
│  ├─ lib/                      # datas, formatação BR, telefone E.164
│  └─ styles/
├─ tests/
│  ├─ unit/                     # serviços e permissões
│  └─ e2e/                      # Playwright
├─ .env.example                 # nomes das variáveis, nunca valores
└─ supabase/                    # configuração do Supabase CLI para banco e storage locais
```

## 4. Modelagem inicial do banco

O centro do modelo é o `CandidateJob` (processo seletivo): cada inscrição de um candidato numa vaga tem etapa, responsável e histórico próprios, então o mesmo candidato pode estar "Aprovado" numa loja e "Inscrito" em outra.

| Grupo | Tabelas | Pontos-chave |
| --- | --- | --- |
| Acesso | User, Role, Permission, RolePermission, UserStore | Usuário tem 1 perfil; UserStore define as lojas que ele enxerga; Administrador ignora o escopo |
| Estrutura | Store, Position (cargo), CompanySettings | Vaga e candidato apontam para Store e Position |
| Vagas | Job | Status: rascunho, aberta, pausada, encerrada; `slug` público; prioridade |
| Candidatos | Candidate, Attachment, Tag, CandidateTag, CandidateNote | Telefone e WhatsApp normalizados em E.164, e-mail em minúsculas, ambos indexados para detectar duplicidade |
| Processo | CandidateJob, RecruitmentStage, StageHistory | `unique(candidateId, jobId)`; cada movimentação grava etapa anterior, nova, usuário, data e observação |
| Entrevistas | Interview, InterviewEvaluation | Vinculada ao CandidateJob; modalidade, link, status, reagendamento aponta para a anterior |
| Comunicação | Conversation, Message, MessageTemplate, WhatsAppIntegration, WebhookEvent | `waMessageId` e `eventKey` únicos garantem idempotência; `lastInboundAt` controla a janela de 24 h |
| LGPD | CandidateConsent | Finalidade, versão da política, data, origem, IP; revogação e descadastro |
| Rastreio | ActivityLog, Notification | Toda ação importante e todo alerta com usuário e data |

Trecho central do `schema.prisma` (tabelas de acesso, lojas e mensagens seguem o mesmo padrão):

```prisma
enum JobStatus { DRAFT OPEN PAUSED CLOSED }
enum ProcessStatus { ACTIVE HIRED REJECTED WITHDRAWN }
enum CandidateSource { ONLINE_FORM MANUAL REFERRAL WHATSAPP JOB_BOARD OTHER }
enum MessageStatus { QUEUED SENT DELIVERED READ FAILED RECEIVED }

model Candidate {
  id             String   @id @default(cuid())
  fullName       String
  phoneE164      String?
  whatsappE164   String?
  email          String?  // sempre em minúsculas
  city           String?
  state          String?  @db.Char(2)
  address        String?
  desiredPositionId String?
  desiredStoreId    String?
  source         CandidateSource
  experience     String?
  introduction   String?
  ownerId        String?  // responsável pelo acompanhamento
  inTalentPool   Boolean  @default(true)
  retentionUntil DateTime?
  anonymizedAt   DateTime?
  optedOutAt     DateTime? // pediu para não receber mensagens
  createdAt      DateTime @default(now())
  processes      CandidateJob[]
  consents       CandidateConsent[]
  attachments    Attachment[]
  @@index([phoneE164])
  @@index([whatsappE164])
  @@index([email])
  @@index([city, desiredPositionId])
}

model CandidateJob {
  id           String        @id @default(cuid())
  candidateId  String
  jobId        String
  stageId      String
  recruiterId  String?
  status       ProcessStatus @default(ACTIVE)
  source       CandidateSource
  appliedAt    DateTime      @default(now())
  lastMovedAt  DateTime      @default(now())
  hiredAt      DateTime?
  candidate    Candidate     @relation(fields: [candidateId], references: [id])
  job          Job           @relation(fields: [jobId], references: [id])
  stage        RecruitmentStage @relation(fields: [stageId], references: [id])
  history      StageHistory[]
  interviews   Interview[]
  @@unique([candidateId, jobId])
  @@index([stageId, lastMovedAt])   // alertas de parados
  @@index([recruiterId, status])
}

model StageHistory {
  id             String   @id @default(cuid())
  candidateJobId String
  fromStageId    String?
  toStageId      String
  movedById      String?  // nulo = sistema (ex.: inscrição online)
  note           String?
  movedAt        DateTime @default(now())
  @@index([candidateJobId, movedAt])
}

model Message {
  id             String        @id @default(cuid())
  conversationId String
  direction      String        // IN | OUT
  waMessageId    String?       @unique
  templateId     String?
  body           String?
  status         MessageStatus
  errorCode      String?
  attempts       Int           @default(0)
  sentById       String?
  createdAt      DateTime      @default(now())
  @@index([conversationId, createdAt])
}

model WebhookEvent {
  id          String    @id @default(cuid())
  eventKey    String    @unique  // id da mensagem ou do status
  payload     Json
  receivedAt  DateTime  @default(now())
  processedAt DateTime?
  error       String?
}

model WhatsAppIntegration {
  id               String   @id @default(cuid())
  appId            String
  wabaId           String
  phoneNumberId    String
  accessTokenEnc   String   // cifrado AES-256-GCM
  appSecretEnc     String
  verifyTokenHash  String
  status           String   // NOT_CONNECTED | CONNECTED | ERROR
  lastCheckedAt    DateTime?
}
```

Regras de integridade:

- Mover etapa = uma transação: atualiza `CandidateJob`, grava `StageHistory` e `ActivityLog`. Se uma falhar, nada é gravado.
- Duplicidade não bloqueia o cadastro: a tela mostra os possíveis duplicados e o usuário decide mesclar ou manter. No portal público, telefone ou e-mail já existentes reaproveitam o candidato e criam só um novo processo.
- Etapas do funil ficam em tabela (`RecruitmentStage`, com ordem e tipo final de sucesso/reprovação/desistência), editáveis em Configurações.
- Exclusão de candidato por LGPD anonimiza os dados pessoais e apaga o currículo, mas preserva contagens dos relatórios.

## 5. Plano de implementação

Sete etapas na ordem do briefing; cada uma termina com testes passando e sua revisão antes de começar a próxima.

**Etapa 1 concluída em 03/11/2026.** 89 testes automatizados passando (matriz perfil × ação, escopo por loja, usuários, login, indicadores) e percurso completo testado no navegador. Schema aplicado no projeto Supabase `nexo-rh`, com perfis, permissões e etapas do funil; o primeiro administrador ainda não foi criado. Pendência levada para a Etapa 2: índices em 16 chaves estrangeiras apontadas pelo Supabase.

1. **Fundação**
   - Repositório privado \`nexo-rh\`, projeto Next.js + TypeScript + Tailwind, Supabase local (CLI) e Inngest Dev Server para desenvolvimento, sem custo.
   - Schema Prisma completo e primeira migração; seed apenas com perfis, permissões, etapas do funil e o primeiro administrador.
   - Login, sessão, troca e recuperação de senha, bloqueio após tentativas falhas.
   - `authorize()` e `scopeFor()`, CRUD de usuários com atribuição de lojas, ActivityLog.
   - Layout com menu lateral preto, as 10 abas e telas vazias com estado "sem dados" (nenhum número inventado).
   - Aceite: teste automatizado da matriz perfil × ação; Gestor de Loja não acessa loja de fora nem pela URL da API.
2. **Gestão**
   - Lojas (página individual), cargos, vagas (criar, editar, pausar, encerrar, duplicar, excluir com confirmação).
   - Candidatos com upload de currículo privado, busca, detecção de duplicados, perfil completo.
   - Banco de talentos: filtros, etiquetas, observações, vincular a nova vaga, consentimento e prazo de retenção.
   - Aceite: currículo só abre para quem tem permissão, por link que expira.
3. **Recrutamento**
   - Kanban com arrastar e soltar, observação na movimentação, filtros por loja, vaga, recrutador e período.
   - StageHistory, alertas de candidatos parados (prazo configurável por etapa).
   - Entrevistas: calendário dia/semana/mês, agendar, reagendar, cancelar, avaliação estruturada.
   - Aceite: cada movimento aparece no histórico do candidato com usuário e horário.
4. **Comunicação**
   - Central de mensagens em 3 colunas, modelos editáveis, notificações internas.
   - Integração Meta Cloud API: verificação do webhook, recebimento, status de entrega, fila de envio com reenvio, regras de janela de 24 h, templates e descadastro.
   - Tela de Configurações → WhatsApp com status real ("Não conectado" sem credenciais).
   - Aceite: testes com payloads de exemplo da Meta; teste real com o número de teste da Meta assim que você fornecer as credenciais.
5. **Portal público**
   - Lista e detalhe de vagas abertas, formulário com consentimento, upload de PDF, página de sucesso.
   - Captcha, limite por IP/telefone, validação do arquivo, reaproveitamento de candidato existente, entrada automática em "Inscritos".
   - Aceite: inscrição aparece no funil e no dashboard em até 1 minuto.
6. **Inteligência**
   - Dashboard com os 5 KPIs, 8 gráficos e listas, filtros de período, loja e recrutador — todos calculados por consultas no banco.
   - Relatórios do item 13, exportação PDF e Excel respeitando o escopo do usuário.
   - Aceite: números do dashboard batem com contagem direta no banco em teste automatizado.
7. **Finalização**
   - Revisão de segurança (cabeçalhos, CSRF, uploads, permissões), responsividade, desempenho de consultas, acessibilidade.
   - Rotina de retenção LGPD, backup, documentação de implantação.
   - Deploy em homologação; produção só com sua autorização.

## 6. Credenciais e integrações externas

A integração com WhatsApp precisa de 6 valores da Meta e de uma URL pública com HTTPS; sem eles, o sistema funciona normalmente e mostra o WhatsApp como "Não conectado".

| Credencial | Onde obter | Onde fica no NEXO RH | Sensível |
| --- | --- | --- | --- |
| Meta App ID | Meta for Developers → seu app (tipo Business) | Configurações (visível) | Não |
| App Secret | App → Configurações → Básico | Variável de ambiente ou cifrado no banco | Sim — valida a assinatura dos webhooks |
| WhatsApp Business Account ID (WABA ID) | App → WhatsApp → Configuração da API | Configurações (visível) | Não |
| Phone Number ID | App → WhatsApp → Configuração da API, por número | Configurações (visível) | Não |
| Access Token permanente | Gerenciador de Negócios → Usuário do sistema com permissões `whatsapp_business_messaging` e `whatsapp_business_management` | Variável de ambiente ou cifrado no banco; tela mostra só o final | Sim |
| Verify Token | Criado por nós (texto aleatório longo) e colado no painel da Meta | Guardado só como hash | Sim |

Além das credenciais, a Meta exige:

- **Portfólio empresarial verificado** no Gerenciador de Negócios, para sair do limite de teste e ter nome de exibição aprovado.
- **Número dedicado** que não esteja em uso no app WhatsApp comum (ou migrado dele).
- **URL pública HTTPS** para o webhook, assinando o campo `messages` (traz mensagens recebidas e atualizações de status). Em desenvolvimento, um túnel temporário serve.
- **Templates aprovados** para toda mensagem iniciada pela empresa fora da janela de 24 h: convocação para entrevista, lembrete, aprovação, reprovação, informação de vaga. Aprovação costuma levar de minutos a horas.

Regras que o sistema vai aplicar automaticamente:

- Texto livre só dentro de 24 h desde a última mensagem do candidato; fora disso, o botão de envio só oferece templates.
- Envio bloqueado para quem não deu consentimento ou pediu descadastro (palavra "SAIR" ou equivalente registra `optedOutAt`).
- Cobrança da Meta é por mensagem entregue, conforme a categoria do template (marketing, utilidade, autenticação), em vigor desde julho de 2025 ([Meta — preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)). Fontes do mercado relatam que, desde 1º de outubro de 2026, respostas dentro da janela também passaram a ser cobradas ([Freshdesk](https://support.freshdesk.com/support/solutions/articles/50000011590-whatsapp-pricing-model)) — vale confirmar na sua conta. Mensagens de recrutamento devem ser cadastradas como **utilidade**, não marketing, para custo menor.

Outras integrações que dependem de contas externas:

| Serviço | Para quê | Custo | Quando criar |
| --- | --- | --- | --- |
| GitHub — repositório privado `nexo-rh` | Código-fonte | Gratuito | Início da Etapa 1, após sua aprovação |
| Supabase — projeto novo e exclusivo | PostgreSQL e Storage privado | Depende do plano da sua organização; mostro o custo exato antes de criar | Etapa 1 (homologação) ou Etapa 7; o desenvolvimento usa Supabase local |
| Inngest, pela integração da Vercel | Tarefas em segundo plano | Plano Free: 50 mil execuções/mês | Quando o app for publicado; em desenvolvimento usa o Dev Server local |
| Vercel — projeto novo | Hospedagem | O plano Hobby é para uso pessoal não comercial; um sistema da empresa em produção tende a exigir o plano Pro (pago) | Etapa 7, só com sua autorização |
| Cloudflare Turnstile | Captcha do portal público | Gratuito | Etapa 5 |
| E-mail transacional (ex.: Resend) | Recuperação de senha e alertas | Plano gratuito costuma bastar no início | Etapa 1 |

## 7. Decisões pendentes antes da Etapa 1

Arquitetura definida; a Etapa 1 começa só com sua aprovação deste planejamento. Os itens abaixo dela podem esperar a etapa em que forem usados.

- [x] **Repositório:** novo, privado, `nexo-rh`, independente do Central de Tráfego.
- [x] **Banco e storage:** projeto Supabase novo e exclusivo, PostgreSQL + Prisma.
- [x] **Tarefas em segundo plano:** Inngest integrado à Vercel.
- [ ] **Imagem de referência:** você vai reenviar; passa a ser referência visual obrigatória, sempre em preto e amarelo.
- [ ] **Aprovação deste planejamento técnico** — libera a Etapa 1.
- [ ] **Criação do repositório:** não tenho ferramenta para criar repositórios na sua conta GitHub. Você cria `nexo-rh` vazio e privado e eu o conecto, ou me indica outro caminho.
- [ ] **Projeto Supabase:** consulto o custo pelo conector e só crio após sua autorização explícita.
- [ ] **Dados iniciais:** lojas, cargos e usuários reais, ou cadastro manual pelo administrador após o primeiro login.
- [ ] **LGPD:** prazo de retenção do banco de talentos (sugestão: 24 meses sem atividade, com aviso antes de anonimizar) e política de privacidade aprovada pelo jurídico.
- [ ] **Alerta de candidato parado:** prazo padrão por etapa (sugestão: 3 dias úteis).
- [ ] **WhatsApp:** portfólio empresarial verificado e número dedicado — se ainda não existem, vale iniciar a verificação já, pois pode levar dias.
- [ ] **Plano da Vercel** para produção (Etapa 7).
