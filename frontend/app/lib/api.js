// Cliente HTTP da API (HTTP/JSON com cookie de sessão, ADR-02(a)).
// A interface não recalcula indicadores: só consome os endpoints (ADR-02, QP-03).
export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

export class ErroApi extends Error {
  constructor(mensagem, status, dados) {
    super(mensagem);
    this.status = status;
    this.dados = dados;
  }
}

export async function requisicao(caminho, opcoes = {}) {
  const resposta = await fetch(`${API}${caminho}`, { credentials: "include", ...opcoes });
  const dados = resposta.status === 204 ? null : await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new ErroApi(dados?.erro || dados?.mensagem || "Não foi possível concluir a operação.", resposta.status, dados);
  }
  return dados;
}

export const enviarJSON = (caminho, corpo) => requisicao(caminho, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo)
});

export function paraQuery(filtros) {
  const params = new URLSearchParams();
  Object.entries(filtros).forEach(([chave, valor]) => { if (valor) params.set(chave, valor); });
  const texto = params.toString();
  return texto ? `?${texto}` : "";
}

// Formatação pt-BR. Datas de calendário (AAAA-MM-DD) estão em UTC no banco.
export const formatarData = valor => (valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
export const formatarDataHora = valor => (valor ? new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
export const formatarNumero = (valor, casas = 1) => (valor === null || valor === undefined
  ? null
  : Number(valor).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }));
