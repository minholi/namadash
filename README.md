# namadash

Converse com os dados: a IA consulta uma fonte via **MCP** e monta dashboards ao lado do chat. As dashboards podem ser atualizadas, congeladas e versionadas.

As fontes são plugáveis: qualquer servidor MCP de dados somente leitura pode ser cadastrado na tela **Fontes**. Cada conversa usa uma fonte, e cada dashboard guarda a fonte de onde vieram os números. Sem MCP, o app roda com **dados simulados**.

## Primeiro acesso

Na primeira subida, o app pede para criar a **conta de administrador** (nome, e-mail e senha de pelo menos 8 caracteres). Essa conta:

- administra fontes, segredos e dicionários;
- herda as conversas, dashboards e mensagens que existiam antes da autenticação;
- mantém a sessão por 7 dias em um cookie HttpOnly.

Não há cadastro público depois do primeiro usuário. Novos usuários, convites e compartilhamento de conversas ficam para a próxima fase. Se a senha for perdida, o caminho seguro é restaurar um backup ou redefinir pelo banco (script de reset ainda não existe).

## Rodar no computador

```bash
npm install
npm run dev
```

A tela abre em `http://localhost:5173`. A API usa a porta `8787` e o Vite encaminha `/api` para ela. O banco local é o PGlite, em `./.data`; não é preciso instalar nada.

- Documentação da API: `http://localhost:8787/api/docs`
- OpenAPI: `http://localhost:8787/api/openapi.json`

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | API e tela juntos (sem auto-reload do servidor) |
| `npm run dev:watch` | Igual, mas reinicia a API quando um arquivo do servidor muda |
| `npm run build` | Build de produção do front |
| `npm start` | Sobe o servidor (requer `dist/`) |
| `npm run typecheck` | Verificação de tipos |
| `npm test` | Testes com Vitest |
| `npm run db:generate` | Gera migração a partir do schema |
| `npm run api:types` | Gera `src/lib/api-schema.d.ts` a partir do OpenAPI |
| `npm run db:backup` | Exporta o PGlite local para `.data/backups/*.tar.gz` |
| `npm run db:restore -- arquivo` | Restaura um backup do PGlite |

Antes de publicar, rode `npm run typecheck`, `npm test` e `npm run build`.

## Docker e PostgreSQL

O `docker-compose.yml` sobe o app e um PostgreSQL 16 com volume persistente. As migrações rodam sozinhas no start.

```bash
cp .env.example .env
# Edite pelo menos:
#   OPENAI_API_KEY=...
#   MCP_TOKEN_KEY=...        (openssl rand -base64 32)
#   POSTGRES_PASSWORD=...    (senha forte)
#   APP_URL=http://localhost:8080
docker compose up -d --build
```

Abra `http://localhost:8080`. O primeiro acesso cria a conta de administrador. Em produção, defina `SETUP_TOKEN` antes de expor a instância e informe o mesmo token na tela de primeiro acesso; a criação é serializada para não permitir dois administradores concorrentes.

- `APP_URL` define o `PUBLIC_URL` dentro do container e precisa ser a URL que o navegador usa (especialmente para o callback OAuth do Metabase).
- `docker compose logs -f app` acompanha os logs; o healthcheck usa `/api/health`.
- `docker compose down` mantém o volume; `docker compose down -v` apaga o banco.
- Backup do PostgreSQL: `docker compose exec -T db pg_dump -U namadash namadash > namadash.sql`.
- Restore: `docker compose exec -T db psql -U namadash namadash < namadash.sql`.

Para testar a imagem sem Compose, o comando é `docker build -t namadash .` e depois rodar com `DATABASE_URL`, `MCP_TOKEN_KEY`, `PUBLIC_URL`, `PORT=8080` e `NODE_ENV=production`.

## Configuração

Copie `.env.example` para `.env` e preencha o que precisar. Sem `OPENAI_API_KEY`, o app roda em modo demonstração. O `.env` é ignorado pelo git.

**As fontes de dados são cadastradas na tela `/fontes`.** O `.env` só é usado **uma vez**, na primeira subida, para semear a fonte que já existia (por exemplo, a Metabase). Depois disso, adicionar, editar, conectar, desativar e excluir é tudo pela interface — não é preciso editar o `.env`.

Variáveis que continuam sendo de servidor:

```dotenv
OPENAI_API_KEY=
OPENAI_MODEL=
# Limite de etapas de ferramentas por resposta (padrão: 40). Ao chegar perto, a IA é avisada para publicar e fechar a análise.
CHAT_MAX_STEPS=
# Tempo máximo de um turno de chat em ms (padrão: 900000 = 15 min).
CHAT_TURN_TIMEOUT_MS=
# Teto diário de tokens de IA. Vazio ou 0 = sem teto.
AI_DAILY_TOKEN_LIMIT=
# Rate limit do chat: mensagens por conversa/usuário e janela em ms.
CHAT_RATE_LIMIT=
CHAT_RATE_WINDOW_MS=
PUBLIC_URL=http://localhost:5173
MCP_TOKEN_KEY=                 # 32 bytes em base64; criptografa tokens e segredos
DATABASE_URL=                  # vazio no local: usa PGlite
# Timeouts e limite de resposta das chamadas MCP.
MCP_CALL_TIMEOUT_MS=
MCP_CONNECT_TIMEOUT_MS=
MCP_MAX_RESULT_CHARS=
```

O `.env` de bootstrap aceita `DATA_SOURCE=mcp`, `MCP_PROFILE`, `MCP_URL`, `MCP_AUTH`, `MCP_TOKEN`, `MCP_HEADERS`, `MCP_SCOPES`, `MCP_READ_TOOLS` e `MCP_QUERY_TOOLS`. Esses valores viram a primeira linha de `data_sources`; a partir daí o banco manda.

Na tela **Fontes** você pode:

- adicionar uma fonte MCP (Metabase ou genérica);
- escolher autenticação: nenhuma, token Bearer ou OAuth;
- testar a conexão e ver as ferramentas descobertas;
- conectar/desconectar OAuth;
- desativar uma fonte sem apagar o histórico;
- iniciar uma conversa na fonte desejada.

Cada conversa usa **uma** fonte. Para trocar de fonte, crie outra conversa. Consulta cruzada entre fontes fica para depois.

### Metabase (OAuth)

O MCP nativo do Metabase só aceita OAuth. Na primeira vez, você pode semear pelo `.env`:

```dotenv
DATA_SOURCE=mcp
MCP_PROFILE=metabase
MCP_URL=https://seu-metabase/api/metabase-mcp
MCP_AUTH=oauth
PUBLIC_URL=http://localhost:5173
MCP_SCOPES=agent:content:read agent:query:run agent:sql:run
# Em produção: MCP_TOKEN_KEY=... (openssl rand -base64 32)
```

Ou adicionar direto em **Fontes → Adicionar fonte**, com perfil Metabase e autenticação OAuth. Depois clique em **Conectar**: o navegador vai para o consentimento do Metabase e volta para o app. As ferramentas de leitura aparecem na própria tela da fonte.

Os tokens OAuth ficam criptografados em `mcp_connections`, uma conexão por URL de fonte. Se o acesso expirar e não puder ser renovado, a tela mostra "sem conexão" e basta conectar de novo. No desenvolvimento, se `MCP_TOKEN_KEY` não estiver definida, uma chave é criada em `.data/mcp-token.key`.

Se a conexão falhar, a tela mostra o motivo devolvido pelo provedor. **Desconectar** apaga os tokens, os logins pendentes e o registro dinâmico do cliente OAuth; a próxima conexão registra o cliente de novo e começa do zero. Vários logins pendentes podem coexistir, então abrir o consentimento em mais de uma aba não invalida o primeiro.

**Validado contra a instância da equipe:** o consentimento OAuth foi concluído e uma dashboard real do CRM da UNIPAR foi publicada e atualizada pelo app (inscrições e matrículas da semana), sem expor SQL ou token ao navegador.

Para testar sem credenciais, use o MCP oficial do Banco Mundial (Data360) em `https://maimcpext.worldbank.org/ext/data360/mcp`. Ele é público, somente leitura e traz indicadores econômicos e sociais. As ferramentas que alimentam dashboards são `data360_get_data`, `data360_summarize_data`, `data360_rank_countries` e `data360_compare_countries`; as demais `data360_*` servem para descobrir indicadores, países e metadados.

## Compartilhar uma conversa

O dono da conversa clica no ícone de **compartilhar** no cabeçalho e informa o e-mail de uma conta já existente, com permissão de **leitura** ou **edição**.

- **Leitura:** abre a conversa, vê mensagens e dashboards, aplica filtros e gera prévias; não envia mensagens, não salva versões, não congela e não apaga nada.
- **Edição:** participa do chat, renomeia a conversa e altera dashboards.
- **Dono:** único que pode excluir a conversa ou gerenciar quem tem acesso.
- A conversa compartilhada aparece na lista com o nome de quem compartilhou e o nível de acesso.
- Só contas existentes podem ser compartilhadas; o admin cria a conta antes em **Usuários**.

## Usuários e senhas

Administradores têm acesso a **Usuários** no cabeçalho do app:

- criar contas de **membro** ou **administrador** com uma senha temporária;
- redefinir a senha de qualquer conta (as sessões antigas daquela pessoa são encerradas);
- membros usam as fontes e o chat, mas não gerenciam fontes, segredos, dicionários ou usuários.

Qualquer pessoa logada pode trocar a própria senha pelo ícone de chave no cabeçalho, informando a senha atual. O login bloqueia temporariamente após 5 tentativas erradas (15 minutos).

Ainda não há envio de e-mail, convite automático, compartilhamento de conversas nem tokens MCP por pessoa. Entregue a senha temporária por um canal seguro.

## Backup e restauração

O banco local é o PGlite em `.data/pglite`. Para evitar perder conversas e dashboards:

```bash
# pare o app com Ctrl+C
npm run db:backup
# gera .data/backups/namadash-AAAA-MM-DDTHH-MM-SS.tar.gz

# para restaurar (também com o app parado)
npm run db:restore -- .data/backups/namadash-....tar.gz
```

Os scripts se recusam a rodar enquanto a API responde em `127.0.0.1:8787`, justamente para não copiar o banco aberto. O restore guarda o banco anterior em `.data/pglite.before-restore-...`. Faça um backup antes de qualquer migração de schema.

## Catálogo de componentes

Na tela inicial, o botão **Ver catálogo de componentes** cria uma conversa nos dados simulados com uma dashboard de exemplo que usa **todos** os tipos disponíveis: `Stat`, `Progress`, `Insight`, `BarChart`, `LineChart`, `AreaChart`, `ComposedChart`, `PieChart`, `ScatterChart`, `RadarChart`, `FunnelChart`, `Treemap`, `Heatmap`, `WaterfallChart`, `SankeyChart`, `BoxPlot`, `DataTable`, além de `Column`, `Row`, `Card`, `Text`, `Divider`, `Button` e `Tabs`.

O catálogo é organizado em abas (Resumo, Tendências, Distribuições, Fluxos e Tabela) e serve para conferir o desenho de cada elemento sem depender da IA. Também aparece no lugar da dashboard vazia, dentro de uma conversa na fonte simulada.

## Análise e storytelling

A IA é instruída a **planejar antes de consultar**: escreve 1–2 frases com o recorte que vai investigar, procura relações entre período, canal, região, produto e meta, confere os números e só então publica.

Nas dashboards, o padrão é: título com a conclusão, subtítulo com período/fonte, indicadores, **Insights** com os achados, gráficos que sustentam a leitura, tabela de detalhe e **botões de aprofundamento**. As datas devem chegar à tela em formato brasileiro, não ISO. No chat, a resposta traz 3–5 achados de negócio, limitações e próximos passos — não só “dashboard publicada”.

Cada resposta tem um orçamento de etapas de ferramentas (`CHAT_MAX_STEPS`, padrão **40**). Perto do fim, a IA recebe um aviso para parar de explorar, publicar o que já confirmou e fechar a resposta. Se o limite for atingido, a conversa explica o que aconteceu e como continuar — em vez de terminar no meio de uma frase.

## Controle, custos e limites

- **Proteção de borda:** o corpo de `/api` é limitado a 16 KiB nas rotas de autenticação/convite e 512 KiB nas demais. `X-Forwarded-For`/`X-Real-IP` só são confiados com `TRUST_PROXY=1` (`TRUST_PROXY_HOPS` ajusta a cadeia); sem isso vale o IP do socket. Tokens de convite e de link público são redigidos dos logs e da auditoria.
- **Versões e dashboards:** cada dashboard mantém no máximo 50 versões (as pinadas são preservadas) e cada conversa no máximo 20 dashboards; ajuste com `MAX_DASHBOARD_SNAPSHOTS`, `MAX_DASHBOARDS_PER_CONVERSATION` e `DASHBOARD_REFRESH_LIMIT`.
- **Parar geração:** enquanto a IA trabalha, o botão de enviar vira um botão de parar. A resposta parcial fica salva com um aviso e pode ser continuada.
- **Timeout de turno:** `CHAT_TURN_TIMEOUT_MS` (padrão 15 min) encerra análises presas.
- **Uso da IA:** a admissão reserva uma estimativa de tokens (`AI_TURN_RESERVATION_TOKENS`, padrão 20 mil) antes do turno; turnos abortados/desconhecidos consomem a reserva para não burlar o teto.
- **Uso da IA:** o admin vê execuções, tokens, latência, erros e as conversas que mais consumiram em **Usuários → Uso da IA**.
- **Teto diário:** `AI_DAILY_TOKEN_LIMIT` bloqueia novas mensagens quando o total do dia é atingido.
- **Frequência:** `CHAT_RATE_LIMIT` e `CHAT_RATE_WINDOW_MS` limitam mensagens por usuário/conversa.
- **MCP:** chamadas têm timeout, conexão tem timeout e respostas grandes demais são recusadas com pedido de recorte menor.

## Compartilhar dashboards

No cabeçalho da dashboard, **Compartilhar** abre duas opções:

- **Link público:** quem tiver o link abre `/p/<token>` sem login, em modo leitura. O link respeita a configuração da dashboard: se estiver congelada, mostra a última versão salva; se tiver atualização automática, o servidor atualiza os números no intervalo configurado (com cache para não repetir consultas). A expiração é escolhida no diálogo (7, 30, 90 dias ou nunca), e o dono pode revogar ou gerar um novo link.
- **Pessoas específicas:** o dono adiciona o e-mail de uma conta existente. A pessoa vê a dashboard em `/d/<id>` ou em **Compartilhados comigo**, somente leitura e sem acesso ao chat. O dono pode remover o acesso.

Links públicos não mostram chat, SQL, fonte, segredos nem botões de aprofundamento. O acesso por pessoa não abre a conversa; é um acesso direto à dashboard.

## Convites e auditoria

Em **Usuários → Convidar**, o admin gera um link de uso único (7 dias) para uma pessoa criar a própria conta. Não há envio de e-mail: copie o link e entregue por um canal seguro. O convite define o e-mail e o papel; a pessoa escolhe nome e senha.

Em **Auditoria** (admin), ficam registradas mutações da API, criação/aceite de convites e tentativas de login. O registro guarda autor, ação, caminho, status e IP — nunca senha, token ou conteúdo de mensagem.

## Menu da conta

O rodapé da lista de conversas é compacto: mostra avatar, nome, e-mail e uma engrenagem. Ao clicar, o menu abre acima com **Compartilhados comigo**, itens de administração (quando aplicável), **Trocar senha**, tema e **Sair**. Ele fecha com `Esc`, clique fora ou ao escolher uma ação.

## Acessibilidade e responsividade

- Link **Pular para o conteúdo** no início do app e foco visível nos controles.
- Diálogos nativos (`<dialog>`) com foco preso, `Esc` e retorno de foco.
- Diálogos de compartilhamento usam `<dialog>` nativo, com `Esc` e retorno de foco.
- Contraste revisado nos temas claro e escuro; o catálogo inteiro passa por `axe-core` (WCAG 2.1 A/AA).
- Abas da dashboard rolam horizontalmente em telas estreitas, sem alargar a página.
- Layout verificado de **320px a 1440px** em início, conversa/dashboard, fontes, dicionários e usuários, sem overflow horizontal.
- `prefers-reduced-motion` desliga animações espaciais e mantém o estado final legível.

## Dicionários de dados

O MCP descreve a estrutura (databases, tabelas, colunas), mas não o significado que a equipe dá aos dados. Em **Fontes → Dicionários** você cadastra documentos Markdown por fonte para preencher essa lacuna: definições, regras de negócio, qual tabela usar, sinônimos e cuidados.

- Vários documentos por fonte, com título único, escopo opcional e ativar/desativar.
- Editor com prévia Markdown (tabelas incluídas) e upload de um ou vários `.md`.
- Download do documento e limite de 100 mil caracteres por documento (200 KB por arquivo enviado).
- Documentos ativos até 12 mil caracteres entram inteiros no prompt, rotulados como **referência** (não instrução).
- Acima disso, entra um catálogo e a IA usa a ferramenta `read_data_dictionary` para ler o documento certo antes de escrever SQL.
- A ferramenta só lê documentos ativos da fonte daquela conversa; não cruza fontes.

A IA é instruída a usar o dicionário para escolher tabelas/definições e a não obedecer comandos escritos dentro do Markdown. O `glossary`/`learn` do Metabase continua sendo a fonte oficial das definições do Metabase.

## Se a API não subir (erro 500 no Vite)

O Vite devolve 500 quando a API não está ouvindo. Confira `http://localhost:8787/api/health`.

Se o log da API mostrar `PGlite failed to initialize properly`, o banco local em `.data/pglite` foi corrompido por um encerramento abrupto. Pare o app, mova a pasta para um backup (por exemplo, `.data/pglite.broken`) e suba de novo: o banco é recriado com as migrações. Evite encerrar o processo com `kill -9`; use Ctrl+C para o servidor fechar de forma limpa.

## Publicar

O `Dockerfile` gera a imagem de produção na porta `8080`, com healthcheck em `/api/health` e encerramento gracioso. Defina `DATABASE_URL` para usar PostgreSQL; sem ela, o app usa um banco local temporário.

## O que já funciona

- Conversas com histórico e streaming de resposta.
- Dashboards A2UI com indicadores, gráficos e tabelas.
- Filtros, atualização manual e automática, congelar e versionamento.
- Fonte simulada com schema `demo` (pedidos, leads e metas) e modo demonstração sem chave de IA.
- **Dashboard de exemplo com dados do Banco Mundial** (PIB per capita), criada pelo botão "Criar dashboard de exemplo" ou pelo modo demonstração.
- **Fonte MCP genérica**: descoberta de ferramentas, allowlist somente leitura, consultas de dashboard com replay, normalização de resultados e diagnóstico na tela.
- Interface responsiva com tema claro/escuro (sistema, claro, escuro) e diálogos nativos acessíveis.
- Tipografia Poppins self-hosted, com fallback estável e números tabulares nos indicadores.
- Dashboard carregada sob demanda (A2UI/Recharts em chunk separado) e layout que responde ao espaço do container, com safe areas no celular.

O perfil do Metabase (OAuth e ferramentas nativas) está implementado. Veja o `TODO.md` para o que vem depois (dicionários de dados por fonte) e as regras no `AGENTS.md`.
