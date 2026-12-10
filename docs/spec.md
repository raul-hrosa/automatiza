# RHROSA Automation — Especificação Técnica do MVP

**Versão:** 2.2
**Status:** Pronto para iniciar o M1 (módulos, WhatsApp, medição de uso e marcos)
**Arquitetura:** Monorepo
**Canal de demonstração:** Simulador de WhatsApp no navegador, que substitui um número real
**Primeiro cenário:** Clínica fictícia com agendamento de consultas

> A versão anterior está em `spec-v1.md`. A seção 0 lista os problemas encontrados nela e onde cada um foi resolvido.

---

# 0. Revisão da v1: pontos falhos e correções

## 0.1 Críticos (bloqueavam a implementação ou a demo)

| # | Problema na v1 | Impacto | Correção na v2 | Seção |
|---|---|---|---|---|
| 1 | O simulador usava um endpoint síncrono que devolvia uma única resposta | As mensagens do atendente humano nunca chegavam ao simulador, o que quebrava a demo de transferência. O bot também não podia mandar várias mensagens seguidas | O simulador vira um canal como o WhatsApp: a entrada é assíncrona e a saída é entregue por polling | 4 |
| 2 | Não estava definido como o simulador, que é público, identifica o tenant sem confiar em `tenant_id` vindo do frontend | Contradição com a regra de segurança | Slug na URL cria uma sessão, e a sessão é um token assinado pelo backend | 4.4, 7.2 |
| 3 | O contato exigia telefone único, mas o simulador não tem telefone | Não havia como criar o contato | O simulador pede nome e telefone fictício, como o WhatsApp entrega o número de quem escreve | 4.4 |
| 4 | Horário de funcionamento, intervalo e mensagens não tinham entidade no banco | Era impossível calcular disponibilidade, e `/settings` não tinha onde gravar | Nova entidade `TenantSettings` | 3.2 |
| 5 | `Appointment` não tinha horário de término, e os serviços têm durações diferentes (30 e 40 min) | Não dava para detectar sobreposição | Campo `ends_at`, mais uma exclusion constraint no Postgres | 3.10 |
| 6 | "Impedir conflitos" ficava só na aplicação | Duas confirmações simultâneas criavam agendamento duplicado | Constraint no banco e revalidação na confirmação | 3.10, 5.6 |
| 7 | O passo entre horários, a antecedência mínima e o horizonte de dias não estavam definidos | Regra de disponibilidade ambígua | Parâmetros em `TenantSettings` e algoritmo descrito | 6 |

## 0.2 Inconsistências

| # | Problema na v1 | Correção na v2 |
|---|---|---|
| 8 | O exemplo oferecia 12/12/2026, um **sábado**, e a clínica funciona de segunda a sexta | Exemplo refeito com dias úteis |
| 9 | O exemplo de API usava texto livre ("Quero agendar uma consulta"), mas o fluxo era por menu numérico. "Identificar intenção" não estava definido | Entrada por botões ou listas, com número digitado e algumas palavras-chave como alternativas (5.4) |
| 10 | O estado `CUSTOMER_DATA` existia, mas não aparecia no exemplo | Pede só o nome, e só se ainda não tiver (5.3) |
| 11 | Datas e horários eram digitados à mão ("11/12/2026") | Viram listas de opções, e o texto digitado é só alternativa |
| 12 | Não havia comportamento para resposta inválida, abandono, comandos "menu" ou "sair", nem para depois de `COMPLETED` | Regras transversais (5.4, 5.5) |
| 13 | "Serviços disponíveis" aparecia em Configurações e também tinha CRUD próprio | Fica só no CRUD de serviços |
| 14 | A métrica "Atendimentos automatizados" não tinha definição | Fórmulas das métricas (7.8) |
| 15 | O estado `RUNNING` da execução não fazia sentido no processamento síncrono por mensagem | Estados revistos (3.12) |

## 0.3 Arquitetura e processo

| # | Problema na v1 | Correção na v2 |
|---|---|---|
| 16 | `definition` em JSONB sugeria um fluxo configurável sem editor | O fluxo fica em código. O JSONB guarda só textos e parâmetros (3.11) |
| 17 | Zod e class-validator ao mesmo tempo, mais `packages/types` separado | Só Zod, em `packages/contracts` (2.1) |
| 18 | Prisma na raiz do monorepo | Fica em `packages/database` (2.2) |
| 19 | O motor de fluxo não tinha estratégia de teste | Motor com lógica isolada, testável sem banco e sem HTTP (5.1) |
| 20 | Duas mensagens rápidas podiam disputar o estado do fluxo | Lock por conversa (5.6) |
| 21 | Nada garantia uma única conversa aberta por contato | Índice único parcial (3.8) |
| 22 | A ordem de fases deixava a demo só para a Fase 4 | Fatias verticais: a demo do bot fica pronta na Fase 3 (11) |
| 23 | Visitantes do simulador iam poluir o dashboard com dados de teste | Script e botão de reset da demo (10) |
| 24 | O webhook do WhatsApp reenvia mensagens, e não havia deduplicação | `external_id` único por canal (3.9) |

## 0.4 Revisão 2.1: multi-tenant e operação

| # | Lacuna na 2.0 | Correção na 2.1 | Seção |
|---|---|---|---|
| 25 | O banco permitia que um registro apontasse para dado de outro tenant (ex.: agendamento com serviço de outra empresa) | Chaves estrangeiras compostas com `tenant_id` | 3.0 |
| 26 | O filtro de tenant dependia de cada consulta lembrar do `where` | Extensão do Prisma que injeta o tenant automaticamente | 3.0, 9 |
| 27 | Seed e testes com um tenant só, então vazamentos nunca apareceriam | Segundo tenant de outro ramo (salão) | 10, 12 |
| 28 | O simulador de qualquer empresa ficava público para quem soubesse o slug | Simulador liga/desliga por tenant, com código de acesso opcional | 3.2, 7.2 |
| 29 | Usuário preso a um único tenant | Usuário global com vínculo a vários tenants (`TenantMembership`) | 3.3 |
| 30 | Ninguém operava a plataforma: empresas só nasciam pelo seed | Console de operação da RHROSA | 16 |
| 31 | O fluxo usava vocabulário de clínica fixo no texto | Vocabulário por tenant e modelos de ramo | 3.2, 16.5 |
| 32 | O painel não mostrava onde os clientes desistem | Eventos de etapa (`AutomationEvent`) e funil | 3.13, 7.8 |
| 33 | Limite de requisições só por IP, logs sem tenant | Limite por tenant e `tenant_id` em toda linha de log | 9 |

## 0.5 Revisão 2.2: módulos, WhatsApp e marcos

| # | Lacuna na 2.1 | Correção na 2.2 | Seção |
|---|---|---|---|
| 34 | Motor, banco e dashboard eram específicos de agendamento | Núcleo + módulos ligados por empresa; Agendamento e Perguntas frequentes no MVP | 3.15–3.17, 5.0, 5.8 |
| 35 | Indicadores fixos de agendamento no dashboard | Dashboard por widgets (kpi, funil, lista, série) e "Conversas com resultado" no núcleo | 3.16, 7.8 |
| 36 | Desde out/2026 a Meta cobra respostas acima de 1.000 por número/mês, e o bot não economizava balões | Regras de envio econômico | 5.9 |
| 37 | Sem como medir consumo nem cobrar excedente | Contagem de mensagens por empresa, categoria e mês, e plano da empresa | 3.18, 3.19 |
| 38 | WhatsApp real tratado como "futuro" | Requisito do primeiro cliente (M2), com Embedded Signup, status de entrega, janela de 24h e mídia | 4.5 |
| 39 | Escopo grande demais para um único marco | Três marcos: Demo, Primeiro cliente, Plataforma | 11 |
| 40 | Nada sobre hospedagem, backups, monitoramento e LGPD | Seção de produção e conformidade | 17 |

---

# 1. Objetivo do projeto

Desenvolver uma plataforma demonstrativa de automação de atendimento para apresentar a pequenas empresas como funciona um atendimento automatizado no WhatsApp, **sem precisar contratar um número de WhatsApp Business**.

O simulador substitui o WhatsApp como canal. Todo o resto é real: motor de fluxo, regras de negócio, agendamentos e painel. Quando houver um número contratado, basta implementar o adaptador do WhatsApp Cloud API. Nenhuma outra parte muda.

O MVP deverá permitir:

1. Conversar com o bot por uma interface semelhante ao WhatsApp.
2. Navegar por menus com botões e listas.
3. Consultar especialidades.
4. Consultar dias e horários disponíveis.
5. Agendar uma consulta com confirmação.
6. Registrar contatos, conversas e mensagens.
7. Acompanhar conversas e agendamentos em um painel administrativo.
8. Fazer um atendente humano assumir a conversa e depois devolvê-la ao bot.
9. Criar e acompanhar várias empresas por um console de operação da RHROSA.
10. Ligar por empresa os módulos que ela usa (no MVP: Agendamento e Perguntas frequentes).
11. Atender pelo WhatsApp real, com o número de cada empresa (marco M2).

### Fora do escopo do MVP

- Templates de mensagem e envio ativo (lembretes, confirmações, campanhas): ficam para o M3. No M2, o WhatsApp só responde dentro da janela de 24h.
- Módulos além de Agendamento e Perguntas frequentes (Pedidos, Orçamento, Pesquisa de satisfação ficam documentados como exemplos do contrato).
- Cobrança automática: o console mostra o valor a faturar, e a cobrança é feita fora do sistema.
- Cancelamento e reagendamento pelo bot (no MVP, só pelo painel).
- Agenda por profissional (no MVP, uma agenda única por clínica).
- Editor visual de fluxos.
- Cadastro self-service de empresas, cobrança e planos SaaS. No MVP, empresas são criadas pela equipe RHROSA no console de operação (seção 16).
- Integração com CRMs externos.
- Papéis granulares. No MVP existem só dois: admin da empresa e admin da plataforma.
- Envio de e-mail (convites e redefinição de senha geram um link para copiar).
- IA generativa.
- Filas assíncronas (Redis e BullMQ).

---

# 2. Arquitetura

## 2.1 Stack

| Camada | Tecnologia |
|---|---|
| Monorepo | PNPM Workspaces |
| Frontend | Next.js (App Router) |
| Backend | NestJS |
| Linguagem | TypeScript (strict) |
| Banco | PostgreSQL 16 |
| ORM | Prisma |
| UI | Tailwind CSS + shadcn/ui |
| Comunicação | REST |
| Validação | **Zod** (compartilhado via `packages/contracts`, no Nest via `nestjs-zod`) |
| Autenticação | JWT em cookie httpOnly (admin) e token de sessão (simulador) |
| Contexto do tenant | `nestjs-cls` (AsyncLocalStorage) |
| Datas e fuso | `date-fns` + `date-fns-tz` |
| Documentação da API | Swagger |
| Testes | Vitest (unitários e integração), Playwright (E2E) |

Redis e BullMQ ficam para quando houver processamento assíncrono real, como lembretes ou o volume do WhatsApp. No MVP, expirações são avaliadas no momento em que chega a próxima mensagem, sem jobs agendados.

## 2.2 Estrutura do monorepo

```text
rhrosa-automation/
├── apps/
│   ├── web/                              # Next.js
│   │   └── src/
│   │       ├── app/
│   │       │   ├── (admin)/
│   │       │   │   ├── dashboard/
│   │       │   │   ├── conversations/
│   │       │   │   ├── contacts/
│   │       │   │   ├── appointments/
│   │       │   │   ├── services/
│   │       │   │   └── settings/
│   │       │   ├── (platform)/platform/     # console de operação RHROSA
│   │       │   ├── simulator/[tenantSlug]/
│   │       │   └── login/
│   │       ├── components/
│   │       ├── services/                 # clientes da API
│   │       ├── hooks/
│   │       └── lib/
│   │
│   └── api/                              # NestJS
│       └── src/
│           ├── modules/
│           │   ├── auth/
│           │   ├── tenants/              # inclui settings
│           │   ├── contacts/
│           │   ├── conversations/
│           │   ├── messages/
│           │   ├── services/
│           │   ├── appointments/         # inclui availability
│           │   ├── channels/
│           │   │   ├── core/             # ChannelAdapter, Inbound/OutboundMessageService
│           │   │   ├── simulator/        # SimulatorChannel + endpoints públicos
│           │   │   └── whatsapp/         # (M2) WhatsAppCloudChannel + webhook
│           │   ├── features/             # módulos: scheduling/, faq/ (cada um implementa FeatureModule)
│           │   ├── usage/                # medição de mensagens e plano
│           │   ├── automation/
│           │   │   ├── engine/           # máquina de estados (sem I/O)
│           │   │   └── runner/           # carrega e salva a execução, aplica ações
│           │   ├── dashboard/
│           │   └── platform/             # console de operação: tenants, usuários, auditoria
│           ├── common/                   # guards, tenant context, filtros de erro
│           └── main.ts
│
├── packages/
│   ├── contracts/                        # schemas Zod + tipos inferidos (DTOs, enums, payloads)
│   ├── database/                         # schema.prisma, migrations, seed, client exportado
│   └── config/                           # tsconfig, eslint, prettier compartilhados
│
├── docker-compose.yml                    # postgres
├── pnpm-workspace.yaml
├── package.json
├── .env.example
└── README.md
```

## 2.3 Responsabilidades

| Pacote | Responsabilidade |
|---|---|
| `apps/web` | Painel administrativo e simulador. Só consome a API, sem regra de negócio. |
| `apps/api` | Regras de negócio, canais, motor de fluxo, agendamento. |
| `packages/contracts` | Única fonte de verdade para DTOs e payloads entre front e back. |
| `packages/database` | Schema, migrations (incluindo SQL manual para constraints), seed e reset da demo. |

---

# 3. Modelo de dados

Convenções:
- Toda entidade de empresa tem `tenant_id`.
- IDs são UUID.
- Datas são `timestamptz`, gravadas em UTC.
- O fuso de exibição é `Tenant.timezone`.

## 3.0 Integridade multi-tenant

O modelo é um banco compartilhado, com `tenant_id` em cada tabela da empresa. Três regras garantem o isolamento no próprio banco, sem depender da disciplina de quem escreve as consultas:

1. **Chaves estrangeiras compostas.** Toda tabela referenciada por outra declara `@@unique([id, tenantId])`, e as relações usam os dois campos. Assim, um agendamento não consegue apontar para um serviço de outra empresa, nem por bug.
   ```prisma
   model Service {
     id       String @id @default(uuid())
     tenantId String
     @@unique([id, tenantId])
   }
   model Appointment {
     serviceId String
     tenantId  String
     service   Service @relation(fields: [serviceId, tenantId], references: [id, tenantId])
   }
   ```
2. **Filtro automático.** O client do Prisma usado pelos módulos da empresa é estendido (`$extends`) para injetar o `tenantId` do contexto da requisição em toda leitura e escrita. Consulta sem tenant no contexto lança erro. Só o módulo `platform` usa um client sem essa extensão, e sempre informa o tenant de forma explícita.
3. **Índices começam por `tenant_id`.** Ex.: `(tenant_id, status, last_message_at)` em Conversation, `(tenant_id, scheduled_at)` em Appointment.

Row-Level Security do Postgres fica como segunda barreira opcional, antes de produção com clientes reais.

## 3.1 Tenant

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| name | VARCHAR | Nome da empresa |
| slug | VARCHAR UNIQUE | Usado na URL do simulador |
| business_type | ENUM | CLINIC / SALON / OTHER (modelo de ramo usado na criação) |
| timezone | VARCHAR | Ex.: `America/Sao_Paulo` |
| status | ENUM | ACTIVE / SUSPENDED / ARCHIVED (efeitos em 16.6) |
| created_at, updated_at | TIMESTAMPTZ | |

## 3.2 TenantSettings *(novo)*

Relação 1:1 com Tenant.

| Campo | Tipo | Descrição |
|---|---|---|
| tenant_id | UUID PK/FK | |
| business_hours | JSONB | Por dia da semana: abertura, fechamento e pausas |
| slot_interval_minutes | INTEGER | Passo entre horários oferecidos (padrão 30) |
| min_lead_minutes | INTEGER | Antecedência mínima para agendar (padrão 120) |
| booking_horizon_days | INTEGER | Até quantos dias à frente oferecer (padrão 14) |
| inactivity_timeout_minutes | INTEGER | Tempo para a execução do fluxo expirar (padrão 30) |
| messages | JSONB | Textos do bot: boas-vindas, transferência, sucesso, inválido etc. |
| vocabulary | JSONB | Termos do ramo usados nos textos do bot e do painel |
| simulator_enabled | BOOLEAN | Liga ou desliga o simulador público da empresa |
| simulator_access_code_hash | VARCHAR NULL | Se preenchido, o simulador pede um código de acesso |
| updated_at | TIMESTAMPTZ | |

Exemplo de `vocabulary` (clínica e salão):

```json
{ "customer": "paciente", "service": "especialidade", "services": "especialidades", "appointment": "consulta" }
{ "customer": "cliente",  "service": "serviço",       "services": "serviços",       "appointment": "horário" }
```

Exemplo de `business_hours`:

```json
{
  "mon": [{ "start": "08:00", "end": "12:00" }, { "start": "13:00", "end": "18:00" }],
  "tue": [{ "start": "08:00", "end": "12:00" }, { "start": "13:00", "end": "18:00" }],
  "wed": [{ "start": "08:00", "end": "12:00" }, { "start": "13:00", "end": "18:00" }],
  "thu": [{ "start": "08:00", "end": "12:00" }, { "start": "13:00", "end": "18:00" }],
  "fri": [{ "start": "08:00", "end": "12:00" }, { "start": "13:00", "end": "18:00" }],
  "sat": [],
  "sun": []
}
```

O intervalo de almoço é representado como dois blocos no mesmo dia. Isso é mais simples e mais geral do que um campo separado para pausas.

## 3.3 User, TenantMembership e Invite

O usuário é global. O acesso a cada empresa vem de um vínculo. Assim, um consultor da RHROSA ou o dono de duas unidades usa um único login.

**User**

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| name | VARCHAR | |
| email | VARCHAR UNIQUE | |
| password_hash | VARCHAR NULL | argon2id (nulo até aceitar o convite) |
| platform_role | ENUM NULL | `ADMIN` para a equipe RHROSA; nulo para os demais |
| last_login_at | TIMESTAMPTZ NULL | |
| created_at | TIMESTAMPTZ | |

**TenantMembership**

| Campo | Tipo | Descrição |
|---|---|---|
| user_id | UUID | |
| tenant_id | UUID | |
| role | ENUM | `ADMIN` (no MVP; `AGENT` reservado para depois) |
| created_at | TIMESTAMPTZ | |

Restrição: `PRIMARY KEY (user_id, tenant_id)`.

**Invite**

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| email | VARCHAR | |
| role | ENUM | Papel que o vínculo terá |
| token_hash | VARCHAR | Só o hash fica no banco; o link leva o token |
| purpose | ENUM | INVITE / PASSWORD_RESET |
| expires_at | TIMESTAMPTZ | 7 dias para convite, 1 hora para redefinição |
| used_at | TIMESTAMPTZ NULL | |
| created_by | UUID | |

## 3.4 ChannelAccount *(novo)*

Liga um tenant a um canal. É por ela que o backend descobre o tenant de uma mensagem recebida.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| channel_type | ENUM | SIMULATOR / WHATSAPP_CLOUD |
| external_id | VARCHAR | No simulador, o slug do tenant. No WhatsApp, o `phone_number_id` |
| active | BOOLEAN | |
| config | JSONB | No WhatsApp: `waba_id`, `phone_number_id`, número exibido e token de acesso criptografado (AES-256-GCM, chave fora do banco) |

Restrição: `UNIQUE (channel_type, external_id)`.

## 3.5 Contact

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| name | VARCHAR NULL | Nome informado pelo contato |
| phone | VARCHAR | Formato E.164 (ex.: `+5511999990001`) |
| email | VARCHAR NULL | |
| created_at, updated_at | TIMESTAMPTZ | |

Restrição: `UNIQUE (tenant_id, phone)`.

## 3.6 Service

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| name | VARCHAR(24) | O limite de 24 caracteres é o de um item de lista do WhatsApp |
| description | VARCHAR(72) | Também é o limite do WhatsApp |
| duration_minutes | INTEGER | |
| price | DECIMAL NULL | |
| active | BOOLEAN | |
| sort_order | INTEGER | Ordem de exibição no bot |

O bot exibe no máximo 10 serviços ativos, que é o limite de itens de uma lista do WhatsApp.

## 3.7 (removida)

A entidade antiga de configurações foi substituída por `TenantSettings` (3.2).

## 3.8 Conversation

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| contact_id | UUID | |
| channel_account_id | UUID | Canal por onde a conversa acontece |
| status | ENUM | OPEN / CLOSED |
| mode | ENUM | BOT / HUMAN |
| handed_off_at | TIMESTAMPTZ NULL | Primeira vez que foi para HUMAN (usado nas métricas) |
| assigned_user_id | UUID NULL | Atendente que assumiu |
| last_message_at | TIMESTAMPTZ | |
| last_inbound_at | TIMESTAMPTZ NULL | Última mensagem do contato (janela de 24h do WhatsApp) |
| closed_at | TIMESTAMPTZ NULL | |
| created_at, updated_at | TIMESTAMPTZ | |

Restrição: só pode haver uma conversa aberta por contato e canal. É um índice único parcial, criado com SQL na migration:

```sql
CREATE UNIQUE INDEX conversation_one_open
  ON "Conversation" (contact_id, channel_account_id)
  WHERE status = 'OPEN';
```

## 3.9 Message

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| conversation_id | UUID | |
| direction | ENUM | INBOUND / OUTBOUND |
| sender_type | ENUM | CONTACT / BOT / HUMAN / SYSTEM |
| sender_user_id | UUID NULL | Atendente, quando `sender_type = HUMAN` |
| message_type | ENUM | TEXT / BUTTONS / LIST / OPTION_REPLY |
| content | TEXT | Texto legível (para exibição e busca) |
| payload | JSONB NULL | Estrutura do conteúdo: botões, itens da lista ou ID da opção escolhida |
| external_id | VARCHAR NULL | ID da mensagem no canal |
| delivery_status | ENUM | PENDING / SENT / DELIVERED / READ / FAILED |
| billable_category | ENUM NULL | SERVICE / UTILITY / MARKETING / AUTHENTICATION (nulo no simulador) |
| created_at | TIMESTAMPTZ | |

Restrição: `UNIQUE (conversation_id, external_id)`. O WhatsApp reenvia webhooks, e essa restrição torna o processamento idempotente.

`SYSTEM` registra eventos como "Atendimento assumido por Ana" ou "Conversa encerrada".

## 3.10 Appointment

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| contact_id | UUID | |
| service_id | UUID | |
| conversation_id | UUID NULL | Conversa de origem (nulo se foi criado no painel) |
| source | ENUM | BOT / ADMIN |
| scheduled_at | TIMESTAMPTZ | Início |
| ends_at | TIMESTAMPTZ | Início + duração do serviço no momento da criação |
| status | ENUM | CONFIRMED / CANCELLED / COMPLETED / NO_SHOW |
| notes | TEXT NULL | |
| cancelled_at | TIMESTAMPTZ NULL | |
| created_at, updated_at | TIMESTAMPTZ | |

O status `PENDING` saiu: o bot só cria o agendamento depois que o contato confirma, então ele já nasce `CONFIRMED`.

A proteção contra conflito de horário fica no banco. É uma exclusion constraint criada com SQL na migration, porque o Prisma não suporta esse recurso:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Appointment" ADD CONSTRAINT appointment_no_overlap
  EXCLUDE USING gist (
    tenant_id WITH =,
    tstzrange(scheduled_at, ends_at, '[)') WITH &&
  ) WHERE (status <> 'CANCELLED');
```

Quando houver agenda por profissional, `tenant_id` é trocado por `resource_id` na constraint.

## 3.11 AutomationFlow

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| key | VARCHAR | Identifica a implementação em código (ex.: `clinic_booking_v1`) |
| name | VARCHAR | |
| active | BOOLEAN | Só um fluxo ativo por tenant no MVP |
| config | JSONB | Textos e parâmetros do fluxo |
| created_at, updated_at | TIMESTAMPTZ | |

**Decisão:** a lógica do fluxo, ou seja, estados e transições, fica em TypeScript. O banco guarda só a escolha do fluxo (`key`) e a personalização (`config`). Uma DSL em JSON só vale a pena junto com um editor visual, que está fora do escopo.

## 3.12 AutomationExecution

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| flow_id | UUID | |
| conversation_id | UUID | |
| current_step | VARCHAR | Estado atual (5.2) |
| context | JSONB | Dados coletados: serviço, data, horário, tentativas inválidas |
| status | ENUM | ACTIVE / COMPLETED / EXPIRED / CANCELLED / FAILED |
| expires_at | TIMESTAMPTZ | Atualizado a cada mensagem com `inactivity_timeout_minutes` |
| started_at, updated_at | TIMESTAMPTZ | |

Restrição: só uma execução `ACTIVE` por conversa (índice único parcial).

## 3.13 AutomationEvent *(novo)*

Registra cada mudança de etapa. É a base do funil e da taxa de abandono.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| execution_id | UUID | |
| conversation_id | UUID | |
| from_step | VARCHAR NULL | Nulo no início da execução |
| to_step | VARCHAR | |
| reason | ENUM | INPUT / GLOBAL_COMMAND / INVALID_LIMIT / CONFLICT / EXPIRED / HANDOFF / HANDBACK |
| created_at | TIMESTAMPTZ | |

Índice: `(tenant_id, to_step, created_at)`.

## 3.14 AuditLog *(novo)*

Registra ações administrativas, principalmente as da equipe RHROSA.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| actor_user_id | UUID | |
| tenant_id | UUID NULL | Empresa afetada (nulo para ações globais) |
| action | VARCHAR | Ex.: `tenant.created`, `tenant.suspended`, `user.invited`, `support.session_started`, `demo.reset` |
| metadata | JSONB | Detalhes (campos alterados, motivo) |
| via_support_session | BOOLEAN | Ação feita durante um acesso de suporte |
| ip | VARCHAR NULL | |
| created_at | TIMESTAMPTZ | |

A tabela só recebe inserções: a aplicação nunca altera nem apaga linhas.

## 3.15 TenantModule *(novo)*

Quais módulos cada empresa usa.

| Campo | Tipo | Descrição |
|---|---|---|
| tenant_id | UUID | |
| module_key | VARCHAR | `scheduling`, `faq` (futuros: `orders`, `quotes`, `survey`, `reminders`) |
| enabled | BOOLEAN | |
| config | JSONB | Configuração do módulo, validada pelo `settingsSchema` dele |
| sort_order | INTEGER | Ordem no menu do bot e no painel |
| updated_at | TIMESTAMPTZ | |

Restrição: `PRIMARY KEY (tenant_id, module_key)`. Ligar e desligar é feito pela operação (seção 16).

## 3.16 ConversationOutcome *(novo)*

O que cada conversa gerou. Permite um indicador comum a qualquer negócio ("Conversas com resultado").

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| conversation_id | UUID | |
| execution_id | UUID NULL | |
| module_key | VARCHAR | Módulo que registrou |
| type | VARCHAR | Ex.: `appointment.created`, `faq.answered`, `faq.unanswered` (futuros: `order.placed`, `quote.requested`, `survey.answered`) |
| ref_id | UUID NULL | Registro gerado (ex.: id do agendamento) |
| value_cents | INTEGER NULL | Valor, quando houver (ex.: pedido) |
| created_at | TIMESTAMPTZ | |

Índice: `(tenant_id, type, created_at)`.

## 3.17 FaqEntry *(novo, módulo Perguntas frequentes)*

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | |
| tenant_id | UUID | |
| title | VARCHAR(24) | Aparece como item de lista no WhatsApp |
| answer | TEXT | Até 1.024 caracteres (limite do corpo de mensagem interativa) |
| keywords | TEXT[] | Palavras que levam a esta resposta, comparadas sem acentos |
| source | ENUM | MANUAL / AUTO_SERVICES / AUTO_HOURS (respostas geradas a partir dos serviços e do horário) |
| active | BOOLEAN | |
| sort_order | INTEGER | |

## 3.18 UsageCounter *(novo)*

Consumo de mensagens por número, mês e categoria. Base para mostrar o custo e cobrar o excedente.

| Campo | Tipo | Descrição |
|---|---|---|
| tenant_id | UUID | |
| channel_account_id | UUID | |
| period | CHAR(7) | Mês, ex.: `2026-12`, no fuso da conta na Meta |
| category | ENUM | SERVICE / UTILITY / MARKETING / AUTHENTICATION |
| delivered_count | INTEGER | Mensagens entregues (a Meta cobra pelas entregues) |
| free_count | INTEGER | Quantas caíram na franquia gratuita da Meta |
| estimated_cost_cents | INTEGER | Estimativa pela tabela de preços configurada |
| updated_at | TIMESTAMPTZ | |

Restrição: `PRIMARY KEY (channel_account_id, period, category)`. Atualizado quando chega o status `delivered` do webhook. É uma estimativa: a fatura oficial é a da Meta, conferida mês a mês.

## 3.19 TenantPlan *(novo)*

| Campo | Tipo | Descrição |
|---|---|---|
| tenant_id | UUID PK | |
| plan | ENUM | ESSENTIAL / PROFESSIONAL / CUSTOM |
| monthly_price_cents | INTEGER | Mensalidade |
| setup_fee_cents | INTEGER | Implementação |
| included_messages | INTEGER | Mensagens do bot e do atendente incluídas por mês |
| overage_price_cents | INTEGER | Preço por mensagem acima da franquia |
| billing_cycle | ENUM | MONTHLY / ANNUAL |
| started_at | DATE | |

Sem cobrança automática no MVP: o console calcula o valor do mês (mensalidade + excedente) e a cobrança é feita fora. Valores iniciais sugeridos na seção 15.

---

# 4. Canais

## 4.1 Princípio

O simulador é um **canal**, exatamente como o WhatsApp será. O motor de fluxo, as regras de agendamento e o painel não sabem por qual canal a mensagem chegou.

Para isso, o simulador reproduz o modelo do WhatsApp Cloud API:
- **Entrada assíncrona:** o canal entrega a mensagem e recebe `202 Accepted`. A resposta do bot não vem nessa mesma requisição.
- **Saída independente:** o sistema envia mensagens chamando `channel.send()`. No simulador, isso grava a mensagem e o navegador a busca. No WhatsApp, será um `POST` para a Meta.

## 4.2 Contrato

```typescript
// packages/contracts
type InboundInput =
  | { kind: 'text'; text: string }
  | { kind: 'option'; optionId: string; title: string };

type OutboundContent =
  | { type: 'text'; text: string }
  | { type: 'buttons'; text: string; buttons: { id: string; title: string }[] } // máx. 3, título ≤ 20
  | { type: 'list'; text: string; buttonLabel: string;
      items: { id: string; title: string; description?: string }[] };         // máx. 10, título ≤ 24

// apps/api/modules/channels/core
interface ChannelAdapter {
  readonly type: ChannelType;
  send(conversation: ConversationRef, content: OutboundContent): Promise<SendResult>;
}
```

Os limites de botões e listas são os do WhatsApp. Eles são validados no schema Zod, então um fluxo que funciona no simulador funciona no WhatsApp.

## 4.3 Fluxo das mensagens

```text
ENTRADA
canal (simulador ou webhook do WhatsApp)
   │
   ▼
InboundMessageService.receive(channelAccount, from, input, externalId)
   1. Resolve o tenant pelo ChannelAccount
   2. Busca ou cria o Contact (tenant + telefone)
   3. Busca ou cria a Conversation OPEN
   4. Grava a Message INBOUND (ignora se external_id já existir)
   5. Atualiza last_message_at e last_inbound_at
   6. Se mode = BOT  → AutomationRunner.handle(conversation, input)
      Se mode = HUMAN → para aqui (o painel mostra a mensagem)

SAÍDA
AutomationRunner ou atendente no painel
   │
   ▼
OutboundMessageService.send(conversation, content, sender)
   1. Grava a Message OUTBOUND (delivery_status = PENDING)
   2. Chama channelAdapter.send()
   3. Atualiza delivery_status para SENT ou FAILED
```

O bot e o atendente humano usam o mesmo caminho de saída. É por isso que a mensagem do atendente chega ao simulador sem nenhum código especial.

## 4.4 SimulatorChannel

- **URL pública:** `/simulator/{tenantSlug}`.
- **Início da sessão:** o visitante informa o nome e um telefone fictício. Se deixar o telefone em branco, o sistema gera um `+55 11 9XXXX-XXXX` aleatório. Isso equivale ao WhatsApp entregar o número de quem escreve.
- **Token de sessão:** o backend devolve um token assinado (JWT com `aud: simulator`, validade de 24h) contendo `tenantId`, `contactId` e `channelAccountId`. O frontend nunca envia `tenant_id`.
- **Envio:** o simulador envia mensagens com `POST`. O `send()` do adaptador só confirma a gravação.
- **Recebimento:** o simulador faz polling a cada 1,5s com um cursor (`after=<id da última mensagem>`). SSE pode substituir o polling depois, sem mudar o contrato.
- **Indicador "digitando…":** aparece depois do envio, até chegar uma mensagem de saída ou passarem 5 segundos.
- **Interface:** botões e listas aparecem como componentes clicáveis, imitando o visual do WhatsApp. Um clique envia `{ kind: 'option', optionId }`.

## 4.5 WhatsAppCloudChannel (M2)

Entra no M2, para o primeiro cliente. Cada empresa usa o próprio número, na própria conta WhatsApp Business (WABA), conectada à RHROSA.

- **Conexão:** botão "Conectar WhatsApp" (Embedded Signup da Meta) na aba Canais do console e do painel da empresa. A empresa entra com a conta Meta, escolhe ou cria a WABA, verifica o número e autoriza o app da RHROSA. O backend grava o `ChannelAccount` com `waba_id`, `phone_number_id` e token criptografado.
- **Webhook:** um único endpoint para todas as empresas.
  - `GET` responde à verificação da Meta (`hub.challenge` com o verify token).
  - `POST` valida `X-Hub-Signature-256` com o app secret, responde 200 rápido e processa o conteúdo. O `phone_number_id` identifica o `ChannelAccount`, e daí o tenant.
  - Mensagens de texto e respostas de botão ou lista viram `InboundInput` e seguem para o mesmo `InboundMessageService` do simulador.
  - Status (`sent`, `delivered`, `read`, `failed`) atualizam `delivery_status`. O `delivered` incrementa o `UsageCounter`.
  - Idempotência pelo `wamid` em `external_id`.
- **Envio:** `POST /{phone_number_id}/messages`. Texto; botões (até 3, título até 20 caracteres); lista (até 10 itens, título até 24, descrição até 72); corpo até 1.024 caracteres.
- **Mídia recebida** (áudio, imagem, documento): grava a referência. Em modo BOT, responde com texto configurável ("Ainda não consigo ouvir áudios. Pode escrever ou escolher uma opção?"). Em modo HUMAN, o painel mostra a mídia, baixada pelo backend.
- **Janela de 24h:** o `OutboundMessageService` recusa texto livre se a última mensagem do contato tiver mais de 24h (`WINDOW_CLOSED`). O painel desabilita o campo de envio com aviso. Templates ficam para o M3.
- **Falhas:** erro temporário tenta de novo até 3 vezes com espera crescente; erro definitivo marca `FAILED` e aparece no console.
- **Qualidade do número:** a classificação de qualidade e o limite de mensagens do número são lidos da API e exibidos no console.
- **Custos (dez/2026, conferir a tabela oficial antes de precificar):**
  - Respostas dentro da janela (categoria *service*): 1.000 grátis por número por mês; depois, tarifa de utilidade, cerca de R$ 0,035 cada.
  - Templates de utilidade e autenticação: cerca de R$ 0,035; de marketing: cerca de R$ 0,32.
  - Mensagens recebidas não são cobradas.
- **Desenvolvimento:** número de teste gratuito do app de desenvolvedor da Meta (envia para até 5 números cadastrados) e um túnel HTTPS (`cloudflared` ou `ngrok`) para o webhook.
- **Na arquitetura:** nenhuma mudança no motor, nos módulos ou no painel.

---

# 5. Motor de automação

## 5.0 Núcleo e módulos

O motor tem um **núcleo**, igual para toda empresa, e **módulos**, ligados por empresa em `TenantModule`.

- **Núcleo:** MAIN_MENU, HUMAN_HANDOFF, comandos globais, resposta inválida, expiração e encerramento.
- **Módulo:** um subfluxo com estados próprios, mais o que ele precisa no painel e no dashboard. Implementa:

```typescript
interface FeatureModule {
  key: ModuleKey;                                  // 'scheduling' | 'faq' | ...
  menuEntry?(ctx: ModuleContext): MenuEntry;       // ausente: não aparece no menu (ex.: pesquisa)
  flow: SubFlow;                                   // estados com prefixo: 'scheduling.TIME_SELECTION'
  outcomes: OutcomeType[];                         // ex.: 'appointment.created'
  funnel?: { label: string; step: string }[];      // etapas do funil do módulo
  widgets: DashboardWidgetDef[];                   // kind: kpi | funnel | list | timeseries
  adminPages: { path: string; label: string }[];   // itens do menu do painel
  settingsSchema: ZodSchema;                       // valida TenantModule.config
}
```

Regras:
- **Menu principal:** entradas dos módulos ligados, em `sort_order`, mais "Falar com atendente". Até 3 opções viram botões; mais que isso, uma lista.
- **Estados:** `AutomationExecution.current_step` guarda o nome completo, com prefixo do módulo.
- **Fim do subfluxo:** o módulo devolve a conversa ao menu ou a encerra.
- **Resultados:** cada módulo grava `ConversationOutcome` quando gera algo (agendamento criado, dúvida respondida).
- **Módulo desligado com execução em andamento:** na próxima mensagem, a execução volta ao MAIN_MENU com o aviso "Essa opção não está mais disponível".
- **No MVP:** `scheduling` (seções 5.2 a 5.7 e 6) e `faq` (5.8). Pedidos, Orçamento e Pesquisa de satisfação são exemplos futuros do mesmo contrato.

Os estados das seções 5.2 a 5.7 pertencem ao módulo `scheduling`, exceto MAIN_MENU e HUMAN_HANDOFF, que são do núcleo.

## 5.1 Estrutura

O motor tem duas partes:

- **`engine`:** recebe o estado e a entrada e devolve o novo estado, as respostas e as ações. Não acessa banco nem HTTP. Os dados de que precisa, como serviços e horários, vêm por interfaces injetadas, então os testes usam implementações falsas.
- **`runner`:** carrega a execução com lock, chama o engine, aplica as ações (criar agendamento, mudar para HUMAN) dentro de uma transação e envia as respostas pelo `OutboundMessageService`. Cada mudança de etapa grava um `AutomationEvent` (3.13) na mesma transação.

Os textos do bot usam os termos de `TenantSettings.vocabulary`. Por exemplo, "Qual {service} você deseja?" vira "Qual especialidade você deseja?" na clínica e "Qual serviço você deseja?" no salão.

```typescript
interface FlowEngine {
  step(args: {
    state: FlowState;
    context: FlowContext;
    input: InboundInput;
    now: Date;
    deps: { catalog: CatalogPort; availability: AvailabilityPort };
  }): Promise<{
    nextState: FlowState;
    context: FlowContext;
    replies: OutboundContent[];
    actions: FlowAction[];   // ex.: { type: 'CREATE_APPOINTMENT', ... } | { type: 'HANDOFF' } | { type: 'CLOSE' }
  }>;
}
```

## 5.2 Estados

| Estado | O que o bot envia | Entradas aceitas |
|---|---|---|
| MAIN_MENU | Boas-vindas + entradas dos módulos ligados + Falar com atendente. Na clínica: **botões** Agendar consulta / Tirar dúvidas / Falar com atendente | Botão, número ou palavras-chave |
| SERVICE_INFO | *Movido na v2.2:* a lista de especialidades vira uma resposta gerada automaticamente no módulo Perguntas frequentes (5.8) | — |
| SERVICE_SELECTION | **Lista** de especialidades ativas (até 10) | Item da lista, número ou nome |
| DATE_SELECTION | **Lista** dos próximos dias com vaga (até 10, dentro do horizonte) | Item da lista ou número |
| TIME_SELECTION | **Lista** de horários livres no dia (até 10; mais opções com "Ver mais horários") | Item da lista ou número |
| CUSTOMER_NAME | "Qual o nome do paciente?" (pulado se o contato já tem nome) | Texto de 2 a 80 caracteres |
| CONFIRMATION | Resumo + **botões**: Confirmar / Trocar horário / Cancelar | Botão, "sim" ou "não" |
| COMPLETED | Mensagem de sucesso + botões: Menu / Encerrar | Botão |
| HUMAN_HANDOFF | Mensagem de transferência (a conversa passa para HUMAN) | (o bot para de responder) |

## 5.3 Diagrama

```text
                   ┌─────────────── comandos globais ───────────────┐
                   │ "menu" → MAIN_MENU · "atendente" → HUMAN_HANDOFF│
                   │ "sair" → encerra a conversa                     │
                   └────────────────────────────────────────────────┘
MAIN_MENU
  ├─ Agendar ──────► SERVICE_SELECTION ─► DATE_SELECTION ─► TIME_SELECTION
  │                                                              │
  │                     ┌────────────────────────────────────────┘
  │                     ▼
  │               CUSTOMER_NAME (se o contato não tem nome)
  │                     │
  │                     ▼
  │               CONFIRMATION
  │                 ├─ Confirmar ─► revalida + cria o agendamento ─┬─ ok ──────► COMPLETED
  │                 │                                              └─ conflito ─► TIME_SELECTION
  │                 │                                                 ("esse horário acabou de ser preenchido")
  │                 ├─ Trocar horário ─► DATE_SELECTION
  │                 └─ Cancelar ─► MAIN_MENU
  │
  ├─ Especialidades ─► SERVICE_INFO ─┬─ Agendar ─► SERVICE_SELECTION
  │                                  └─ Menu ────► MAIN_MENU
  │
  └─ Atendente ─► HUMAN_HANDOFF (mode = HUMAN)
```

> Na v2.2, o ramo "Especialidades" do diagrama passa a ser o módulo Perguntas frequentes (5.8), e o menu mostra "Tirar dúvidas".

## 5.4 Interpretação da entrada

A ordem de tentativa é:

1. **ID de opção:** clique em botão ou item de lista.
2. **Número:** "2" corresponde ao segundo item da última lista enviada. Por isso as opções da última lista ficam guardadas em `context.lastOptions`.
3. **Comando global:** "menu", "início", "sair", "atendente", "humano".
4. **Palavras-chave do estado:** em MAIN_MENU, "agendar" ou "marcar" leva ao agendamento, e qualquer palavra-chave cadastrada na FAQ responde direto com a pergunta correspondente (5.8). Em SERVICE_SELECTION, o nome do serviço é comparado sem acentos nem maiúsculas.
5. **Nada reconhecido:** conta como resposta inválida (5.5).

## 5.5 Regras transversais

- **Resposta inválida:** o bot repete a pergunta com "Não entendi, escolha uma das opções abaixo". Na **terceira** resposta inválida seguida, oferece o botão "Falar com atendente".
- **Inatividade:** se a mensagem chegar depois de `expires_at`, a execução é marcada `EXPIRED` e uma nova começa em MAIN_MENU.
- **Depois de COMPLETED:** "Menu" inicia uma nova execução. "Encerrar" fecha a conversa.
- **Conversa encerrada:** uma nova mensagem do mesmo contato abre uma **nova** conversa, com uma nova execução.
- **Volta ao bot:** quando o admin devolve a conversa ao bot, a execução anterior é cancelada, uma nova começa em MAIN_MENU e o bot envia "Voltei! Como posso ajudar?" com o menu.
- **Erro inesperado:** a execução fica `FAILED`, o bot envia "Tivemos um problema, vou chamar um atendente" e a conversa passa para HUMAN.

## 5.6 Concorrência

- **Uma mensagem por vez por conversa:** o processamento acontece numa transação que trava a execução (`SELECT ... FOR UPDATE`). Duas mensagens rápidas são processadas uma de cada vez.
- **Confirmação:** o runner revalida o horário e cria o agendamento na mesma transação. Se a exclusion constraint rejeitar a gravação (`23P01`), o engine recebe o erro e volta para TIME_SELECTION com uma lista atualizada.

## 5.7 Exemplo de interação

Hoje é 10/12/2026, uma quinta-feira.

> **Bot:** Olá! Seja bem-vindo à Clínica Saúde. Como posso ajudar?
> `[Agendar consulta]` `[Tirar dúvidas]` `[Falar com atendente]`

> **Cliente:** *(clica em Agendar consulta)*

> **Bot:** Qual especialidade você deseja? `[Ver especialidades ▾]`
> 1. Clínica geral (30 min)
> 2. Dermatologia (40 min)
> 3. Cardiologia (40 min)

> **Cliente:** 2

> **Bot:** Dias com horários disponíveis para Dermatologia: `[Ver dias ▾]`
> 1. Sex, 11/12
> 2. Seg, 14/12
> 3. Ter, 15/12
> …

> **Cliente:** *(escolhe Sex, 11/12)*

> **Bot:** Horários disponíveis em sex, 11/12: `[Ver horários ▾]`
> 09:00 · 10:30 · 14:00 · 15:30 …

> **Cliente:** *(escolhe 10:30)*

> **Bot:** Qual o nome do paciente?

> **Cliente:** Maria Souza

> **Bot:** Confirma o agendamento?
> **Dermatologia**, sexta-feira 11/12/2026 às 10:30, em nome de Maria Souza.
> `[Confirmar]` `[Trocar horário]` `[Cancelar]`

> **Cliente:** *(clica em Confirmar)*

> **Bot:** Agendamento confirmado! ✅ Te esperamos na sexta, 11/12, às 10:30.
> `[Menu]` `[Encerrar]`

## 5.8 Módulo Perguntas frequentes

| Estado | O que o bot envia | Entradas aceitas |
|---|---|---|
| faq.TOPIC_LIST | **Lista** com até 9 perguntas ativas + "Outra dúvida" | Item, número ou texto |
| faq.ANSWER | A resposta + **botões** Outra dúvida / Menu | Botão |
| faq.FREE_TEXT | "Escreva sua dúvida" | Texto livre |

- **Texto livre:** comparado com `keywords` sem acentos nem maiúsculas. Se encontrar, responde e grava `faq.answered`. Se não, grava `faq.unanswered` e oferece os botões Falar com atendente / Menu.
- **Atalho pelo menu:** no MAIN_MENU, um texto que bate com palavra-chave da FAQ responde direto. Assim, "qual o endereço?" deixa de ser resposta inválida.
- **Respostas automáticas:** "Especialidades e valores" (a partir dos serviços ativos) e "Horário de funcionamento" (a partir de `business_hours`). Cada uma pode ser desligada.
- **Painel:** página "Perguntas frequentes" com título (até 24 caracteres), resposta, palavras-chave, ativa e ordem.
- **Dashboard:** dúvidas respondidas, sem resposta (foram para humano) e perguntas mais feitas.

## 5.9 Envio econômico de mensagens

Desde outubro de 2026, cada balão enviado acima de 1.000 por número no mês tem custo (4.5). Regras para o motor e o runner:

1. Cada entrada do contato gera no máximo uma resposta do bot, salvo quando o conteúdo não cabe num balão.
2. Texto e opções vão no mesmo balão interativo (corpo de até 1.024 caracteres), nunca um texto seguido de outro balão com botões.
3. O runner junta textos consecutivos ao próximo balão interativo, se couberem.
4. Nada de balões só de cortesia ("Ok!", "Um momento").
5. Meta: agendamento completo com no máximo 7 balões do bot (o exemplo 5.7 usa 7).

O console mostra "mensagens por conversa" de cada empresa, para encontrar fluxos que gastam demais.

---

# 6. Disponibilidade

Entrada: `serviceId`, `date` (data local do tenant). Saída: lista de horários de início, no horário local.

1. **Dia sem expediente:** se `business_hours[dia]` estiver vazio, retorna lista vazia.
2. **Candidatos:** para cada bloco do dia, gera inícios a partir de `start`, de `slot_interval_minutes` em `slot_interval_minutes`, desde que `início + duração ≤ fim do bloco`. Assim, uma consulta não atravessa o almoço.
3. **Conversão:** converte cada candidato para UTC usando `Tenant.timezone`.
4. **Antecedência:** descarta inícios antes de `now + min_lead_minutes`.
5. **Ocupados:** descarta candidatos cujo intervalo `[início, início + duração)` se sobreponha a um agendamento não cancelado.
6. **Datas:** a lista de dias percorre de hoje até `booking_horizon_days`, mantendo apenas dias com pelo menos um horário, até no máximo 10 dias.

A disponibilidade é calculada sob demanda, sem tabela de slots. A garantia final contra conflito é a constraint do banco (3.10).

---

# 7. API REST

Prefixo: `/api/v1`. Erros seguem um formato único: `{ error: { code, message, details? } }`.

## 7.1 Autenticação (admin)

| Método | Endpoint | Descrição |
|---|---|---|
| POST | /auth/login | Devolve o JWT em cookie httpOnly |
| POST | /auth/logout | Remove o cookie |
| GET | /auth/me | Usuário, tenant ativo, lista de vínculos e `platform_role` |
| POST | /auth/switch-tenant | `{ tenantId }` → novo token, se o usuário tiver vínculo com essa empresa |
| GET | /auth/invites/:token | Dados públicos do convite (empresa, e-mail) |
| POST | /auth/invites/:token/accept | `{ name, password }` → cria ou completa o usuário e o vínculo |

Regras do token:
- Com um único vínculo, o login já entra na empresa. Com vários, o frontend mostra a escolha e chama `/auth/switch-tenant`.
- Todas as rotas das seções 7.3 a 7.8 exigem um token com tenant ativo. O tenant vem **sempre** do token, e o vínculo é revalidado a cada requisição (remover alguém tem efeito imediato).
- Login de empresa `SUSPENDED` ou `ARCHIVED` é recusado com `403 TENANT_SUSPENDED`.
- As rotas `/platform/*` (7.9) exigem `platform_role = ADMIN` e não usam tenant ativo.

## 7.2 Simulador (público, com token de sessão)

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /simulator/:tenantSlug | Dados públicos: nome da clínica e status |
| POST | /simulator/:tenantSlug/sessions | `{ name, phone?, accessCode? }` → `{ sessionToken, conversationId }` |
| POST | /simulator/session/messages | `InboundInput` → `202 { messageId }` |
| GET | /simulator/session/messages?after=:id | Mensagens da conversa depois do cursor |
| POST | /simulator/session/restart | Encerra a conversa atual e abre outra |

Proteções:
- Tenant fora de `ACTIVE` ou com `simulator_enabled = false` responde 404, sem revelar se o slug existe.
- Se houver código de acesso, a sessão só é criada com o código correto.
- Rate limit por IP (30 mensagens por minuto, 10 sessões por hora) e por tenant (600 mensagens por minuto).
- O token de sessão dá acesso somente à própria conversa.

## 7.3 Conversas e mensagens

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /conversations?status=&mode=&cursor= | Lista paginada |
| GET | /conversations/:id | Detalhes, contato e execução atual |
| GET | /conversations/:id/messages?after= | Histórico (o painel também usa polling) |
| POST | /conversations/:id/messages | Atendente envia texto. **Se `mode = BOT`, muda para HUMAN automaticamente** |
| PATCH | /conversations/:id/mode | `{ mode }`. HUMAN assume, BOT devolve (5.5) |
| PATCH | /conversations/:id/close | Encerra e cancela a execução |

Mudar o modo ou encerrar grava uma mensagem `SYSTEM`.

## 7.4 Contatos

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /contacts?search= | Lista |
| GET | /contacts/:id | Detalhes, conversas e agendamentos |
| PATCH | /contacts/:id | Atualiza nome e e-mail |

A rota `POST /contacts` saiu: contatos nascem pelo canal.

## 7.5 Serviços

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /services | Lista |
| POST | /services | Cria |
| PATCH | /services/:id | Atualiza (inclui ativar e desativar) |

## 7.6 Agendamentos

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /appointments?from=&to=&status= | Lista por período |
| GET | /appointments/:id | Detalhes |
| POST | /appointments | Criação manual (`source = ADMIN`) |
| PATCH | /appointments/:id | Atualiza status e observações |
| PATCH | /appointments/:id/cancel | Cancela |
| GET | /appointments/availability?serviceId=&date= | Horários livres (seção 6) |
| GET | /appointments/available-dates?serviceId= | Dias com vaga |

Conflito de horário devolve `409 SLOT_UNAVAILABLE`.

## 7.7 Configurações e automação

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /settings | Tenant + TenantSettings |
| PATCH | /settings | Atualiza nome, horários, parâmetros e mensagens |
| GET | /automation/executions?conversationId= | Execuções (depuração) |
| GET | /modules | Módulos da empresa e se estão ligados (só leitura; ligar e desligar é pela operação) |
| GET | /faq | Perguntas frequentes |
| POST | /faq | Cria pergunta |
| PATCH | /faq/:id | Atualiza, ativa ou desativa |
| DELETE | /faq/:id | Remove |
| GET | /usage?period=2026-12 | Consumo de mensagens do mês e franquia do plano |
| POST | /demo/reset | Restaura os dados de demonstração (seção 10) |

`/automation/flows` saiu do MVP: com um único fluxo em código, os textos são editados em `/settings`.

## 7.8 Dashboard

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /dashboard/overview?period=30d | Indicadores |
| GET | /dashboard/recent-conversations | Últimas 10 conversas |
| GET | /dashboard/upcoming-appointments | Próximos 10 agendamentos |
| GET | /dashboard/funnel?period=30d | Funil de agendamento por etapa |
| GET | /dashboard/widgets?period=30d | Widgets do núcleo e dos módulos ligados |

Definição das métricas, todas no período escolhido:

| Métrica | Fórmula |
|---|---|
| Conversas | Conversas criadas no período |
| Conversas abertas | `status = OPEN` (agora) |
| Aguardando humano | `status = OPEN AND mode = HUMAN` (agora) |
| Taxa de automação | Conversas encerradas com `handed_off_at IS NULL` ÷ conversas encerradas |
| Agendamentos pelo bot | Agendamentos com `source = BOT` criados no período |
| Agendamentos futuros | `scheduled_at > now AND status = CONFIRMED` |
| Funil, por etapa | Execuções iniciadas no período que chegaram a cada etapa: iniciaram → escolheram serviço (chegaram a DATE_SELECTION) → escolheram dia (TIME_SELECTION) → escolheram horário (CUSTOMER_NAME ou CONFIRMATION) → confirmaram (COMPLETED) |
| Abandono, por etapa | Execuções `EXPIRED` ou `CANCELLED` agrupadas pela última etapa alcançada |
| Tempo até agendar | Mediana entre o início da execução e o evento COMPLETED |

### Dashboard por widgets

O dashboard não tem telas fixas por módulo. `GET /dashboard/widgets` devolve uma lista ordenada: primeiro o núcleo (conversas, abertas, aguardando humano, taxa de automação e conversas com resultado), depois os widgets de cada módulo ligado.

- Cada widget tem `kind` (kpi, funnel, list ou timeseries), título e dados. O frontend só sabe desenhar esses quatro tipos, então um módulo novo não exige tela nova no dashboard.
- As métricas de agendamento e o funil acima passam a ser widgets do módulo `scheduling`.
- "Conversas com resultado": conversas com pelo menos um `ConversationOutcome` no período, divididas por tipo.

## 7.9 Plataforma (console de operação)

Todas exigem `platform_role = ADMIN`. São as únicas rotas que recebem o id do tenant na URL, porque o operador trabalha com várias empresas. Toda escrita gera um `AuditLog`.

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /platform/overview | Totais da plataforma e empresas que precisam de atenção |
| GET | /platform/templates | Modelos de ramo disponíveis (16.5) |
| GET | /platform/tenants?search=&status= | Lista com métricas de uso |
| POST | /platform/tenants | Cria a empresa a partir de um modelo e gera o convite do primeiro admin |
| GET | /platform/tenants/:id | Detalhes, métricas e canais |
| PATCH | /platform/tenants/:id | Nome, slug e status (ativar, suspender, arquivar) |
| GET | /platform/tenants/:id/settings | Configurações da empresa |
| PATCH | /platform/tenants/:id/settings | Edita as configurações, incluindo o simulador |
| GET | /platform/tenants/:id/members | Usuários e convites pendentes |
| POST | /platform/tenants/:id/invites | `{ email, role }` → link de convite |
| DELETE | /platform/tenants/:id/members/:userId | Remove o vínculo |
| POST | /platform/users/:id/password-reset | Gera link de redefinição de senha |
| POST | /platform/tenants/:id/demo-reset | Restaura os dados de demonstração da empresa |
| POST | /platform/tenants/:id/support-session | `{ reason }` → token de suporte para o painel da empresa (16.4) |
| GET | /platform/audit?tenantId=&action= | Trilha de auditoria |
| GET | /platform/tenants/:id/modules | Módulos e configuração |
| PATCH | /platform/tenants/:id/modules/:key | Liga, desliga ou configura um módulo |
| GET | /platform/tenants/:id/usage?period= | Consumo por categoria, franquia, excedente e valor a faturar |
| PATCH | /platform/tenants/:id/plan | Plano, preços e franquia |

## 7.10 Canais

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /channels/whatsapp/webhook | Verificação da Meta |
| POST | /channels/whatsapp/webhook | Mensagens e status de todas as empresas (assinatura obrigatória) |
| POST | /channels/whatsapp/connect | Conclusão do Embedded Signup: grava o `ChannelAccount` (autenticado, tenant do token ou da operação) |

---

# 8. Frontend

## 8.1 Painel administrativo

**Layout:** barra lateral com Dashboard, Conversas, Contatos e Configurações, mais as páginas dos módulos ligados: Agendamentos e Serviços (Agendamento), Perguntas frequentes (Perguntas frequentes).

**Dashboard:** cartões com as métricas da seção 7.8, funil do agendamento com a etapa de maior perda destacada, últimas conversas e próximos agendamentos. A barra lateral mostra em Conversas um selo com o número de conversas aguardando humano, visível em qualquer tela.

**Troca de empresa:** se o usuário tiver mais de um vínculo, o topo do painel mostra o nome da empresa ativa com um seletor.

**Conversas**, em três colunas:
1. **Lista:** filtros Todas / Bot / Aguardando humano / Encerradas, e destaque para as conversas em HUMAN.
2. **Mensagens:** mostra botões e listas enviados pelo bot de forma legível, e mensagens SYSTEM centralizadas.
3. **Contato:** dados do contato, estado atual do fluxo e agendamentos.

O campo de envio fica habilitado sempre. Se a conversa estiver em BOT, aparece o aviso "Enviar vai assumir o atendimento". Os botões disponíveis são Assumir, Devolver ao bot e Encerrar. A tela atualiza por polling a cada 3s. No WhatsApp (M2), fora da janela de 24h o campo fica desabilitado com o aviso "Sem mensagem do contato há mais de 24h: só é possível enviar template".

**Agendamentos:** lista por dia com filtros de período e status, e ações para cancelar e marcar como realizado ou não compareceu. A visão de calendário é opcional, se sobrar tempo.

**Serviços:** CRUD simples.

**Configurações:**
- Nome da clínica.
- Horários por dia da semana.
- Parâmetros de agenda.
- Textos do bot.
- Botão "Restaurar dados de demonstração".

## 8.2 Simulador

**Rota:** `/simulator/[tenantSlug]`.

- **Tela inicial:** nome e telefone (opcional), mais o botão "Iniciar conversa".
- **Visual:** semelhante ao WhatsApp, com cabeçalho mostrando nome e avatar da clínica, balões, horário e o indicador "digitando…".
- **Interativos:** botões e listas clicáveis, com campo de texto livre sempre disponível.
- **Reinício:** botão "Reiniciar conversa".
- **Persistência:** o token de sessão fica em `sessionStorage`, então recarregar a página mantém a conversa.
- **Modo apresentação (opcional):** simulador e painel lado a lado na mesma tela, útil em demos comerciais.
- **Código de acesso:** se a empresa exigir, a tela inicial pede o código antes de começar.

## 8.3 Console de operação

Rota: `/platform`, com layout próprio e identidade RHROSA, para não ser confundido com o painel de uma empresa. Telas detalhadas na seção 16.3.

---

# 9. Regras de negócio

1. Contato, conversa, mensagem, agendamento e execução pertencem a um tenant.
2. Há no máximo uma conversa aberta por contato e canal.
3. Conversa em HUMAN não recebe resposta automática.
4. Quando o atendente envia mensagem numa conversa em BOT, ela passa para HUMAN.
5. O estado do fluxo fica no banco e sobrevive a reinícios do servidor.
6. O agendamento só é criado depois da confirmação explícita, com revalidação na mesma transação.
7. Dois agendamentos não cancelados nunca se sobrepõem. Isso é garantido pelo banco.
8. Conversa encerrada não continua o fluxo, e uma nova mensagem abre uma nova conversa.
9. A execução expira após o tempo de inatividade configurado.
10. O usuário administrativo só acessa dados do próprio tenant.
11. Datas ficam em UTC e são exibidas e interpretadas no fuso do tenant.
12. Mensagens recebidas com `external_id` repetido são ignoradas.
13. Empresa suspensa não atende: login, simulador e canais ficam bloqueados, e os dados são preservados.
14. Toda ação da equipe RHROSA dentro de uma empresa fica registrada na auditoria, com o motivo.
15. Um registro nunca referencia registro de outro tenant. Isso é garantido pelas chaves compostas.
16. O menu do bot e o painel só mostram módulos ligados. Desligar um módulo não apaga os dados dele.
17. Fora da janela de 24h do WhatsApp, só templates podem ser enviados (M3); texto livre é recusado.
18. Toda mensagem entregue pelo WhatsApp é contada no consumo da empresa, por categoria.

## Segurança e privacidade

- Usar apenas dados fictícios. O simulador mostra o aviso "Ambiente de demonstração, não informe dados reais".
- Senhas com argon2id.
- JWT do admin em cookie httpOnly, `SameSite=Lax`, com `Secure` em produção.
- Token do simulador com `aud` e segredo próprios, sem acesso a rotas administrativas.
- Tenant aplicado em toda consulta pela extensão do Prisma, e garantido nas relações pelas chaves compostas (3.0). Teste automatizado de isolamento entre os dois tenants do seed.
- Admin da plataforma criado apenas por linha de comando (`pnpm platform:create-admin`), nunca por tela. MFA para esses usuários antes de produção.
- Logs estruturados com `tenant_id`, `user_id` e `request_id` em toda linha.
- Rate limit nas rotas públicas.
- Nenhuma credencial no frontend. Segredos apenas em `.env`.

---

# 10. Dados de demonstração

O seed (`packages/database/seed.ts`) cria:

- **Tenant:** Clínica Saúde, slug `clinica-saude`, fuso `America/Sao_Paulo`.
- **TenantSettings:** segunda a sexta, 08:00–12:00 e 13:00–18:00, passo de 30 min, antecedência de 2h, horizonte de 14 dias, inatividade de 30 min.
- **ChannelAccount:** SIMULATOR, `external_id = clinica-saude`.
- **Serviços:** Clínica geral (30 min), Dermatologia (40 min), Cardiologia (40 min).
- **Usuário:** Administrador, `admin@demo.local`, com senha vinda de `SEED_ADMIN_PASSWORD` no `.env`.

Segundo tenant, para testes de isolamento e para mostrar outro ramo:

- **Tenant:** Studio Bella (salão), slug `studio-bella`, `business_type = SALON`.
- **Horário:** terça a sábado, 09:00–19:00, sem pausa.
- **Serviços:** Corte (45 min), Escova (40 min), Manicure (50 min).
- **Vocabulário:** cliente, serviço, horário.
- **Usuário:** `admin@bella.local`, mais um histórico menor de contatos e agendamentos.

Equipe RHROSA:

- **Usuário:** `operador@demo.local`, com `platform_role = ADMIN`, criado por `pnpm platform:create-admin` com senha vinda de `SEED_PLATFORM_PASSWORD`.
- **Vínculo:** o operador também tem vínculo com as duas empresas, para demonstrar a troca de empresa.
- **Histórico:** cerca de 15 contatos fictícios e cerca de 25 conversas em estados variados (concluídas pelo bot, transferidas e abertas). Os agendamentos passados e futuros são **gerados em relação à data atual**, para o dashboard nunca ficar vazio nem com datas vencidas.

**Reset da demo:** o script `pnpm demo:reset` e o endpoint `POST /demo/reset` apagam os dados transacionais do tenant (contatos, conversas, mensagens, execuções e agendamentos) e recriam o histórico. Use antes de cada apresentação.

---

# 11. Marcos e ordem de implementação

Três marcos. Cada um termina com algo que pode ser mostrado ou vendido.

| Marco | Fases | Objetivo | Pronto quando |
|---|---|---|---|
| **M1 — Demo** | 1 a 4 | Mostrar a 5–10 clínicas e validar o preço | Critérios M1 (seção 13) |
| **M2 — Primeiro cliente** | 5 e 6 | Assinar e cobrar o primeiro contrato | Critérios M2 |
| **M3 — Plataforma** | 7 e 8 | Atender vários clientes com pouca intervenção | Critérios M3 |

Em paralelo desde o início, fora do código:
- Iniciar a verificação da RHROSA na Meta, a etapa mais lenta.
- Criar o app de desenvolvedor com o número de teste.
- Mostrar a demo (página interativa e, depois, o M1) a clínicas e validar o preço.
- Consulta jurídica sobre LGPD (seção 17.5).

## M1 — Demo

### Fase 1 — Fundação
- Monorepo PNPM, `packages/config`, `packages/contracts` e `packages/database`.
- Postgres via docker-compose.
- Schema Prisma completo com chaves compostas, mais migrations SQL (`btree_gist`, exclusion constraint, índices parciais).
- Extensão do Prisma que aplica o tenant automaticamente.
- Esqueleto do Nest (Swagger, filtro de erros, contexto do tenant, logs estruturados) e do Next.
- Seed básico com os dois tenants (settings, módulos, serviços, FAQ e admins).
- CI com lint, typecheck e testes.

**Resultado:** apps de pé e banco com as restrições.

### Fase 2 — Canal, motor e módulos
- `ChannelAdapter`, `InboundMessageService`, `OutboundMessageService`, `SimulatorChannel` e endpoints do simulador (7.2).
- Contrato `FeatureModule`, `TenantModule` e menu montado pelos módulos (5.0).
- Engine e runner do núcleo: MAIN_MENU, HUMAN_HANDOFF, comandos globais, resposta inválida, expiração, eventos de etapa, resultados e junção de mensagens (5.9).
- Módulo Perguntas frequentes (5.8).
- Testes unitários do engine.

**Resultado:** conversa com o bot via API, com menu montado pelos módulos.

### Fase 3 — Módulo Agendamento
- Serviço de disponibilidade (seção 6), com testes de fuso, almoço, duração e antecedência.
- Estados de seleção, CUSTOMER_NAME, CONFIRMATION e COMPLETED.
- Criação do agendamento com revalidação, conflito e `ConversationOutcome`.
- Tela do simulador completa (8.2).

**Resultado: demo do cliente final funcionando.**

### Fase 4 — Painel
- Login, JWT, vínculos e troca de empresa.
- Conversas: assumir, devolver, encerrar, enviar mensagem e mensagens SYSTEM.
- Dashboard por widgets: núcleo, Agendamento (com funil) e Perguntas frequentes.
- Agendamentos (lista, cancelar, criação manual), serviços, perguntas frequentes e configurações.
- Seed com histórico relativo à data atual e reset da demo.
- E2E do caminho feliz (agendar pelo simulador e ver no painel; transferir para humano e voltar).

**Resultado:** demo completa, com simulador e painel lado a lado.

## M2 — Primeiro cliente

### Fase 5 — WhatsApp e medição
- `WhatsAppCloudChannel` e webhook (4.5): assinatura, status de entrega, botões e listas, mídia, janela de 24h e novas tentativas.
- Embedded Signup e conexão do número pela aba Canais.
- `UsageCounter` e `TenantPlan` (3.18, 3.19).
- Teste ponta a ponta com o número de teste da Meta.

**Resultado:** o bot atende no WhatsApp real e o consumo é medido.

### Fase 6 — Console mínimo e produção
- `pnpm platform:create-admin` e guard de plataforma.
- Console: lista de empresas, criação a partir de modelo, usuários e convites, módulos, canais, uso e plano.
- Suspensão de empresa.
- Produção (seção 17): hospedagem, HTTPS, backups, monitoramento e segredos.
- Documentos de LGPD prontos para o contrato.

**Resultado:** primeiro cliente em produção, com número próprio e cobrança calculada.

## M3 — Plataforma

### Fase 7 — Operação completa
- Acesso de suporte com faixa no painel e auditoria completa.
- Visão geral da plataforma com "Precisam de atenção" e "mensagens por conversa".
- Arquivamento e modelo de ramo Salão validado com um cliente.

### Fase 8 — Crescimento
- Templates e envio ativo: lembretes e confirmações de consulta, com opt-in do contato e custo por mensagem.
- Módulo Pesquisa de satisfação.
- Papel AGENT (atendente sem acesso a configurações).
- SSE no lugar de polling e Row-Level Security no Postgres.

**Resultado:** plataforma pronta para vários clientes de ramos diferentes.

---

# 12. Estratégia de testes

| Tipo | O que cobre |
|---|---|
| Unitário — engine | Cada transição de estado, entrada por ID, número e palavra-chave, inválida três vezes, comandos globais |
| Unitário — disponibilidade | Dia sem expediente, almoço, serviço de 40 min no fim do bloco, antecedência, sobreposição, troca de dia em UTC |
| Integração — banco | Duas confirmações simultâneas no mesmo horário: uma passa e a outra recebe conflito. Unicidade da conversa aberta. Idempotência por `external_id` |
| Integração — API | Isolamento: o admin da Clínica Saúde recebe 404 em recursos do Studio Bella. Token do simulador recusado em rotas admin. Usuário sem `platform_role` recebe 403 em `/platform/*` |
| Integração — banco | Gravar agendamento com serviço de outro tenant falha pela chave composta. Consulta sem tenant no contexto lança erro |
| Integração — operação | Criar empresa a partir de modelo gera settings, serviços, canal e convite. Suspender bloqueia login e simulador. Sessão de suporte expira e grava auditoria |
| Unitário — módulos | Menu com 1, 3 e 4 módulos (botões x lista). Módulo desligado no meio do fluxo volta ao menu. FAQ por palavra-chave e sem resposta |
| Unitário — junção | Agendamento completo usa no máximo 7 balões; texto + opções saem num único balão |
| Integração — WhatsApp | Webhook com assinatura inválida é recusado. `wamid` repetido é ignorado. Status `delivered` incrementa o consumo. Texto livre fora da janela de 24h é recusado |
| E2E | Agendamento completo pelo simulador aparecendo no painel. Transferência: admin assume, bot para, admin responde, simulador recebe, admin devolve, bot volta |

---

# 13. Critérios de aceite

Sem marcação, o critério fecha o M1. Os marcados com (M2) ou (M3) fecham esses marcos.

- [ ] O administrador acessa o painel com login.
- [ ] O dashboard mostra métricas e listas preenchidas pelo seed, com datas relativas a hoje.
- [ ] O visitante inicia uma conversa no simulador informando nome e telefone, sem login.
- [ ] O bot apresenta o menu com botões e as especialidades em lista.
- [ ] O bot oferece apenas dias úteis e horários realmente livres, respeitando almoço, duração e antecedência.
- [ ] O bot cria o agendamento somente após a confirmação.
- [ ] Duas confirmações simultâneas no mesmo horário não geram agendamento duplicado.
- [ ] O agendamento aparece no painel, com origem "Bot".
- [ ] Todas as mensagens aparecem no histórico da conversa no painel.
- [ ] Entrada inválida é tratada, e na terceira vez o bot oferece um atendente.
- [ ] O administrador assume a conversa, o bot para de responder, e as mensagens do administrador aparecem no simulador.
- [ ] O administrador devolve a conversa, e o bot retoma pelo menu.
- [ ] Os dados de um tenant não são acessíveis por outro (teste automatizado).
- [ ] `pnpm demo:reset` restaura o ambiente de demonstração.
- [ ] O dashboard mostra o funil do agendamento com as etapas e a maior perda.
- [ ] O operador RHROSA cria uma empresa nova pelo console, escolhendo o modelo de ramo, e o primeiro admin entra pelo link de convite. (M2)
- [ ] O bot da empresa nova usa o vocabulário do ramo. (M2)
- [ ] Suspender uma empresa bloqueia login e simulador sem apagar dados. (M2)
- [ ] O operador abre o painel de uma empresa em modo suporte, vê a faixa de aviso, e a ação aparece na auditoria. (M3)
- [ ] O menu do bot e o painel mudam conforme os módulos ligados, e o dashboard mostra o núcleo mais os widgets de cada módulo.
- [ ] A FAQ responde por lista e por palavra-chave, e pergunta sem resposta oferece atendente.
- [ ] Um agendamento completo usa no máximo 7 balões do bot.
- [ ] Um paciente agenda pelo WhatsApp real, com o número da empresa, e o agendamento aparece no painel. (M2)
- [ ] O atendente responde pelo painel e a mensagem chega no WhatsApp; fora da janela de 24h, o envio é bloqueado com aviso. (M2)
- [ ] O console mostra o consumo do mês por categoria e o valor a faturar. (M2)
- [ ] Produção com HTTPS, backup diário testado e alerta de falha no webhook. (M2)

---

# 14. Decisões arquiteturais

1. **O simulador é um canal.** Ele implementa o mesmo `ChannelAdapter` que o WhatsApp vai implementar. Motor, agendamento e painel não conhecem o canal.
2. **Entrada assíncrona e saída única.** Toda mensagem enviada, do bot ou do humano, passa pelo `OutboundMessageService`.
3. **Conteúdo interativo com os limites do WhatsApp** (3 botões, 10 itens de lista), validados nos contratos.
4. **Fluxo em código, personalização no banco.** O engine fica isolado e testável, e o runner cuida de transação e I/O.
5. **Estado do fluxo no banco**, com lock por conversa.
6. **Integridade da agenda garantida pelo Postgres** (exclusion constraint), e não só pela aplicação.
7. **Tenant obrigatório em todas as entidades** e aplicado por contexto de requisição, nunca vindo do cliente.
8. **Sem filas no MVP.** Expirações são verificadas quando chega a próxima mensagem. BullMQ entra junto com lembretes ou com o WhatsApp real.
9. **Isolamento garantido pelo banco**, com chaves compostas e filtro automático, e não pela atenção de quem escreve o código.
10. **Operação separada da empresa.** O console da RHROSA tem rotas, guard, layout e client de banco próprios. O acesso a uma empresa por parte da operação sempre passa por sessão de suporte auditada.
11. **Núcleo + módulos.** O motor, o painel e o dashboard não conhecem nenhum negócio específico; tudo o que é de um negócio vive em um módulo que implementa `FeatureModule`.
12. **Custo por mensagem como requisito de projeto.** O motor economiza balões e todo envio é medido, porque o custo da Meta é variável e entra no preço.

---

# 15. Questões em aberto

Decisões de produto que esta spec tomou por padrão e que podem ser revistas:

| Questão | Padrão adotado | Alternativa |
|---|---|---|
| Nome do paciente | Pedido no simulador e reaproveitado | Perguntar sempre (agendar para terceiros) |
| Status do agendamento criado pelo bot | `CONFIRMED` | `PENDING` até a clínica confirmar no painel |
| Cancelar ou reagendar pelo bot | Fora do MVP | Opção "Meus agendamentos" no menu |
| Atualização do simulador e do painel | Polling | SSE |
| Agenda | Única por clínica | Por profissional (`resource_id`) |
| Acesso ao simulador | Público, com rate limit; código de acesso opcional por empresa | Código obrigatório em todas |
| Sessão de suporte | Acesso completo ao painel da empresa, auditado | Somente leitura |
| Envio de convites | Link para copiar | E-mail transacional (Resend, SES) |
| Papéis na empresa | Só ADMIN | ADMIN e AGENT (atendente sem acesso a configurações) |
| Planos (a validar com clínicas) | Essencial R$ 249/mês + R$ 800 de implementação, 1.000 mensagens; Profissional R$ 449/mês + R$ 1.500, 3.000 mensagens e lembretes; excedente R$ 0,08 por mensagem | Ajustar após conversas com 5 a 10 clínicas |
| Número da clínica | Número novo dedicado ao WhatsApp da API | Coexistência (mesmo número no app e na API), se disponível no Brasil |
| Integração com a Meta | Cloud API direto, com a RHROSA como Tech Provider | BSP (ex.: 360dialog, a partir de € 49 por número/mês) como ponte, se a aprovação atrasar |

---

# 16. Console de operação (RHROSA)

## 16.1 Objetivo

Permitir que a equipe RHROSA crie, configure e acompanhe as empresas sem mexer no banco nem no seed. O console não é visível para as empresas.

## 16.2 Quem acessa

- Usuários com `platform_role = ADMIN`, criados só por linha de comando.
- O login é o mesmo `/login`. Depois dele, o operador cai em `/platform`. Se também tiver vínculos com empresas, ganha um seletor para ir ao painel de cada uma.

## 16.3 Telas

**Visão geral**
- Cartões: empresas ativas, conversas nos últimos 30 dias (todas as empresas), agendamentos nos últimos 30 dias, execuções com erro nas últimas 24h, mensagens com falha de envio nas últimas 24h.
- Tabela "Precisam de atenção": empresas com erros recentes, sem conversa há 14 dias, ou com conversa aguardando humano há mais de 30 minutos.

**Empresas**
- Lista com nome, ramo, status, conversas e agendamentos em 30 dias, último uso e canais ativos.
- Busca por nome ou slug, e filtro por status.

**Nova empresa** (assistente em três passos)
1. Dados: nome, slug (sugerido a partir do nome), fuso e ramo.
2. Modelo: mostra serviços, horários, vocabulário e textos do modelo do ramo, todos editáveis antes de criar.
3. Primeiro admin: nome e e-mail. Ao concluir, mostra o link de convite com botão Copiar, e o link do simulador.

**Detalhe da empresa**, em abas:
- **Resumo:** as mesmas métricas do dashboard da empresa.
- **Usuários:** vínculos e convites pendentes; convidar, gerar link de redefinição de senha, remover.
- **Canais:** simulador (ligado ou desligado, código de acesso e link) e WhatsApp (botão Conectar via Embedded Signup, número conectado, qualidade e limite do número).
- **Módulos:** liga, desliga e configura cada módulo.
- **Uso e plano:** plano contratado, mensagens do mês por categoria, franquia, excedente, custo estimado da Meta e valor a faturar.
- **Configurações:** os mesmos campos que o admin da empresa edita.
- **Ações:**
  - Abrir painel em modo suporte (M3).
  - Restaurar dados de demonstração.
  - Suspender ou reativar.
  - Arquivar.
- **Auditoria:** ações registradas nessa empresa.

**Auditoria**
- Lista global, com filtros por empresa, autor e ação.

## 16.4 Acesso de suporte

1. O operador clica em "Abrir painel em modo suporte" e informa um motivo, que é obrigatório.
2. A API emite um token do painel da empresa com `supportBy = <id do operador>` e validade de 60 minutos.
3. O painel da empresa mostra uma faixa fixa: "Acesso de suporte RHROSA · termina em 47 min · Sair".
4. Toda ação durante a sessão gera `AuditLog` com `via_support_session = true`.
5. Se o operador responder uma conversa, a mensagem fica registrada com o operador como autor, e o painel a exibe como "Suporte RHROSA".

## 16.5 Modelos de ramo

Os modelos ficam em código (`packages/contracts/templates`) e são aplicados só na criação da empresa. Depois disso, cada empresa edita os próprios dados.

| Modelo | Vocabulário | Serviços iniciais | Horário |
|---|---|---|---|
| Clínica (`CLINIC`) | paciente, especialidade, consulta | Clínica geral 30 min, Dermatologia 40 min, Cardiologia 40 min | Seg–sex, 08–12 e 13–18 |
| Salão (`SALON`) | cliente, serviço, horário | Corte 45 min, Escova 40 min, Manicure 50 min | Ter–sáb, 09–19 |
| Outro (`OTHER`) | cliente, serviço, atendimento | Nenhum (cadastrar depois) | Seg–sex, 09–18 |

Novos ramos entram como novos modelos, sem mudar o motor. Cada modelo também define os módulos ligados na criação: Clínica e Salão com Agendamento e Perguntas frequentes; Outro com Perguntas frequentes.

## 16.6 Status da empresa

| Status | Login no painel | Simulador e canais | Dados | Lista do console |
|---|---|---|---|---|
| ACTIVE | Normal | Atendem | Preservados | Aparece |
| SUSPENDED | Recusado com aviso | Simulador 404; mensagens de canal gravadas, sem resposta do bot | Preservados | Aparece, com destaque |
| ARCHIVED | Recusado | Desligados | Preservados (exclusão definitiva fora do MVP) | Oculta por padrão |

## 16.7 Fora do escopo do console

- Cobrança, planos e medição de uso para faturamento.
- Papéis diferentes entre operadores.
- Exclusão definitiva de empresa e exportação de dados (precisam de política de LGPD antes).
- Envio de e-mail.

---

# 17. Produção e conformidade (M2)

## 17.1 Hospedagem
- API, web e Postgres gerenciado, de preferência com região em São Paulo (latência e dados no Brasil).
- Domínio próprio com HTTPS: o webhook da Meta exige.
- Ambientes separados de homologação e produção, cada um com o próprio app ou número de teste da Meta.

## 17.2 Backups
- Backup automático diário com retenção de 30 dias, e recuperação ponto a ponto se o provedor oferecer.
- Teste de restauração uma vez por mês, registrado.

## 17.3 Monitoramento
- Rastreamento de erros (ex.: Sentry) e monitor de disponibilidade.
- Alertas: falha no webhook, mensagens `FAILED`, execuções `FAILED`, tempo de resposta do bot e queda de qualidade do número na Meta.

## 17.4 Segredos
- App secret, verify token e chave de criptografia só em variáveis de ambiente ou cofre de segredos.
- Tokens da Meta criptografados no banco (AES-256-GCM), com rotação possível.

## 17.5 LGPD
Agenda de consulta é dado pessoal sensível (saúde). Antes do primeiro contrato, validar com um advogado:
- **Papéis:** a clínica é controladora; a RHROSA é operadora. Contrato com cláusulas de tratamento de dados.
- **Minimização:** o bot coleta só nome, telefone, serviço e horário. Não pergunta sintomas nem queixas.
- **Transparência:** política de privacidade e termos de uso; o primeiro contato do bot informa o link da política.
- **Direitos do titular:** exportar e apagar os dados de um contato a pedido.
- **Retenção:** prazo configurável por empresa para apagar conversas antigas (padrão sugerido: 12 meses).
- **Registro:** operações administrativas na auditoria (3.14).

## 17.6 Meta
- Verificação da empresa RHROSA no portfólio empresarial.
- App em modo publicado, com as permissões de mensagens e de gestão da WhatsApp Business aprovadas, e cadastro como Tech Provider para usar o Embedded Signup.
- Os requisitos e prazos da Meta mudam com frequência; conferir a documentação oficial ao iniciar.

---

**Princípio central:** construir o mínimo necessário para demonstrar valor comercial, com o simulador ocupando o lugar exato que o WhatsApp vai ocupar, para que a troca de canal não exija reescrever nada.
