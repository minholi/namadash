// Apenas desenvolvimento local: lê variáveis do arquivo ".env".
// Em produção, o ambiente do container fornece as variáveis e nenhum .env é enviado.
if (process.env.NODE_ENV !== "production" && process.env.NODE_ENV !== "test") {
  try {
    process.loadEnvFile(".env");
  } catch {
    // sem .env: o app sobe em modo demonstração
  }
}
