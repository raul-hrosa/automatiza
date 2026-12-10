# RHROSA Automation — Especificação Técnica do MVP

**Versão:** 1.0  
**Status:** Planejamento inicial  
**Arquitetura:** Monorepo  
**Demonstração:** Simulador de WhatsApp via navegador  
**Primeiro cenário:** Clínica fictícia com agendamento de consultas

---

## 1. Objetivo do projeto

Desenvolver uma plataforma demonstrativa de automação de atendimento, permitindo apresentar a pequenas empresas como funcionam os atendimentos automatizados.

O MVP deverá permitir:

1. Simular uma conversa semelhante ao WhatsApp.
2. Executar um fluxo automatizado de atendimento.
3. Identificar a intenção do usuário.
4. Apresentar especialidades e serviços.
5. Consultar horários disponíveis.
6. Realizar agendamentos.
7. Registrar contatos e conversas.
8. Visualizar conversas e agendamentos em um painel administrativo.
9. Permitir intervenção humana no atendimento.

### Fora do escopo inicial

- Integração real com WhatsApp Cloud API.
- Disparo de mensagens externas.
- Editor visual de fluxos.
- Cadastro público de empresas.
- Cobrança e planos SaaS.
- Integração com CRMs externos.
- Multiusuários com diferentes níveis de permissão.
- Agentes de IA autônomos.

Essas funcionalidades poderão ser incorporadas posteriormente.

---

# 2. Arquitetura

## 2.1 Stack tecnológica

| Camada | Tecnologia |
|---|---|
| Monorepo | PNPM Workspaces |
| Frontend | Next.js |
| Backend | NestJS |
| Linguagem | TypeScript |
| Banco de dados | PostgreSQL |
| ORM | Prisma |
| UI | Tailwind CSS |
| Componentes | shadcn/ui |
| Comunicação | REST API |
| Validação | Zod / class-validator |
| Autenticação | JWT |
| Documentação API | Swagger |

Redis e BullMQ ficam previstos para uma segunda etapa, quando houver processamento assíncrono real.

## 2.2 Estrutura do monorepo

```text
rhrosa-automation/
│
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── (dashboard)/
│   │   │   │   │   ├── dashboard/
│   │   │   │   │   ├── conversations/
│   │   │   │   │   ├── contacts/
│   │   │   │   │   ├── appointments/
│   │   │   │   │   └── settings/
│   │   │   │   ├── simulator/
│   │   │   │   └── login/
│   │   │   ├── components/
│   │   │   │   ├── layout/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── conversations/
│   │   │   │   └── simulator/
│   │   │   ├── services/
│   │   │   ├── hooks/
│   │   │   └── lib/
│   │   └── package.json
│   │
│   └── api/
│       ├── src/
│       │   ├── modules/
│       │   │   ├── auth/
│       │   │   ├── tenants/
│       │   │   ├── contacts/
│       │   │   ├── conversations/
│       │   │   ├── messages/
│       │   │   ├── services/
│       │   │   ├── appointments/
│       │   │   ├── automation/
│       │   │   └── dashboard/
│       │   ├── common/
│       │   ├── database/
│       │   └── main.ts
│       └── package.json
│
├── packages/
│   ├── contracts/
│   │   └── src/
│   ├── config/
│   │   └── src/
│   └── types/
│       └── src/
│
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
│
├── docker-compose.yml
├── pnpm-workspace.yaml
├── package.json
├── .env.example
└── README.md
```

### Responsabilidades

**apps/web**
- Interface administrativa.
- Simulador de WhatsApp.
- Consumo da API.
- Exibição de conversas e agendamentos.

**apps/api**
- Regras de negócio.
- Gerenciamento de contatos.
- Processamento de mensagens.
- Execução dos fluxos.
- Gerenciamento de agendamentos.

**packages/contracts**
- DTOs compartilhados.
- Schemas de validação.
- Contratos entre frontend e backend.

**packages/types**
- Tipos compartilhados do domínio.

---

# 3. Entidades do banco de dados

O banco será estruturado considerando múltiplas empresas desde o início.

Todas as entidades pertencentes a uma empresa deverão estar vinculadas a um `tenant_id`.

## 3.1 Tenant

Representa uma empresa cadastrada na plataforma.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| name | VARCHAR | Nome da empresa |
| slug | VARCHAR | Identificador amigável |
| timezone | VARCHAR | Fuso horário |
| status | ENUM | ACTIVE / INACTIVE |
| created_at | TIMESTAMP | Criação |
| updated_at | TIMESTAMP | Atualização |

No MVP será cadastrada uma única empresa fictícia: Clínica Saúde.

## 3.2 User

Representa os usuários que acessam o painel administrativo.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| name | VARCHAR | Nome |
| email | VARCHAR | E-mail |
| password_hash | VARCHAR | Senha criptografada |
| created_at | TIMESTAMP | Criação |

## 3.3 Contact

Representa uma pessoa que iniciou uma conversa.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| name | VARCHAR | Nome |
| phone | VARCHAR | Telefone |
| email | VARCHAR | E-mail opcional |
| created_at | TIMESTAMP | Criação |
| updated_at | TIMESTAMP | Atualização |

Restrição: telefone deve ser único dentro do tenant.

## 3.4 Conversation

Representa uma sessão de atendimento.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| contact_id | UUID | Contato |
| status | ENUM | OPEN / CLOSED |
| mode | ENUM | BOT / HUMAN |
| last_message_at | TIMESTAMP | Última mensagem |
| created_at | TIMESTAMP | Criação |
| updated_at | TIMESTAMP | Atualização |

O campo `mode` determina quem está responsável pelo atendimento.

- BOT: atendimento automatizado.
- HUMAN: atendimento humano.

## 3.5 Message

Representa uma mensagem enviada ou recebida.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| conversation_id | UUID | Conversa |
| direction | ENUM | INBOUND / OUTBOUND |
| sender_type | ENUM | CONTACT / BOT / HUMAN |
| content | TEXT | Conteúdo |
| message_type | ENUM | TEXT |
| created_at | TIMESTAMP | Criação |

## 3.6 Service

Representa os serviços oferecidos pela empresa.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| name | VARCHAR | Nome do serviço |
| description | TEXT | Descrição |
| duration_minutes | INTEGER | Duração |
| price | DECIMAL | Preço opcional |
| active | BOOLEAN | Disponibilidade |

Exemplos:
- Clínica geral.
- Dermatologia.
- Cardiologia.

## 3.7 Appointment

Representa um agendamento.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| contact_id | UUID | Contato |
| service_id | UUID | Serviço |
| conversation_id | UUID | Conversa de origem |
| scheduled_at | TIMESTAMP | Data e horário |
| status | ENUM | PENDING / CONFIRMED / CANCELLED / COMPLETED |
| notes | TEXT | Observações |
| created_at | TIMESTAMP | Criação |
| updated_at | TIMESTAMP | Atualização |

A aplicação deverá impedir conflitos de horário para o mesmo recurso de atendimento.

Para simplificar o MVP, inicialmente haverá uma agenda única por clínica.

## 3.8 AutomationFlow

Representa um fluxo de automação.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| name | VARCHAR | Nome do fluxo |
| description | TEXT | Descrição |
| trigger_type | ENUM | MESSAGE_RECEIVED |
| active | BOOLEAN | Ativo |
| definition | JSONB | Definição do fluxo |
| created_at | TIMESTAMP | Criação |
| updated_at | TIMESTAMP | Atualização |

O campo `definition` armazenará a configuração dos passos do fluxo.

## 3.9 AutomationExecution

Registra a execução de um fluxo.

| Campo | Tipo | Descrição |
|---|---|---|
| id | UUID | Identificador |
| tenant_id | UUID | Empresa |
| flow_id | UUID | Fluxo |
| conversation_id | UUID | Conversa |
| current_step | VARCHAR | Etapa atual |
| context | JSONB | Dados temporários |
| status | ENUM | RUNNING / WAITING / COMPLETED / FAILED |
| started_at | TIMESTAMP | Início |
| updated_at | TIMESTAMP | Atualização |

O contexto permitirá armazenar temporariamente informações coletadas durante o atendimento.

---

# 4. Fluxo de automação demonstrativo

O primeiro fluxo será determinístico, baseado em regras e estados.

Não utilizaremos IA para controlar a lógica de agendamento inicialmente. Isso torna o comportamento previsível e facilita os testes.

## 4.1 Fluxo de atendimento

```text
INÍCIO
  |
  v
Receber mensagem
  |
  v
Identificar intenção
  |
  +---- Agendamento
  |       |
  |       v
  |   Listar serviços
  |       |
  |       v
  |   Escolher serviço
  |       |
  |       v
  |   Consultar horários
  |       |
  |       v
  |   Escolher horário
  |       |
  |       v
  |   Confirmar dados
  |       |
  |       v
  |   Criar agendamento
  |       |
  |       v
  |   Finalizar
  |
  +---- Dúvidas
  |       |
  |       v
  |   Apresentar informações
  |
  +---- Atendente humano
          |
          v
      Alterar modo para HUMAN
```

## 4.2 Estados do fluxo

| Estado | Responsabilidade |
|---|---|
| WELCOME | Apresentação inicial |
| MAIN_MENU | Menu principal |
| SERVICE_SELECTION | Escolha do serviço |
| DATE_SELECTION | Escolha da data |
| TIME_SELECTION | Escolha do horário |
| CUSTOMER_DATA | Coleta dos dados |
| CONFIRMATION | Confirmação |
| COMPLETED | Atendimento concluído |
| HUMAN_HANDOFF | Transferência humana |

## 4.3 Exemplo de interação

**Bot:**

Olá! Seja bem-vindo à Clínica Saúde.

Como posso ajudar?

1. Agendar consulta.
2. Conhecer nossas especialidades.
3. Falar com atendente.

**Cliente:**

1

**Bot:**

Qual especialidade deseja consultar?

1. Clínica geral.
2. Dermatologia.
3. Cardiologia.

**Cliente:**

2

**Bot:**

Temos disponibilidade nos seguintes dias:

- 11/12/2026
- 12/12/2026
- 14/12/2026

**Cliente:**

11/12/2026

**Bot:**

Estes são os horários disponíveis:

- 09:00
- 10:30
- 14:00

**Cliente:**

10:30

**Bot:**

Confirma seu agendamento para Dermatologia no dia 11/12/2026 às 10:30?

**Cliente:**

Sim.

**Bot:**

Agendamento realizado com sucesso!

---

# 5. API REST

Prefixo padrão:

`/api/v1`

Todas as rotas administrativas deverão exigir autenticação JWT.

O backend deverá identificar o tenant pelo usuário autenticado, sem confiar em `tenant_id` enviado livremente pelo frontend.

## 5.1 Autenticação

| Método | Endpoint | Descrição |
|---|---|---|
| POST | /auth/login | Login |
| GET | /auth/me | Usuário autenticado |

## 5.2 Dashboard

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /dashboard/overview | Indicadores gerais |
| GET | /dashboard/recent-conversations | Conversas recentes |
| GET | /dashboard/upcoming-appointments | Próximos agendamentos |

Indicadores:
- Total de conversas.
- Conversas abertas.
- Atendimentos automatizados.
- Agendamentos realizados.
- Agendamentos futuros.

## 5.3 Contatos

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /contacts | Listar contatos |
| GET | /contacts/:id | Consultar contato |
| POST | /contacts | Criar contato |
| PATCH | /contacts/:id | Atualizar contato |

## 5.4 Conversas

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /conversations | Listar conversas |
| GET | /conversations/:id | Detalhes da conversa |
| GET | /conversations/:id/messages | Histórico de mensagens |
| PATCH | /conversations/:id/mode | Alterar BOT/HUMAN |
| PATCH | /conversations/:id/close | Encerrar conversa |

## 5.5 Mensagens

| Método | Endpoint | Descrição |
|---|---|---|
| POST | /conversations/:id/messages | Enviar mensagem |
| POST | /simulator/messages | Simular mensagem recebida |

O endpoint de simulação deverá executar o fluxo de automação e retornar a resposta gerada pelo bot.

Exemplo de requisição:

```json
{
  "conversationId": "uuid",
  "content": "Quero agendar uma consulta"
}
```

Exemplo de resposta:

```json
{
  "conversationId": "uuid",
  "message": {
    "id": "uuid",
    "direction": "OUTBOUND",
    "senderType": "BOT",
    "content": "Qual especialidade deseja consultar?"
  },
  "flow": {
    "currentStep": "SERVICE_SELECTION",
    "status": "WAITING"
  }
}
```

## 5.6 Serviços

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /services | Listar serviços |
| GET | /services/:id | Consultar serviço |
| POST | /services | Criar serviço |
| PATCH | /services/:id | Atualizar serviço |
| DELETE | /services/:id | Desativar serviço |

## 5.7 Agendamentos

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /appointments | Listar agendamentos |
| GET | /appointments/:id | Consultar agendamento |
| POST | /appointments | Criar agendamento |
| PATCH | /appointments/:id | Atualizar agendamento |
| PATCH | /appointments/:id/cancel | Cancelar agendamento |
| GET | /appointments/availability | Consultar horários disponíveis |

Parâmetros de disponibilidade:

```text
GET /appointments/availability
  ?serviceId=uuid
  &date=2026-12-11
```

A consulta deverá considerar a duração do serviço e os horários já ocupados.

## 5.8 Configurações

| Método | Endpoint | Descrição |
|---|---|---|
| GET | /settings | Consultar configurações |
| PATCH | /settings | Atualizar configurações |
| GET | /automation/flows | Listar fluxos |
| GET | /automation/flows/:id | Consultar fluxo |
| PATCH | /automation/flows/:id | Atualizar fluxo |
| GET | /automation/executions | Consultar execuções |

---

# 6. Interface do frontend

O frontend terá duas áreas independentes.

## 6.1 Painel administrativo

Rota base: `/dashboard`

### Visão geral

Exibir:
- Quantidade de conversas.
- Atendimentos em andamento.
- Agendamentos futuros.
- Últimas interações.
- Indicadores de automação.

### Conversas

Interface dividida em três áreas:

1. Lista de conversas.
2. Histórico de mensagens.
3. Informações do contato.

Ações disponíveis:
- Enviar mensagem.
- Assumir atendimento.
- Devolver atendimento ao bot.
- Encerrar conversa.

### Agendamentos

Visualização dos agendamentos em formato de lista e calendário.

Informações:
- Nome do contato.
- Serviço.
- Data.
- Horário.
- Status.

### Configurações

Permitir configurar:
- Nome da clínica.
- Mensagem inicial.
- Horários de funcionamento.
- Serviços disponíveis.
- Mensagens de atendimento.

## 6.2 Simulador

Rota: `/simulator`

O simulador deverá apresentar:

- Interface visual semelhante ao WhatsApp.
- Identificação da empresa fictícia.
- Campo para digitação de mensagens.
- Histórico de conversa.
- Indicador de processamento.
- Botão para reiniciar a conversa.

O simulador utilizará o backend real do projeto. Apenas o canal de comunicação será simulado.

Isso significa que o fluxo, as regras de negócio e os agendamentos serão reais dentro do ambiente demonstrativo.

---

# 7. Regras de negócio importantes

1. Cada contato pertence a um tenant.
2. Cada conversa pertence a um contato e tenant.
3. Cada mensagem pertence a uma conversa.
4. Um atendimento em modo HUMAN não deve receber respostas automáticas.
5. O bot deve manter o estado do fluxo entre mensagens.
6. O agendamento só deve ser criado após confirmação.
7. Horários ocupados não podem ser disponibilizados novamente.
8. Conversas encerradas não devem continuar o fluxo anterior.
9. O usuário administrativo só pode acessar dados do próprio tenant.
10. Todas as datas devem ser armazenadas de forma consistente, preferencialmente em UTC, e apresentadas conforme o fuso horário da empresa.

### Segurança e privacidade

- Não utilizar dados reais de pacientes na demonstração.
- Utilizar somente informações fictícias.
- Armazenar senhas com hash seguro.
- Validar permissões no backend.
- Isolar os dados por tenant.
- Evitar exposição de credenciais no frontend.

---

# 8. Dados iniciais para demonstração

O seed deverá criar:

**Empresa:** Clínica Saúde

**Serviços:**
- Clínica geral — 30 minutos.
- Dermatologia — 40 minutos.
- Cardiologia — 40 minutos.

**Usuário administrativo:**
- Nome: Administrador.
- E-mail: admin@demo.local.
- Senha: definida exclusivamente no ambiente de desenvolvimento.

**Configurações:**
- Fuso horário: America/Sao_Paulo.
- Funcionamento: segunda a sexta.
- Horário: 08:00 às 18:00.
- Intervalo: 12:00 às 13:00.

Também deverão ser criados alguns contatos, conversas e agendamentos fictícios para preencher o dashboard.

---

# 9. Ordem de implementação

## Fase 1 — Fundação

- Criar monorepo.
- Configurar PNPM Workspaces.
- Criar Next.js.
- Criar NestJS.
- Configurar PostgreSQL.
- Configurar Prisma.
- Implementar migrations.
- Criar seed inicial.

**Resultado:** aplicações funcionando e banco preparado.

## Fase 2 — Backend

- Implementar autenticação.
- Implementar tenants.
- Implementar contatos.
- Implementar conversas.
- Implementar mensagens.
- Implementar serviços.
- Implementar agendamentos.

**Resultado:** API funcional.

## Fase 3 — Motor de automação

- Criar estrutura de estados.
- Implementar fluxo de atendimento.
- Implementar seleção de serviços.
- Implementar consulta de disponibilidade.
- Implementar confirmação.
- Implementar transferência humana.

**Resultado:** atendimento automatizado funcional.

## Fase 4 — Frontend

- Criar layout administrativo.
- Criar dashboard.
- Criar tela de conversas.
- Criar tela de agendamentos.
- Criar configurações.
- Criar simulador de WhatsApp.

**Resultado:** demonstração navegável.

## Fase 5 — Finalização

- Testes automatizados.
- Tratamento de erros.
- Validação dos fluxos.
- Responsividade.
- Documentação.
- Preparação para apresentação comercial.

**Resultado:** MVP pronto para demonstrações.

---

# 10. Critérios de aceite

O MVP será considerado concluído quando:

- [ ] O administrador conseguir acessar o painel.
- [ ] O dashboard apresentar informações fictícias.
- [ ] O visitante conseguir iniciar uma conversa no simulador.
- [ ] O bot conseguir apresentar opções de atendimento.
- [ ] O bot conseguir apresentar serviços.
- [ ] O bot conseguir consultar horários.
- [ ] O bot conseguir registrar um agendamento.
- [ ] O agendamento aparecer no painel.
- [ ] As mensagens aparecerem no histórico da conversa.
- [ ] O administrador conseguir assumir o atendimento.
- [ ] O bot deixar de responder enquanto o atendimento humano estiver ativo.
- [ ] O administrador conseguir devolver a conversa ao bot.
- [ ] Os dados estiverem isolados por tenant.

---

# 11. Decisões arquiteturais para preservar a evolução

Mesmo sendo um MVP, algumas decisões devem ser tomadas corretamente desde o início:

1. O motor de automação não deve depender diretamente do simulador.
2. O canal de comunicação deve ser desacoplado da lógica de negócio.
3. As regras de agendamento devem estar em serviços de domínio, não nos controllers.
4. O fluxo deve manter seu estado no banco.
5. O tenant deve estar presente nas entidades empresariais.
6. A integração futura com WhatsApp deverá implementar o mesmo contrato de comunicação utilizado pelo simulador.
7. A lógica de automação deverá permitir adicionar outros canais futuramente.

Uma abstração futura para canais poderá seguir este conceito:

```typescript
interface MessagingChannel {
  sendMessage(
    conversationId: string,
    content: string
  ): Promise<MessageResult>;
}
```

Implementações futuras:

- SimulatorChannel
- WhatsAppCloudChannel

Assim, o motor de automação não precisará conhecer os detalhes de cada canal.

---

# 12. Resultado esperado

Ao concluir este MVP, a RHROSA terá uma plataforma demonstrativa capaz de apresentar um caso realista de automação empresarial.

O produto poderá ser utilizado para:

- Apresentar serviços comercialmente.
- Demonstrar automações para potenciais clientes.
- Validar necessidades de pequenas empresas.
- Identificar funcionalidades que merecem virar produto.
- Servir de base para a futura plataforma SaaS.

**Princípio central do desenvolvimento: construir o mínimo necessário para demonstrar valor comercial, mantendo uma arquitetura que permita evoluir sem reescrever o projeto.**