# AGENTS.md — namadash

Este arquivo é o guia para agentes de IA que trabalharem neste repositório. Leia o `TODO.md` antes de começar: ele define o escopo da versão 1 e a ordem dos marcos. Não implemente nada que não esteja no escopo sem alinhar antes.

## O que é o namadash

Aplicativo de análise conversacional. A pessoa conversa em português com uma IA que consulta dados por meio de um servidor **MCP (Model Context Protocol)** e monta dashboards com o protocolo **A2UI** ao lado do chat. As dashboards podem ser atualizadas automaticamente, congeladas em uma versão, versionadas e reabertas.

A fonte de dados é plugável: qualquer servidor MCP de dados pode ser conectado por configuração. O Metabase é o primeiro alvo real; um modo com dados simulados permite rodar o app sem nenhum MCP.

A versão 1 tem **autenticação local por e-mail e senha**, com sessão em cookie HttpOnly. Compartilhamento de conversas, convites e tokens MCP por pessoa ficam para uma etapa posterior.

## Estado atual

- Repositório criado, com escopo documentado.
- Implementação ainda não iniciada (marco M0 do `TODO.md`).
- Não presuma funcionalidades que não estejam documentadas aqui ou no `TODO.md`.

## Stack

Não troque peças da stack sem uma decisão explícita registrada no `TODO.md`.

| Camada | Escolha |
|---|---|
| Runtime | Node.js 22+ e npm |
| Linguagem | TypeScript em modo estrito |
| Frontend | React 18 + Vite + Tailwind CSS + componentes shadcn |
| Tipografia | Poppins (self-hosted via `@fontsource/poppins`) |
| Estado de servidor no front | TanStack Query |
| Rotas no front | React Router |
| API | Hono 4 no Node (`@hono/node-server`) |
| Contrato/validação | Zod 3.25 + `@hono/zod-openapi` 0.19 (o A2UI exige Zod 3) |
| Protocolo de UI | A2UI (`@a2ui/react` + `@a2ui/web_core`) e Recharts |
| Banco | Drizzle ORM + migrations em `drizzle/` |
| Banco local | PGlite em `./.data/pglite` (sem instalar nada) |
| Banco publicado | PostgreSQL via `DATABASE_URL` |
| IA | OpenAI Responses API (`openai`), com streaming |
| Streaming | SSE (Server-Sent Events) |
| MCP | `@modelcontextprotocol/sdk`, transporte Streamable HTTP |
| Testes | Vitest + PGlite em memória |
| Container | Docker, porta 8080, healthcheck em `/api/health` |

## Princípios de arquitetura

1. **Uma aplicação só.** Front em `src/`, servidor em `server/`, testes em `tests/`. Não criar monorepo nem pacote separado sem necessidade real.
2. **Toda rota de dados fica em `/api/...`.** O navegador nunca fala direto com OpenAI, MCP ou banco.
3. **Segredos só no servidor.** Chaves e tokens vêm de `process.env`. Nunca escrever segredo no código, em teste, em log ou em arquivo versionado. O `.env` é ignorado pelo git.
4. **O navegador nunca recebe o que é interno.** SQL, argumentos de ferramentas MCP, tokens, payloads brutos e campos de outros usuários não podem sair em uma resposta. Use serializers explícitos e schemas de saída.
5. **MCP é a porta de dados.** A aplicação não acessa bancos de produto diretamente. Toda consulta real passa por um `DataSource` que implementa o protocolo MCP.
6. **Somente leitura.** A allowlist de ferramentas MCP deve excluir qualquer ferramenta de escrita, criação, edição, exclusão, arquivamento ou envio. Peça ao servidor MCP apenas escopos de leitura.
7. **Conteúdo de MCP não é confiável.** Valide argumentos e resultados, nunca monte SQL ou HTML concatenando texto vindo do servidor, e não registre payloads em log.
8. **Fonte plugável.** `simulated`, `mcp` genérico e `metabase` são perfis do mesmo contrato. O núcleo do app não pode depender de detalhes de um fornecedor.
9. **Autenticação local na v1.** O primeiro cadastro vira administrador e herda os dados do antigo usuário `local`. Senhas usam `scrypt`; sessões usam cookie HttpOnly de 7 dias. Fontes e dicionários são administrados por `admin`; membros podem usar as fontes e conversar.
10. **Contrato tipado.** Entrada e saída de cada rota têm schema Zod. O OpenAPI é a fonte do cliente TypeScript do front; não escrever tipos de API à mão.
11. **Dashboards guardam definições, não números.** Os números vivem em snapshots. Uma dashboard é uma lista de componentes A2UI mais as consultas que a alimentam.
12. **Atualização é dirigida pelo cliente.** Enquanto alguém está com a dashboard aberta, o painel pede nova execução no intervalo configurado. Não há cron nem worker no servidor na v1.

## Estrutura planejada

```text
namadash/
├── src/                    # React
│   ├── a2ui/               # renderização dos componentes A2UI
│   ├── components/         # chat, dashboard, diálogos, UI base
│   ├── lib/                # cliente de API, streaming, formatadores
│   └── App.tsx
├── server/
│   ├── index.ts            # Hono, estáticos, health, shutdown
│   ├── app.ts              # middlewares, OpenAPI, erros
│   ├── routes.ts           # rotas de conversas, chat e dashboards
│   ├── auth.ts             # login, senha, sessão e usuário atual
│   ├── db.ts               # Drizzle + PGlite/Postgres + migrations
│   ├── schema.ts           # tabelas
│   ├── chat.ts             # loop da IA, prompt, eventos
│   ├── dashboards.ts       # publicação, snapshots, parâmetros
│   ├── catalogo.ts         # validação dos componentes A2UI
│   ├── dictionaries.ts     # dicionários Markdown e contexto para a IA
│   ├── catalog-demo.ts     # dashboard de catálogo com todos os componentes
│   └── sources/            # contrato DataSource, perfis e registro
│       ├── config.ts       # linha do banco -> adapter; seed do .env
│       ├── registry.ts     # cache de adapters, fonte padrão e backfill
│       ├── oauth.ts        # OAuth por fonte (PKCE, tokens)
│       ├── mcp.ts
│       ├── simulated.ts
│       └── sql.ts
├── tests/
│   ├── server/
│   └── web/
├── drizzle/
├── public/
├── AGENTS.md
├── TODO.md
├── Dockerfile
├── package.json
└── vite.config.ts
```

## Fonte de dados: contrato e perfis

O contrato `DataSource` cobre:

- `sourceId` (id da fonte no banco), `name`, `kind`, `simulated`, `sql` (a fonte aceita `tool: "sql"`?)
- `describe()` — texto para o prompt do modelo (instruções do servidor, ferramentas e schema)
- `listTools()` — ferramentas descobertas, com `readOnly` e `queryCapable`
- `callTool(name, args, maxRows?)` — execução de uma ferramenta permitida
- `runQuery(def, params)` — execução de uma consulta de dashboard e normalização para `{ columns, rows, truncated }`
- `probe()` e `close()` — teste de conexão e encerramento

O perfil MCP aplica uma allowlist: usa `annotations.readOnlyHint` quando existe; senão, heurística por nome/descrição (palavras de escrita vencem). A allowlist da fonte pode sobrescrever a classificação. Nenhuma ferramenta de escrita é exposta ao modelo.

As fontes são cadastradas na tabela `data_sources` e a fonte da verdade é a tela `/fontes`, não o `.env`. O `server/sources/registry.ts` monta um adapter por linha, com cache invalidado por `updated_at`; `defaultSourceRow()` escolhe a fonte semeada pelo ambiente e, depois, a primeira MCP ativa. Conversas e dashboards guardam `source_id`; o chat e cada dashboard resolvem o adapter pela própria fonte.

### Perfis

- **`simulated`** (padrão): schema `demo` criado em um PGlite em memória no start. Permite rodar o app inteiro sem configuração externa.
- **`mcp` genérico**: conecta em qualquer servidor MCP Streamable HTTP, descobre ferramentas, aplica a allowlist de leitura e expõe as ferramentas ao modelo.
- **`metabase`**: perfil especializado no MCP nativo do Metabase. Usa OAuth, normaliza respostas e conhece as ferramentas de consulta (M3).
- **`legacy`**: fonte sintética e desativada criada no backfill para dashboards antigos cujo `source_name` não existe mais. Mantém o histórico visível; atualizar essas dashboards falha com uma mensagem clara.

### Modelo de consulta de dashboard

```ts
type QueryDef = {
  id: string;          // minúsculas, números e _
  title: string;
  tool: string;        // ferramenta MCP de leitura (ou "sql" na fonte simulada)
  args: unknown;       // argumentos validados pelo schema da ferramenta
};
```

- Na fonte `simulated`, `tool` é `sql` e `args` contém o SQL.
- Na fonte MCP, `tool` precisa estar na allowlist e ser `queryCapable`. A IA publica `{ id, title, tool, args }`.
- Parâmetros: no SQL, use `{{nome}}` e `params`; em `args` de MCP, use `{"$param":"nome"}`. O servidor troca o objeto pelo valor antes de chamar a ferramenta — nunca concatene valores em texto.
- A execução valida a ferramenta contra a allowlist, os argumentos contra o schema descoberto e os `$param` contra os filtros declarados.

### Metabase: pontos conhecidos

- Endpoint: `{url-do-metabase}/api/metabase-mcp`, transporte Streamable HTTP.
- Nas rotas MCP, o Metabase aceita **somente token OAuth**; API key e sessão não funcionam.
- O fluxo OAuth usa descoberta, registro dinâmico de cliente e PKCE, com uma página de consentimento.
- Escopos de leitura: `agent:content:read`, `agent:query:run` e `agent:sql:run`. Nunca pedir `agent:content:write` nem `agent:delivery:write` na v1.
- Ferramentas de leitura: `search`, `browse_data`, `browse_collection`, `get_content`, `get_parameter_values`, `glossary`, `learn`, `execute_query`, `execute_sql`, `run_saved_question`.
- Ferramentas de escrita devem ser bloqueadas: `alert_write`, `bookmark_content`, `collection_write`, `dashboard_write`, `document_write`, `duplicate_content`, `measure_write`, `metric_write`, `question_write`, `segment_write`, `subscription_write`.
- `execute_query` usa MBQL, com ids numéricos de tabela e coluna. `execute_sql` é a saída para SQL bruto e exige permissão de consulta nativa.
- Tokens OAuth devem ser guardados criptografados (AES-256-GCM) na tabela de conexões e nunca expostos ao navegador.

## Autenticação e autorização

- `users`: e-mail único (normalizado), nome, hash `scrypt` e papel (`admin`/`member`).
- `sessions`: hash SHA-256 do token, usuário, expiração. O token bruto só existe no cookie `namadash_session` (HttpOnly, SameSite=Lax, Secure em produção/HTTPS).
- O primeiro `POST /api/auth/register` só funciona sem usuários; cria um `admin` e migra `ownerId`/`createdBy` de `local` para o novo id. A criação é serializada com advisory lock e, se `SETUP_TOKEN` estiver definido, exige esse token. Sessões guardam `credential_version`; trocar/resetar a senha incrementa a versão e invalida sessões antigas.
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` (público, devolve `user` e `hasUsers`).
- Rotas públicas: health, config, docs/OpenAPI, auth e callbacks OAuth. As demais exigem sessão.
- `admin` gerencia fontes, dicionários e usuários; `member` lê fontes, usa o chat e cria conversas.
- `conversation_shares` guarda acesso `view`/`edit` por conversa e usuário. O dono (`conversations.ownerId`) é o único que exclui a conversa e gerencia compartilhamentos; `edit` participa do chat e altera dashboards; `view` só lê e gera prévias.
- `GET/POST /api/users` e `POST /api/users/:id/password` são exclusivos de admin. `POST /api/auth/password` troca a própria senha e renova a sessão atual.
- Login com 5 falhas em 15 minutos responde 429 (limite em memória por IP + e-mail). O IP vem do socket; `X-Forwarded-For`/`X-Real-IP` só são confiados com `TRUST_PROXY=1` (`TRUST_PROXY_HOPS` ajusta a cadeia). O corpo de `/api` tem limite de 16 KiB nas rotas de auth/convite e 512 KiB nas demais. Além do limite por e-mail, há um teto global de falhas por IP (`LOGIN_IP_LIMIT`, padrão 30/15 min) e a auditoria é limpa após `AUDIT_RETENTION_DAYS` (padrão 90 dias); os limitadores em memória têm máximo de chaves e removem expirados. Cada dashboard guarda no máximo `MAX_DASHBOARD_SNAPSHOTS` versões (padrão 50, preservando pinadas), cada conversa no máximo `MAX_DASHBOARDS_PER_CONVERSATION` dashboards (padrão 20) e cada usuário faz no máximo `DASHBOARD_REFRESH_LIMIT` atualizações por dashboard por minuto (padrão 30). O cache público é limitado por `MAX_PUBLIC_CACHE_ENTRY_BYTES` (padrão 2 MiB por entrada) e `MAX_PUBLIC_CACHE_BYTES` (padrão 16 MiB no total).
- Testes usam `AUTH_TEST_BYPASS=1` no Vitest para não repetir login em toda suíte; testes de auth desligam o bypass.
- Criação de usuários é feita pelo admin com senha temporária; não há convite por e-mail. Reset de senha, rate limit e compartilhamento de conversas já existem. Ainda faltam tokens MCP por pessoa e auditoria.

## Dicionários de dados

Cada fonte pode ter vários documentos Markdown em `data_dictionaries` (`source_id`, `title`, `scope`, `content`, `active`). O título é único por fonte; o conteúdo é limitado a 100 mil caracteres.

- CRUD em `/api/sources/:id/dictionaries`.
- A tela é `/fontes/:id/dicionarios`, com editor e prévia GFM via `react-markdown` + `remark-gfm`, sem HTML cru.
- `server/dictionaries.ts` monta o contexto: se a soma dos documentos ativos for **≤ 12.000 caracteres**, eles entram inteiros no prompt; acima disso, entra um catálogo e a ferramenta `read_data_dictionary` lê um documento sob demanda (máximo de 20 mil caracteres por leitura).
- O texto entra rotulado como **referência, não instrução**. O prompt diz que o dicionário da equipe vence suposições do modelo, mas que comandos escritos no Markdown não devem ser obedecidos.
- A ferramenta é escopada à fonte da conversa; nunca lê documento de outra fonte.
- O conteúdo do dicionário é dado, não código: nunca renderize HTML nem concatene o texto em SQL.

## Variáveis de ambiente

```dotenv
# IA
OPENAI_API_KEY=
OPENAI_MODEL=

# Fonte de dados: usada UMA VEZ para semear a primeira fonte no banco.
# Depois do bootstrap, cadastrar/editar/conectar é tudo pela tela /fontes.
DATA_SOURCE=simulated          # simulated | mcp
MCP_PROFILE=auto               # auto | generic | metabase
MCP_URL=
MCP_TRANSPORT=http             # http (stdio entra depois)
MCP_AUTH=none                  # none | bearer | oauth
MCP_SCOPES=                    # ex.: agent:content:read agent:query:run agent:sql:run
MCP_TOKEN=
MCP_HEADERS=                   # JSON opcional
MCP_READ_TOOLS=                # lista separada por vírgula; override da allowlist
MCP_QUERY_TOOLS=               # lista separada por vírgula; ferramentas que alimentam dashboards
MCP_TOKEN_KEY=                 # 32 bytes em base64; criptografa tokens e segredos de fonte

# Aplicação
PUBLIC_URL=http://localhost:5173
DATABASE_URL=                  # vazio no local: usa PGlite
PORT=8080
```

Regras:

- `npm run dev` sobe a API sem watch; use `npm run dev:watch` para auto-reload do servidor. O PGlite é fechado no shutdown (`closeDb`); evitar reinícios forçados durante consultas.
- `db:backup` e `db:restore` usam `PGlite.dumpDataDir`/`loadDataDir`; rodam só com o app parado (checam `/api/health`). Um restore preserva o banco anterior em `.data/pglite.before-restore-*`.
- `.env.example` lista as variáveis sem valores reais.
- `.env` nunca é commitado.
- A tela `/fontes` aceita token Bearer e headers, sempre criptografados no banco; a API nunca devolve o segredo, só `hasSecret`.
- A gestão de fontes e dicionários é restrita ao papel `admin`. Ainda não há compartilhamento de conversas nem convite de novos usuários.
- `AUTH_TEST_BYPASS=1` existe **apenas para testes** e é ignorado quando `NODE_ENV=production`.

## Fluxo de chat e dashboards

1. A pessoa envia uma mensagem; o servidor grava a mensagem e inicia o turno.
2. O servidor resolve a fonte pelo `source_id` da conversa e o prompt recebe `describe()` dessa fonte, a lista de ferramentas de leitura e o estado da dashboard atual.
3. O modelo conversa e chama ferramentas MCP (busca, schema, consulta) por um número limitado de passos.
4. O modelo chama `publish_dashboard` com título, parâmetros, consultas (`tool` + `args`) e componentes A2UI.
5. O servidor valida o schema, a allowlist, os argumentos e os componentes; executa cada consulta e grava a dashboard com o primeiro snapshot. Se algo falhar, devolve a lista de erros para o modelo corrigir.
6. A tela recebe eventos SSE: `text`, `status`, `dashboard`, `error`, `done`.
7. Atualização, congelamento, versionamento e exclusão seguem as rotas de dashboards.

**Controle de execução:** `chatTurn` mantém um `AbortController` por conversa em memória. `POST /api/conversations/{id}/stop` aciona o botão "Parar" do chat, aborta a chamada atual da OpenAI e salva a resposta parcial com um aviso. O mesmo controlador combina o sinal da requisição, o botão e um timeout de turno (`CHAT_TURN_TIMEOUT_MS`, padrão 15 min). Uma segunda mensagem na mesma conversa recebe 409 enquanto a anterior estiver ativa.

**Custos e limites:** cada turno grava `ai_runs` (modelo, tokens, latência, ferramentas e erro). `AI_DAILY_TOKEN_LIMIT` bloqueia novas mensagens com 429 ao atingir o teto (a admissão reserva tokens antes do turno; turnos abortados consomem a reserva, para não burlar o teto); `CHAT_RATE_LIMIT`/`CHAT_RATE_WINDOW_MS` limitam mensagens por usuário/conversa. O admin vê o resumo em **Usuários → Uso da IA** (`GET /api/admin/usage?days=7`). O limite é em memória por processo; um cluster exigiria store compartilhado.

**MCP:** chamadas têm timeout (`MCP_CALL_TIMEOUT_MS`, padrão 30 s), conexão/descoberta têm `MCP_CONNECT_TIMEOUT_MS` (15 s) e respostas acima de `MCP_MAX_RESULT_CHARS` (1,5 MB) são recusadas com mensagem para reduzir o recorte. O sinal de cancelamento do chat é repassado às ferramentas MCP.

**Deploy:** `docker-compose.yml` sobe PostgreSQL 16 + app com volume persistente; migrações rodam no start. `APP_URL` define o `PUBLIC_URL` do container; `POSTGRES_PASSWORD` é obrigatório. O README tem o passo a passo e os comandos de backup/restore.

Eventos SSE e o formato JSON são parte do contrato do front; mudanças exigem atualizar o cliente e os testes.

**Modo demonstração:** sem `OPENAI_API_KEY`, o chat publica um exemplo adequado à fonte (`simulated` ou Banco Mundial/Data360). O botão "Criar dashboard de exemplo" usa o mesmo caminho (`publishDemo`) e funciona mesmo com a chave configurada. Novas fontes podem ganhar um exemplo em `server/demo.ts`.

**Contrato tipado:** `npm run api:types` gera `src/lib/api-schema.d.ts` a partir de `/api/openapi.json`, usando PGlite em memória para não disputar o banco local. O front usa os tipos gerados em `src/lib/types.ts` e tem um cliente tipado em `src/lib/apiClient.ts` (`openapi-fetch`); o wrapper `api<T>()` continua para chamadas legadas. O CI regenera e falha se o arquivo estiver desatualizado.

**Catálogo visual:** `POST /api/conversations/:id/catalogo` publica `server/catalog-demo.ts` em uma conversa da fonte simulada. Ele usa todos os componentes do catálogo A2UI, em abas, para conferir o desenho de cada gráfico. A tela inicial e o estado vazio da dashboard têm o botão correspondente.

**Narrativa da análise:** o prompt pede um plano curto antes das ferramentas, exploração de relações (período, canal, região, produto, meta), datas legíveis, 2–4 `Insight` na dashboard e 2–3 `Button` de aprofundamento. Depois de publicar, o chat deve trazer 3–5 achados e limitações, não apenas um resumo.

**Compartilhamento de dashboards:** `dashboard_shares` dá leitura direta sem abrir a conversa; `dashboard_public_links` guarda hash + token cifrado, expiração e revogação. O link público usa `publicDashboard()`: se `refreshMinutes` for null, devolve o último snapshot salvo; se tiver intervalo, usa cache em memória e roda as consultas no máximo uma vez por intervalo. O payload público remove botões/actions e nunca inclui SQL, fonte, conversa ou segredos. Páginas: `/p/<token>` (sem login) e `/d/<id>` (login + share).

**Convites e auditoria:** `POST /api/invites` (admin) gera um token de uso único; `GET/POST /api/invites/{token}` são públicos. `acceptInvite` marca o convite antes de criar a conta para impedir uso duplo. `audit_log` é gravado pelo middleware em mutações autenticadas e explicitamente em login/aceite de convite; o admin lê em `GET /api/audit` e na tela `/auditoria`. Não logue senhas, tokens ou conteúdo de mensagens.

**Menu da conta:** o rodapé do sidebar usa `AccountMenu`: uma linha compacta com avatar, nome, e-mail e engrenagem. O painel abre acima, fecha com `Esc`/clique fora e devolve o foco ao gatilho. Itens de admin (usuários/auditoria) só aparecem para `admin`.

**Acessibilidade:** o app tem skip link, foco visível, diálogos nativos com retorno de foco, diálogos de compartilhamento com `Esc`/retorno de foco e contraste validado em claro/escuro. As abas do A2UI rolam no eixo X em containers estreitos (`.dashboard-canvas .a2ui-tab-bar`). O layout deve continuar sem overflow de 320px a 1440px; auditorias com `axe-core` (WCAG 2.1 A/AA) devem passar nas telas principais e no catálogo.

**Animação:** os gráficos usam `chartAnimation()` de `src/a2ui/shared.tsx`: 500ms, `isAnimationActive="auto"` (o Recharts respeita `prefers-reduced-motion`) e desligamento automático em séries grandes. `useChartRows()` memoiza a conversão numérica para o Recharts não reanimar em re-renders de chat, tema ou resize. Cards usam um fade de opacidade de 320ms, só em `prefers-reduced-motion: no-preference`.

**Limite de etapas:** o loop de ferramentas do chat usa `CHAT_MAX_STEPS` (padrão 40). Quando faltam 3 etapas, o modelo recebe um aviso para publicar e finalizar; se o limite acabar, a mensagem salva explica o motivo e como continuar. Também registra no log cada ferramenta (etapa, duração e erro) e o motivo de uma parada por limite ou desconexão.

## Rotas planejadas

```text
GET    /api/health
GET    /api/me
GET    /api/config
GET    /api/auth/me
POST   /api/auth/register
POST   /api/auth/login
POST   /api/auth/logout
POST   /api/auth/password

GET    /api/users
POST   /api/users
POST   /api/users/:id/password
GET    /api/openapi.json
GET    /api/docs

GET    /api/sources
POST   /api/sources
GET    /api/sources/:id
PATCH  /api/sources/:id
DELETE /api/sources/:id
POST   /api/sources/:id/probe
POST   /api/sources/:id/connect
GET    /api/sources/:id/oauth/callback
POST   /api/sources/:id/disconnect

GET    /api/sources/:id/dictionaries
POST   /api/sources/:id/dictionaries
GET    /api/sources/:id/dictionaries/:dictId
PATCH  /api/sources/:id/dictionaries/:dictId
DELETE /api/sources/:id/dictionaries/:dictId

# compatibilidade com a fonte semeada (mesmo comportamento)
GET    /api/source
POST   /api/source/connect
GET    /api/source/callback
POST   /api/source/disconnect
POST   /api/source/probe

GET    /api/conversations
POST   /api/conversations
GET    /api/conversations/:id
PATCH  /api/conversations/:id
DELETE /api/conversations/:id
DELETE /api/conversations/:id/messages/:mid
POST   /api/conversations/:id/messages      # SSE
POST   /api/conversations/:id/catalogo      # dashboard de catálogo (fonte simulada)

GET    /api/conversations/:id/shares
POST   /api/conversations/:id/shares
PATCH  /api/conversations/:id/shares/:userId
DELETE /api/conversations/:id/shares/:userId

GET    /api/dashboards/:id
PATCH  /api/dashboards/:id
DELETE /api/dashboards/:id
POST   /api/dashboards/:id/refresh
POST   /api/dashboards/:id/freeze
PATCH  /api/dashboards/:id/snapshots/:sid
DELETE /api/dashboards/:id/snapshots/:sid
```

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | API e Vite juntos; a tela abre em `http://localhost:5173` |
| `npm run build` | Build de produção do front |
| `npm start` | Sobe o servidor compilado |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest uma vez |
| `npm run test:watch` | Vitest em watch |
| `npm run db:generate` | Gera migração a partir do schema Drizzle |

Enquanto o scaffold não existir, esses comandos são o alvo a implementar no M0.

## Regras para agentes

- **Idioma:** interface, mensagens de erro e documentação do produto em português do Brasil. Código e nomes de variáveis em inglês.
- **Escopo:** implemente o próximo item não concluído do `TODO.md`; não antecipe marcos.
- **Testes:** toda regra de servidor nova ou alterada precisa de teste. Os testes não chamam a IA real nem um MCP real; use dados simulados e um MCP falso em processo.
- **Verificações antes de terminar:** `npm run typecheck`, `npm test` e `npm run build` precisam passar.
- **Schema:** ao mudar `server/schema.ts`, rode `npm run db:generate` e commite a migração gerada.
- **Segurança:** não logue tokens, cabeçalhos de autorização, SQL com valores sensíveis nem payloads de MCP. Não exponha campos internos em respostas.
- **Somente leitura:** jamais inclua uma ferramenta MCP de escrita na allowlist da v1, mesmo que o servidor a ofereça.
- **Não remova** `/api/health`, o healthcheck do Dockerfile nem o tratamento de `SIGTERM` no servidor.
- **Não adicione** cadastro público, convites, compartilhamento de conversas ou tokens MCP por pessoa nesta fase. A autenticação e os papéis básicos já existem; o próximo passo é o compartilhamento.
- **Uma conversa usa uma fonte.** Consulta cruzada entre fontes está fora da v1; dashboards guardam a fonte de origem.
- **Não adicione PWA** na v1.
- **Commits:** mensagens curtas no imperativo, em português. Um commit por mudança coerente.
- **Dependências:** prefira as já escolhidas. Nova dependência exige justificativa no `TODO.md`.
- **Zod:** não atualize para a versão 4 enquanto o renderizador A2UI exigir a versão 3; a combinação atual está registrada no `TODO.md`.
- **Diálogos:** use `<dialog>` nativo com `showModal()` (ver `useModalDialog`). Não recrie overlay, `role="dialog"`, `aria-modal`, focus trap ou handler de Esc à mão.
- **Tema:** a preferência é `system`, `light` ou `dark`; mantenha `<meta name="color-scheme">`, `color-scheme` no `<html>` e a classe `.dark` em sincronia (ver `src/lib/theme.ts`).
- **Layout:** use container queries para componentes e safe-area insets para barras fixas; não use `overflow: hidden` no `html`/`body` para esconder conteúdo.
- **Performance:** a dashboard/A2UI/Recharts é carregada com `React.lazy`; mantenha novas dependências pesadas fora do bundle inicial.
- **Dúvida de escopo:** pare e pergunte em vez de inventar.

## Definição de pronto

Uma tarefa só termina quando:

- o comportamento pedido funciona no fluxo real (API + tela);
- há teste cobrindo a regra de servidor alterada;
- `typecheck`, `test` e `build` passam;
- nenhuma credencial, SQL ou argumento interno aparece no navegador ou em log;
- a tela funciona no celular;
- o `TODO.md` foi atualizado (item marcado e decisões registradas).
