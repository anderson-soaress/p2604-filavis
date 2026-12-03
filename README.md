# FilaVis — v1.0.2 (produto final, P4)

Dashboard web para gestores municipais de saúde e equipes de regulação identificarem gargalos
nas filas de consultas e exames especializados. Alinhado ao P1 v1.2, P2 v1.7, P3 e P4.

- **Importação de CSV** com validação em lote: erro crítico rejeita o lote inteiro, nada é gravado (ADR-01).
- **Indicadores**: fila ativa, espera atual (na data de referência), espera estimada no instante da
  consulta, espera histórica, absenteísmo e capacidade, recalculados a cada importação aceita (ADR-02).
- **Dashboard** com cartões, gráficos por especialidade/unidade, tabela detalhada e filtros por
  período, especialidade, unidade e, quando os dados têm essas colunas, profissional, sala e horário.
- **Encaixe consultivo** em vagas futuras liberadas por cancelamento, com critério determinístico,
  lista de candidatas, registrar/dispensar e trilha de auditoria (ADR-03). Nada é agendado.
- **Autenticação** com dois perfis (Gestor e Equipe de regulação), autorização em todas as rotas da API.

Stack: Next.js 15 / React 19 · Express 4 / Node.js 20+ · PostgreSQL 16 / Prisma 6 · Jest 29.

## Requisitos
- Node.js 20 LTS ou superior (`.nvmrc`), npm 10+
- PostgreSQL 15+ (ou Docker)

## Executar localmente
1. Banco: crie um banco `filavis`. Com Docker:
   ```bash
   docker run -d --name filavis-pg -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
   docker exec filavis-pg psql -U postgres -c "CREATE DATABASE filavis;" -c "CREATE DATABASE filavis_test;"
   ```
2. Copie `.env.example` para `.env` (raiz), `backend/.env` e `frontend/.env.local` e ajuste
   `DATABASE_URL` e `SESSION_SECRET`.
   - `SESSION_SECRET` por ambiente: em **produção** (`NODE_ENV=production`) é obrigatório, com no mínimo
     32 caracteres e diferente dos valores de exemplo; sem isso a API **não sobe** e explica o motivo.
     Gere com `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
     Em **desenvolvimento**, se ausente, a API usa um segredo fixo de desenvolvimento e registra o aviso
     `session_secret_ausente`. Em **teste** (`NODE_ENV=test`), se ausente, usa um segredo fixo de teste.
3. Na raiz:
   ```bash
   npm install
   npm run db:generate
   npm run db:deploy      # aplica as 4 migrações
   npm run db:seed        # contas sintéticas + cadastro de referência
   npm run dev            # API em :3001 e interface em :3000
   ```
   Com npm 11+, os scripts de instalação do Prisma e do bcrypt já estão aprovados em `allowScripts`.
4. Acesse http://localhost:3000 (API: http://localhost:3001/health).

Se as portas 3000/3001 estiverem ocupadas: `PORT=3101 FRONTEND_URL=http://localhost:3100 NEXT_PUBLIC_API_URL=http://localhost:3101`
e rode o frontend com `npx next dev -p 3100` dentro de `frontend/`.

## Contas sintéticas (somente demonstração local)
- `gestor@filavis.local` / `Gestor123!` — perfil GESTOR (consulta e filtra)
- `regulacao@filavis.local` / `Regula123!` — perfil REGULACAO (também importa e decide encaixes)

## Roteiro de demonstração
0. Antes de subir a API, defina `FILAVIS_DATA_REFERENCIA=2026-10-31` no `.env` da **raiz** (o `server.js`
   carrega o dotenv da raiz). Isso fixa o relógio da aplicação na data dos oráculos `data/ds-a.oraculo.json` e
   `data/ds-b.oraculo.json`; confira em http://localhost:3001/health (`relogioFixo`) e no log (`relogio_fixo_ativo`).
   Somente demonstração: com `NODE_ENV=production` a API recusa iniciar se a variável estiver definida.
1. Entre como Regulação → **Importar CSV** → envie `data/ds-b.csv` (29 registros, 1 aviso: `000404` às 19:00
   fora da faixa do PRF-021). Envie também um CSV com coluna `CPF` para ver a rejeição com relatório.
2. **Dashboard**: cartões, gargalo destacado (Dermatologia), gráficos de espera atual/estimada/histórica.
   Filtre competência 2026-10 (o gargalo muda para Ortopedia) e unidade UBS Norte (CT14).
3. **Encaixes**: vagas `000307` (Ortopedia) e `000505` (Dermatologia) com sugestão, critério e candidatas.
   Com a data fixa, o DS-B mostra **3 vagas**: `000107` (Cardiologia, 10/11/2026) → `000201`,
   `000307` (Ortopedia) → `000301` e `000505` (Dermatologia) → `000603`. Dispense e registre; veja a trilha
   de auditoria. Sem a variável, o relógio é o real: a `000107` já venceu (2 vagas), as esperas atuais ficam
   maiores que as do oráculo (UBS Norte passa de 50 dias, em vez de 21,5, e cresce a cada dia) e, a partir de janeiro de 2027, as demais
   vagas do DS-B também vencem.
4. Saia e entre como Gestor: as abas Importar e Encaixes não aparecem e a API responde 403.

## Testes e qualidade

| Comando (na raiz) | O que roda | Precisa de banco? |
|---|---|---|
| `npm run test:unit` | `backend/tests/unit` — 136 testes | não |
| `npm run test:api` | `backend/tests/api` — 72 testes (Supertest + PostgreSQL) | sim |
| `npm run test:coverage` | unit + api com cobertura (`backend/coverage/`) | sim |
| `npm run lint` | ESLint do backend (src, tests, scripts) e do frontend | não |
| `npm run perf` | ensaio de desempenho CT22/CT23 (fora da CI) | sim, banco `*perf*` |

Cobertura mínima de 80% de linhas por módulo de regra (`backend/jest.config.js`); v1.0.0: 98,97% global; v1.0.1: 99,13% global (200 testes); v1.0.2: 208 testes (136 unitários + 72 de API).

### Banco de teste
Os testes de API **apagam** `Registro`, `Indicador` e `SugestaoEncaixe` antes de cada teste e só rodam
se o nome do banco contiver `test`. Crie `.env.test` na raiz (ignorado pelo git):
```
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/filavis_test
```
Depois: `DATABASE_URL=... npm run db:deploy && DATABASE_URL=... npm run db:seed && npm run test:coverage`.

### Desempenho (RNF004 — CT22 e CT23)
```bash
docker exec filavis-pg psql -U postgres -c "CREATE DATABASE filavis_perf;"
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/filavis_perf npm run db:deploy
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/filavis_perf npm run perf
```
Gera 10 lotes determinísticos de 10.000 linhas (`data/desempenho/`, não versionados), importa todos
(100.000 registros) e mede 30 consultas com filtros básicos e 30 com filtros condicionais. O resultado
da execução de referência está em `docs/evidencias/desempenho-ct22-ct23.json`.

## Dados sintéticos
- `data/ds-a.csv` + `ds-a.oraculo.json`: DS-A (7 registros, Cardiologia/UBS Centro).
- `data/ds-b.csv` + `ds-b.oraculo.json`: DS-B (29 registros; Cardiologia, Ortopedia e Dermatologia em
  UBS Centro e UBS Norte; competências 2026-09 e 2026-10), com oráculo e memória de cálculo.
- `backend/scripts/gerarDadosDesempenho.js`: DS-P10k / DS-P100k.
- `backend/prisma/cadastroReferencia.js`: disponibilidade de PRF-017, PRF-018, PRF-021 e PRF-033.

## Integração contínua
`.github/workflows/ci.yml` em todo push na `main` e em todo PR: gitleaks → `npm ci` → migrações e seed
num PostgreSQL 16 → lint → `test:coverage` → `next build` → artefato `coverage`.

## Casos de teste → arquivos
Os nomes dos testes começam com o ID do CT (`npx jest -t CT14` dentro de `backend/`).

| CT | Cenário | Arquivo(s) |
|---|---|---|
| CT01–CT08 | Importação aceita e lotes críticos rejeitados sem gravar nada | `unit/validador.test.js`, `api/importacoes.test.js` |
| CT09, CT18 | Horário fora da faixa: aviso e vaga inelegível | `unit/validador.test.js`, `unit/encaixe.test.js` |
| CT10 | Só obrigatórias/condicionais: informativo e filtros condicionais ocultos | `unit/validador.test.js`, `api/dashboard.test.js` |
| CT11–CT13 | Indicadores = oráculo; fila vazia não calculável; espera estimada | `unit/indicadores.test.js`, `api/dashboard.test.js` |
| CT14 | DS-B com unidade = UBS Norte = oráculo do recorte | `api/dashboard.test.js`, `unit/p4.test.js` |
| CT15–CT17, CT19 | Encaixe: sugestão, desempate, registrar/dispensar, cancelamento passado | `unit/encaixe.test.js`, `api/encaixes.test.js` |
| CT20, CT21 | 401/403 em todas as rotas; senha incorreta genérica | `api/autenticacao.test.js` |
| CT22, CT23 | Desempenho (10.000 linhas ≤ 15 s; p95 ≤ 2 s sobre 100.000) | `scripts/desempenho.js` (manual) |
| CT25 | Vaga vencida no instante da consulta não é sugerida | `unit/p4.test.js`, `api/p4.test.js` |
| T-11 | Falha injetada entre gravação e recálculo: rollback total | `api/p4.test.js` |
| DT-14 | Sessão expira após 30 min de inatividade | `api/p4.test.js`, `unit/p4.test.js` |
| CA-07, CA-08 | Concorrência (importações e decisões); ISO-8859-1, BOM e CRLF | `api/p4.test.js`, `unit/p4.test.js` |

## CSV mínimo
Obrigatórias: `id_registro, especialidade, unidade, data_solicitacao, status, competencia, vagas_ofertadas_periodo`
Condicionais: `data_agendada, data_atendimento` · Opcionais: `funcionario, sala, horario_agendado`
UTF-8 (com ou sem BOM), separador vírgula ou ponto e vírgula (detectado pelo cabeçalho), datas AAAA-MM-DD,
competência AAAA-MM, `horario_agendado` HH:MM (formato inválido gera aviso), até 5 MB.
Status `atendido` exige `data_atendimento` igual ou posterior a `data_solicitacao` (RN11).
Status: `aguardando`, `agendado`, `atendido`, `faltou`, `cancelado`.

## Endpoints
| Método e rota | Perfil | Observação |
|---|---|---|
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | — / qualquer | sessão expira após 30 min sem uso |
| `POST /api/importacoes` | REGULACAO | multipart `arquivo`; 201, 422 (rejeitado), 409 (`id_registro` já importado: relatório por linha no formato do 422, até 200 itens, com `truncado: true` quando há mais), 413 (> 5 MB) |
| `GET /api/dashboard` | qualquer | filtros: `especialidade, unidade, competenciaDe, competenciaAte, profissional, sala, horarioDe, horarioAte` |
| `GET /api/dashboard/filtros` | qualquer | opções e quais filtros condicionais existem nos dados |
| `GET /api/encaixes` | REGULACAO | vagas elegíveis, sugestão, critério e candidatas |
| `POST /api/encaixes/:vaga/registrar` / `dispensar` | REGULACAO | corpo `{ registroId }`; 409 se não for a sugestão vigente |
| `GET /api/encaixes/historico` | REGULACAO | trilha de auditoria (RNF010) |

## Limitações conhecidas
- Sessão em memória e cookie sem `secure`/HTTPS: adequado à demonstração local, não a uso real (DT-11).
- `FILAVIS_DATA_REFERENCIA` (somente demonstração) fixa o relógio da importação, do dashboard e do encaixe.
  Com ela, a espera estimada é igual à espera atual (a diferença entre a data de referência e o instante da
  consulta é zero), então o cenário "espera estimada = referência + dias decorridos" (CT13) só é demonstrável
  com o relógio real ou nos testes automatizados. O log de requisições continua com a hora real, mas
  `consultadoEm` do dashboard passa a mostrar a data fixa. A expiração de sessão (30 min) continua usando o
  relógio real.
- Reimportar um `id_registro` já gravado é rejeitado (409); o status não evolui por reimportação (DT-09).
- A lista de colunas sensíveis é fechada (P1 §10.3); nomes fora dela passam (CA-01).
- O critério de encaixe e a interpretação dos indicadores ainda não foram validados com uma equipe de regulação real (DT-04).
- Portal do paciente (RF006) e alertas configuráveis (RF005) estão fora do MVP.
- Filtros por profissional, sala e horário consideram apenas agendamentos (as solicitações aguardando não têm esses campos).
