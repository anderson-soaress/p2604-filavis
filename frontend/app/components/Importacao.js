"use client";

import { useState } from "react";
import { requisicao, formatarDataHora } from "../lib/api";

const ROTULO = { critico: "Erro crítico", aviso: "Aviso", informativo: "Informativo" };

// RF001.4: relatório com linha, campo, mensagem e gravidade de cada inconsistência.
function Relatorio({ resultado }) {
  const { aceito, corpo } = resultado;
  const erros = corpo?.erros || [];
  return (
    <div className={`relatorio ${aceito ? "ok" : "rejeitado"}`} role="status">
      <h3>{aceito ? "Lote aceito" : "Lote rejeitado"}</h3>
      <p>
        {aceito
          ? <>{corpo.quantidade} registros gravados e indicadores recalculados. Nova data de referência: <strong>{formatarDataHora(corpo.dataReferencia)}</strong>.</>
          : <>{corpo?.mensagem || corpo?.erro} Corrija o arquivo e envie o lote inteiro de novo.</>}
      </p>
      {corpo?.resumo && (
        <p className="resumo-gravidade">
          <span className="selo critico">{corpo.resumo.critico} críticos</span>
          <span className="selo aviso">{corpo.resumo.aviso} avisos</span>
          <span className="selo info">{corpo.resumo.informativo} informativos</span>
        </p>
      )}
      {corpo?.truncado && (
        <p className="muted">Exibindo os {erros.filter(e => e.gravidade === "critico").length} primeiros de {corpo.resumo.critico} conflitos.</p>
      )}
      {erros.length > 0 && (
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>Linha</th><th>Campo</th><th>Gravidade</th><th>Mensagem</th></tr></thead>
            <tbody>
              {erros.map((e, i) => (
                <tr key={i}>
                  <td className="num">{e.linha === 1 ? "cabeçalho" : e.linha}</td>
                  <td><code>{e.campo}</code></td>
                  <td><span className={`selo ${e.gravidade === "informativo" ? "info" : e.gravidade}`}>{ROTULO[e.gravidade]}</span></td>
                  <td>{e.mensagem}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Importacao({ aoImportar, aoErro }) {
  const [arquivo, setArquivo] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);

  async function enviar(evento) {
    evento.preventDefault();
    if (!arquivo) return;
    const form = new FormData();
    form.append("arquivo", arquivo);
    setEnviando(true);
    setResultado(null);
    try {
      const corpo = await requisicao("/api/importacoes", { method: "POST", body: form });
      setResultado({ aceito: true, corpo });
      aoImportar();
    } catch (erro) {
      if (erro.status === 401) return aoErro(erro);
      setResultado({ aceito: false, corpo: erro.dados || { erro: erro.message } });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="card">
      <h2>Importar CSV</h2>
      <p className="muted">
        Esquema mínimo: <code>id_registro, especialidade, unidade, data_solicitacao, status, competencia, vagas_ofertadas_periodo</code>;
        condicionais <code>data_agendada, data_atendimento</code>; opcionais <code>funcionario, sala, horario_agendado</code>.
        UTF-8, separador vírgula ou ponto e vírgula, datas AAAA-MM-DD, até 5 MB. Qualquer erro crítico rejeita o lote inteiro e nada é gravado.
      </p>
      <form onSubmit={enviar} className="form-importacao">
        <input type="file" accept=".csv,text/csv" aria-label="Arquivo CSV" onChange={e => setArquivo(e.target.files?.[0] || null)} />
        <button type="submit" disabled={!arquivo || enviando}>{enviando ? "Validando…" : "Validar e importar"}</button>
      </form>
      {resultado && <Relatorio resultado={resultado} />}
    </section>
  );
}
