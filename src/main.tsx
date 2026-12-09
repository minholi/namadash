import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-500.css";
import "@fontsource/poppins/latin-600.css";
import "@fontsource/poppins/latin-700.css";
import App from "./App";
import { DictionariesPage } from "./components/DictionariesPage";
import { SourcesPage } from "./components/SourcesPage";
import { UsersPage } from "./components/UsersPage";
import { AuditPage } from "./components/AuditPage";
import { InvitePage } from "./components/InvitePage";
import { PublicDashboardPage } from "./components/PublicDashboardPage";
import { SharedDashboardPage } from "./components/SharedDashboardPage";
import { SharedWithMePage } from "./components/SharedWithMePage";
import { clearAccountCache, fetchAuthState } from "./lib/queryCache";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

// Um 401 encerra a identidade: nada do usuário anterior pode sobreviver no cache.
window.addEventListener("namadash:unauthorized", () => {
  clearAccountCache(queryClient);
  queryClient.setQueryData(["auth"], (old: { hasUsers?: boolean } | undefined) => ({
    user: null,
    hasUsers: old?.hasUsers ?? true,
  }));
});

// Em qualquer rota, a troca de conta (inclusive em outra aba) limpa os dados da conta anterior.
function SessionWatcher({ children }: { children: React.ReactNode }) {
  const client = useQueryClient();
  const auth = useQuery({
    queryKey: ["auth"],
    queryFn: () => fetchAuthState(client),
    retry: false,
    refetchOnWindowFocus: true,
  });
  // Uma troca de conta remonta a árvore de rotas: nenhum estado local de página
  // (diálogos, rascunhos, formulários com token) sobrevive à identidade anterior.
  const identity = auth.data?.user?.id ?? "anon";
  return <React.Fragment key={identity}>{children}</React.Fragment>;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <SessionWatcher>
        <BrowserRouter>
        <Routes>
          <Route path="/" element={<App />} />
          <Route path="/c/:id" element={<App />} />
          <Route path="/fontes" element={<SourcesPage />} />
          <Route path="/fontes/:id/dicionarios" element={<DictionariesPage />} />
          <Route path="/usuarios" element={<UsersPage />} />
          <Route path="/auditoria" element={<AuditPage />} />
          <Route path="/convite/:token" element={<InvitePage />} />
          <Route path="/p/:token" element={<PublicDashboardPage />} />
          <Route path="/d/:id" element={<SharedDashboardPage />} />
          <Route path="/compartilhados" element={<SharedWithMePage />} />
          </Routes>
        </BrowserRouter>
      </SessionWatcher>
    </QueryClientProvider>
  </React.StrictMode>,
);
