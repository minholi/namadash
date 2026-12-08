# TODO — namadash

Escopo, decisões e ordem de implementação do namadash. O `AGENTS.md` descreve a arquitetura e as regras; este arquivo diz **o que** será feito e em **que ordem**.

## Visão

Um app de análise conversacional: a pessoa pergunta em português, a IA consulta dados por um servidor MCP e monta dashboards A2UI ao lado do chat. As dashboards podem ser atualizadas automaticamente, congeladas em uma versão, versionadas e reabertas.

A fonte de dados é plugável. Qualquer servidor MCP de dados pode ser conectado por configuração; o Metabase é o primeiro alvo real. Sem MCP configurado, o app roda com dados simulados.

## Objetivos da v1

- Conversar com a IA e receber respostas em streaming.
- Conectar em um servidor MCP de dados somente leitura.
- Montar, atualizar, congelar e versionar dashboards.
- Rodar localmente sem instalar banco e em container com PostgreSQL.
- Ter contrato de API tipado e documentado (OpenAPI).
- Ter testes confiáveis, sem chamar IA ou MCP reais.

## Fora do escopo da v1

- Autenticação de aplicação, cadastro, login, papéis e compartilhamento.
- Ferramentas MCP de escrita, criação, edição, exclusão, arquivamento ou envio.
- Consulta cruzada entre fontes na mesma conversa.
- Histórico de versões dos dicionários.
- Agendamento de atualização no servidor (cron/worker). A atualização é dirigida pelo cliente.
- PWA, service worker e modo offline.
- Aplicativo mobile nativo.
- Cobrança, cotas por cliente ou multi-tenant.

## Decisões fechadas

| Tema | Decisão |
|---|---|
| Runtime | Node.js 22+ |
| API | Hono 4 no Node |
| Contrato | Zod + `@hono/zod-openapi`; cliente TS gerado do OpenAPI |
| Front | React 18 + Vite + Tailwind + shadcn + TanStack Query + React Router |
| Banco | Drizzle; PGlite local; PostgreSQL quando `DATABASE_URL` existir |
| IA | OpenAI Responses API, com loop de ferramentas e streaming SSE |
| MCP | `@modelcontextprotocol/sdk`, Streamable HTTP; stdio como opção secundária |
| Fonte padrão | a semeada do `.env`; sem ela, `simulated` (schema `demo` em PGlite em memória) |
| Autenticação da v1 | E-mail + senha, sessão HttpOnly; primeiro usuário é admin |
| Dashboards | Componentes A2UI + `QueryDef { id, title, tool, args }` |
| Números | Sempre em snapshots versionados; nunca fixos no componente |
| Atualização | Intervalos permitidos: 5, 15, 30, 60, 360 e 1440 minutos, ou `null` (congelada) |
| Deploy | Docker, porta 8080, healthcheck e shutdown gracioso |

## Pendências de decisão

- [x] O repositório no GitHub será privado ou público? (privado: `minholi/namadash`)
- [ ] A instância do Metabase é OSS ou Pro/Enterprise? (define se o acesso headless por JWT será necessário depois)
- [ ] O usuário de teste tem permissão de SQL nativo e o `execute_sql` está habilitado no Metabase?
- [ ] A chave da OpenAI será própria do namadash ou a mesma já usada localmente?
- [ ] Haverá deploy contínuo na v1 ou apenas execução local + imagem Docker?

## Marcos

### M0 — Fundação

Objetivo: projeto roda, testa e builda vazio, com contrato e banco prontos.

- [x] `package.json` com scripts `dev`, `build`, `start`, `typecheck`, `test`, `test:watch`, `db:generate`
- [x] Configuração de TypeScript estrito, Vite, Tailwind, PostCSS e alias `@/`
- [x] Estrutura `src/` e `server/` conforme o `AGENTS.md`
- [x] Hono com `/api/health`, `/api/me` e `/api/config`
- [x] Middleware de erro, request id e logs estruturados
- [x] Drizzle + PGlite local + migração inicial
- [x] Tabelas: `conversations`, `messages`, `dashboards`, `dashboard_snapshots`, `mcp_connections`, `mcp_clients`, `ai_runs`
- [x] Índice único em `(dashboard_id, seq)`
- [x] OpenAPI em `/api/openapi.json` e documentação em `/api/docs`
- [x] Vitest configurado com banco em memória
- [x] Dockerfile com healthcheck e `SIGTERM`
- [x] `.env.example`, `.gitignore` e README curto
- [x] `AGENTS.md` e `TODO.md` revisados

**Aceite:** `npm run dev` abre a tela; `typecheck`, `test` e `build` passam; `/api/health` responde; migração roda sozinha no start.

**Concluído.** Versões principais: Node 22+ (testado no 26), Hono 4.13, `@hono/zod-openapi` 0.19, Zod 3.25 (exigido pelos pacotes A2UI), Drizzle 0.45, PGlite 0.6. Testes: 8 passando. A auditoria de dependências ganhou uma ressalva no M1 (ver nota abaixo).

### M1 — Produto completo com dados simulados

Objetivo: provar o produto de ponta a ponta sem depender de MCP nem de IA real.

- [x] `DataSource` `simulated` com schema `demo` e seed determinístico
- [x] CRUD de conversas e mensagens
- [x] Chat com SSE e eventos `text`, `status`, `dashboard`, `error`, `done`
- [x] Modo demonstração sem `OPENAI_API_KEY` (dashboard de exemplo)
- [x] Prompt do sistema com descrição da fonte e tabelas
- [x] Ferramentas do modelo: descrever dados, executar consulta, publicar dashboard
- [x] Validação de `publish_dashboard` (Zod, A2UI, placeholders, somente leitura)
- [x] Snapshot inicial ao publicar
- [x] Listagem, abertura e exclusão de dashboard
- [x] Atualização manual e automática no cliente
- [x] Congelar, salvar nova versão, renomear e excluir versão
- [x] Tela responsiva: lista de conversas, chat e dashboard
- [x] Tema claro/escuro
- [x] Testes de rotas, parâmetros, SQL somente leitura, componentes e snapshots

**Aceite:** é possível conversar, gerar uma dashboard de exemplo, filtrar, atualizar, congelar, versionar e apagar — tudo com dados simulados e sem chamar IA externa.

**Concluído.** 92 testes passando. Fluxo de demonstração verificado por HTTP e por captura de tela do app (dashboard com indicadores, linha, pizza, tabela e botão de aprofundamento).

**Ressalva de auditoria:** o `npm audit --omit=dev` reporta vulnerabilidades altas no Zod 3 transitivo dos pacotes `@a2ui/*` e de `@hono/zod-openapi` 0.19. Não há versão 3.x corrigida; a correção exige Zod 4, que os pacotes A2UI ainda não aceitam. Risco aceito enquanto o app não for exposto publicamente (a autenticação já entrou, mas o deploy público ainda não). Revisitar antes de publicar ou quando o A2UI suportar Zod 4. Alternativa futura: trocar o renderizador A2UI por um catálogo próprio com Zod 4.

### M2 — MCP genérico

Objetivo: conectar em qualquer servidor MCP de dados somente leitura.

- [x] Cliente MCP com transporte Streamable HTTP e reconexão
- [x] Suporte a `MCP_AUTH=none` e `MCP_AUTH=bearer`
- [x] Descoberta de ferramentas (`tools/list`) e cache por processo
- [x] Classificação leitura/escrita e allowlist configurável
- [x] Exposição das ferramentas de leitura ao modelo com schema real
- [x] Normalização de resultados para `{ columns, rows, truncated }`
- [x] `QueryDef` com `tool` + `args` e replay de consulta
- [x] Parâmetros interativos quando a ferramenta suportar
- [x] Prompt com instruções do servidor e catálogo de ferramentas
- [x] `GET /api/source`, `POST /api/source/probe` e diagnóstico na tela
- [x] Testes com um MCP falso em processo (ferramenta de leitura, ferramenta de escrita e resultados malformados)

**Aceite:** com um MCP de teste, o chat consulta, publica dashboard, atualiza e recusa qualquer ferramenta de escrita; a tela mostra as ferramentas descobertas.

**Concluído.** Cliente HTTP validado contra um servidor MCP real do SDK (teste de integração em porta efêmera), bearer enviado, descoberta, allowlist, normalização de tabelas (incluindo `cols`/`rows` em arrays), replay com `$param`, bloqueio de escrita e diagnóstico na tela. 113 testes passando.

### M3 — Perfil Metabase

Objetivo: conectar no MCP nativo do Metabase e operar de verdade.

- [x] Perfil `metabase` com OAuth (descoberta, registro dinâmico, PKCE e consentimento)
- [x] Rotas `POST /api/source/connect`, `GET /api/source/callback` e `POST /api/source/disconnect`
- [x] Tokens criptografados (AES-256-GCM) em `mcp_connections`
- [x] Escopos somente leitura: `agent:content:read`, `agent:query:run`, `agent:sql:run`
- [x] Renovação de token e reconexão quando expirar
- [x] Allowlist das ferramentas de leitura do Metabase
- [x] Suporte a `execute_sql` com `template_tag_values`
- [x] Suporte a `execute_query` (MBQL) e `run_saved_question` sem filtros dinâmicos
- [x] Instruções de uso no prompt (buscar métricas, navegar schema, aprender dialeto)
- [x] Diagnóstico mostrando perfil, conexão, ferramentas e escopos
- [x] Teste real contra a instância da equipe, documentado no README

**Concluído.** OAuth validado contra `metabase.educa.dev.br`; dashboard real do CRM da UNIPAR publicada (inscrições e matrículas da semana) e atualizada pelo app com a fonte correta. O refresh usa o token OAuth guardado e não expõe SQL nem segredo ao navegador.

**Aceite:** a pessoa clica em "Conectar", autentica no Metabase, pergunta, recebe uma dashboard com números reais e consegue atualizar/congelar.

### M3.5 — Múltiplas fontes (concluído)

Objetivo: sair do `.env` como configuração única e permitir várias fontes cadastradas na tela, com uma fonte por conversa.

- [x] Tabela `data_sources` e `source_id` em conversas/dashboards
- [x] Bootstrap do `.env` uma única vez, com backfill de conversas/dashboards antigos
- [x] Fonte `simulated` embutida e fonte `legacy` desativada para dashboards antigos
- [x] Registry com cache por `updated_at`, reload e fechamento de adapters
- [x] CRUD de fontes em `/api/sources`, com segredo criptografado e `hasSecret` (nunca o segredo)
- [x] OAuth por fonte, com callback próprio e alias no callback antigo para preservar a conexão da Metabase
- [x] Chat resolve a fonte pelo `source_id` da conversa
- [x] Refresh/freeze resolvem a fonte pelo `source_id` da dashboard
- [x] Tela `/fontes` com lista, cadastro, teste, conectar/desconectar, ativar/desativar, editar e excluir
- [x] Seletor de fonte para novas conversas e fonte visível no cabeçalho
- [x] Testes de cadastro, isolamento, conversas por fonte, bootstrap e backfill

**Aceite:** a Metabase existente continuou conectada sem novo consentimento; conversas/dashboards antigos foram ligados à fonte certa; uma conversa nova na Metabase conversa e atualiza dashboards com números reais.

### M3.6 — Dicionários de dados (concluído)

Objetivo: permitir que a equipe explique o significado dos dados em Markdown, por fonte, sem depender do MCP.

- [x] CRUD de `data_dictionaries` por fonte (título único, escopo, ativo, limite de 100 KB)
- [x] Página `/fontes/:id/dicionarios` com lista, editor e preview Markdown (GFM, sem HTML cru)
- [x] Upload de um ou vários `.md`, download e ativar/desativar
- [x] Injeção automática até 12.000 caracteres no prompt, rotulada como referência (não instrução)
- [x] Acima do teto: catálogo + ferramenta `read_data_dictionary` escopada à fonte
- [x] Testes de CRUD, isolamento por fonte, limites de injeção e prompt injection
- [x] Dashboard de catálogo visual com todos os componentes, acessível pela tela inicial

**Concluído.** Documento pequeno entra inteiro no prompt e a IA respondeu usando as regras da equipe sem consultar o Metabase; documento grande entra como catálogo e é lido por `read_data_dictionary`. O preview usa `react-markdown` + `remark-gfm`, sem HTML cru.

**Aceite:** cadastrar um dicionário da UNIPAR, perguntar usando uma definição da equipe e a IA escolher a tabela/regra correta.

### M4 — Hardening

Objetivo: deixar a v1 confiável e fácil de operar.

- [x] Rate limit por conversa e por processo
- [x] Teto de custo/tokens de IA por dia, configurável
- [x] `ai_runs` com modelo, tokens, latência, ferramentas e erros
- [x] Timeouts e limites de tamanho para chamadas MCP
- [x] Cliente TypeScript gerado do OpenAPI no front
- [x] Testes de contrato para respostas (campos internos nunca vazam)
- [x] Testes de SSE e cancelamento de requisição
- [x] Revisão de acessibilidade e responsividade
- [x] Scripts `db:backup` e `db:restore` para o PGlite, com proteção contra banco aberto
- [x] README com setup local, configuração de MCP, OAuth do Metabase e Docker
- [x] Imagem Docker publicada ou build documentado

**Aceite:** uso contínuo sem vazamento de segredo, com métricas visíveis e limites funcionando.

### M5 — Autenticação e autorização (concluído)

Objetivo: permitir publicar o app sem deixar fontes, segredos e conversas abertos.

- [x] Provedor local: e-mail + senha, hash `scrypt`
- [x] Tabelas `users` e `sessions`; sessão em cookie HttpOnly de 7 dias
- [x] Primeiro cadastro vira `admin` e herda os dados do usuário `local`
- [x] `currentUser()` real e rotas protegidas (401 sem sessão)
- [x] Papéis: `admin` gerencia fontes/dicionários; `member` usa o chat e as fontes
- [x] Tela de primeiro acesso e login; logout no cabeçalho
- [x] Testes de cadastro, login, logout, posse dos dados e bloqueio de membro
- [x] Criação de usuários pelo admin, com senha temporária
- [x] Troca da própria senha e reset pelo admin (sessões antigas encerradas)
- [x] Rate limit de login (5 falhas em 15 minutos)
- [x] Compartilhamento de conversas com níveis leitura/edição
- [x] Compartilhar dashboard por link público (congelado ou automático)
- [x] Compartilhar dashboard com pessoas específicas (somente leitura)
- [x] Convite por link de uso único (admin copia e envia)
- [ ] Envio do convite por e-mail
- [ ] Tokens MCP por pessoa
- [x] Auditoria de acesso e ações

**Aceite:** sem sessão, nenhuma rota de conversa/fonte responde; o primeiro admin acessa o acervo antigo; membros não alteram fontes.

### Depois da v1 — Compartilhamento e operação multiusuário

- [x] Convite de usuários e tela de administração
- [ ] Compartilhamento de conversas e dashboards
- [ ] Tokens MCP por pessoa
- [x] Auditoria de acesso e ações
- [ ] Reset de senha

## Critérios de aceite da v1

- [x] Roda localmente com `npm run dev` e sem banco externo.
- [x] Roda em Docker com PostgreSQL.
- [x] Conecta em um MCP genérico somente leitura.
- [x] Conecta no MCP do Metabase via OAuth.
- [x] Conversa com streaming e monta dashboards.
- [x] Atualiza, congela, versiona e exclui dashboards.
- [x] Nenhuma ferramenta de escrita acessível.
- [x] Nenhum segredo, SQL ou argumento interno chega ao navegador.
- [x] `typecheck`, `test` e `build` passam no CI/local.
- [x] Testes não chamam IA nem MCP reais.

## Backlog pós-v1

- Consulta cruzada entre fontes na mesma conversa.
- Histórico de versões e busca full-text nos dicionários.
- Catálogo de métricas e glossário por fonte.
- Agendamento de atualização no servidor e envio por e-mail.
- Comparação entre versões de uma dashboard.
- Comentários e anotações nas dashboards.
- PWA e modo offline.
- Telemetria de uso por ferramenta e por pergunta.
