# RHROSA Automation

Plataforma de atendimento automatizado para pequenos negócios, com simulador de WhatsApp,
painel da empresa e console de operação. A especificação completa está em
[docs/spec.md](docs/spec.md).

## Estrutura

| Pasta                | O que é                                                      |
| -------------------- | ------------------------------------------------------------ |
| `apps/api`           | API NestJS (`/api/v1`, documentação em `/api/docs`)          |
| `apps/web`           | Frontend Next.js: simulador, painel e console                |
| `packages/contracts` | Schemas Zod e tipos compartilhados entre API e frontend      |
| `packages/database`  | Schema Prisma, migrações, seed e client com escopo de tenant |
| `packages/config`    | Configurações TypeScript compartilhadas                      |

## Requisitos

- Node 24 (`.nvmrc`)
- pnpm, ativado pelo Corepack: `corepack enable pnpm`
- Docker com Compose, para o Postgres

## Primeiros passos

```bash
pnpm install
cp .env.example .env          # preencha JWT_SECRET, SIMULATOR_JWT_SECRET e as senhas do seed
pnpm db:up                    # Postgres em localhost:54329 (bancos rhrosa e rhrosa_test)
pnpm build:packages           # gera o client Prisma e compila os pacotes
pnpm --filter @rhrosa/database migrate:deploy
pnpm db:seed                  # Clínica Saúde, Studio Bella e o operador da plataforma
pnpm dev                      # API em :3001 e web em :3000
```

Para gerar segredos: `openssl rand -base64 48`.

Usuários do seed (senhas definidas no `.env`):

| E-mail                | Acesso                            |
| --------------------- | --------------------------------- |
| `admin@demo.local`    | Painel da Clínica Saúde           |
| `admin@bella.local`   | Painel do Studio Bella            |
| `operador@demo.local` | Console de operação da plataforma |

Todos os dados do seed são fictícios.

## Comandos

| Comando           | O que faz                                                 |
| ----------------- | --------------------------------------------------------- |
| `pnpm dev`        | Compila os pacotes e sobe API e web em modo de observação |
| `pnpm test`       | Testes de todos os pacotes (usa o banco `rhrosa_test`)    |
| `pnpm typecheck`  | Checagem de tipos                                         |
| `pnpm lint`       | ESLint                                                    |
| `pnpm format`     | Prettier                                                  |
| `pnpm db:migrate` | Cria e aplica uma migração a partir do schema Prisma      |
| `pnpm db:down`    | Para o Postgres (os dados ficam no volume)                |

## Multi-tenant

Todo dado de empresa tem `tenant_id`. Na API, os módulos de empresa usam o client
`TENANT_PRISMA`, que aplica o tenant do contexto em toda consulta e falha se não houver
tenant. O banco reforça isso com chaves estrangeiras compostas `(id, tenant_id)`.
Detalhes na seção 3.0 da spec.
