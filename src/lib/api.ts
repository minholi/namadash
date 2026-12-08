export type ApiError = { error: string; issues?: { campo: string; mensagem: string }[] };

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const body = (await res.json().catch(() => null)) as (T & ApiError) | null;
  if (res.status === 401) window.dispatchEvent(new Event("namadash:unauthorized"));
  if (!res.ok) {
    const issue = body?.issues?.[0];
    const detail = issue ? ` (${issue.campo}: ${issue.mensagem})` : "";
    throw new Error(`${body?.error ?? `Não foi possível concluir o pedido (${res.status}).`}${detail}`);
  }
  return body as T;
}
