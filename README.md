# namadash

Converse com os dados: a IA consulta uma fonte via **MCP** e monta dashboards ao lado do chat. As dashboards podem ser atualizadas, congeladas e versionadas.

A fonte é plugável: qualquer servidor MCP de dados somente leitura pode ser conectado por configuração. Sem MCP, o app roda com **dados simulados**.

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
| `npm run dev` | API e tela juntos |
| `npm run build` | Build de produção do front |
| `npm start` | Sobe o servidor (requer `dist/`) |
| `npm run typecheck` | Verificação de tipos |
| `npm test` | Testes com Vitest |
| `npm run db:generate` | Gera migração a partir do schema |

Antes de publicar, rode `npm run typecheck`, `npm test` e `npm run build`.

## Configuração

Copie `.env.example` para `.env` e preencha o que precisar. Sem `OPENAI_API_KEY`, o app roda em modo demonstração. O `.env` é ignorado pelo git.

Para usar uma fonte MCP:

```dotenv
DATA_SOURCE=mcp
MCP_PROFILE=auto
MCP_URL=https://exemplo.com/mcp
MCP_AUTH=bearer
MCP_TOKEN=...
```

- `MCP_AUTH=none` para servidores locais sem autenticação.
- `MCP_AUTH=bearer` com `MCP_TOKEN` para servidores com token fixo.
- `MCP_AUTH=oauth` entra no M3 (Metabase).
- `MCP_READ_TOOLS` e `MCP_QUERY_TOOLS` (listas separadas por vírgula) sobrescrevem a classificação automática de leitura/consulta.
- `MCP_TOKEN_KEY` precisa ter 32 bytes em base64 (`openssl rand -base64 32`) e é usada para criptografar tokens OAuth.

Na tela, clique no selo da fonte (por exemplo, "Dados simulados" ou "MCP") para ver as ferramentas descobertas, o que é leitura, o que alimenta dashboards e testar a conexão. A mesma informação fica em `GET /api/source`; o teste, em `POST /api/source/probe`.

### Metabase (OAuth)

O MCP nativo do Metabase só aceita OAuth. Configure:

```dotenv
DATA_SOURCE=mcp
MCP_PROFILE=metabase
MCP_URL=https://seu-metabase/api/metabase-mcp
MCP_AUTH=oauth
PUBLIC_URL=http://localhost:5173
MCP_SCOPES=agent:content:read agent:query:run agent:sql:run
# Em produção: MCP_TOKEN_KEY=... (openssl rand -base64 32)
```

Depois abra o app, clique no selo da fonte e em **Conectar**. O navegador vai para a tela de consentimento do Metabase; ao voltar, as ferramentas de leitura aparecem no diagnóstico. No desenvolvimento, se `MCP_TOKEN_KEY` não estiver definida, uma chave é criada em `.data/mcp-token.key`.

Os tokens OAuth ficam criptografados em `mcp_connections`. Se o acesso expirar e não puder ser renovado, a tela mostra "sem conexão" e basta conectar de novo.

Para testar sem credenciais, use o MCP oficial do Banco Mundial (Data360) em `https://maimcpext.worldbank.org/ext/data360/mcp`. Ele é público, somente leitura e traz indicadores econômicos e sociais. As ferramentas que alimentam dashboards são `data360_get_data`, `data360_summarize_data`, `data360_rank_countries` e `data360_compare_countries`; as demais `data360_*` servem para descobrir indicadores, países e metadados.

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

O perfil específico do Metabase (OAuth e ferramentas nativas) entra no M3. Veja o `TODO.md` e as regras no `AGENTS.md`.
