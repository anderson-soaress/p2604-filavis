"use client";

import { useCallback, useEffect, useState } from "react";
import { requisicao, enviarJSON, formatarData, formatarDataHora } from "../lib/api";

// UC-03 / RF009: vaga futura cancelada com disponibilidade comprovada → sugestão consultiva.
// A decisão é da equipe; nada é agendado nem enviado a sistema externo (ADR-03).
function CartaoVaga({ vaga, decidir, ocupado }) {
  return (
    <article className="vaga">
      <header>
        <div>
          <h3>{vaga.especialidade} · {vaga.unidade}</h3>
          <p className="muted">
            Vaga <code>{vaga.vagaId}</code> liberada por cancelamento · {formatarData(vaga.dataAgendada)}
            {vaga.horarioAgendado && ` às ${vaga.horarioAgendado}`}{vaga.funcionario && ` · ${vaga.funcionario}`}
          </p>
        </div>
      </header>
      {vaga.registroId ? (
        <>
          <p className="sugestao">Sugestão: solicitação <strong><code>{vaga.registroId}</code></strong></p>
          <p className="criterio"><span className="muted">Critério:</span> {vaga.criterio}</p>
          <ol className="candidatas" aria-label="Candidatas em ordem">
            {vaga.candidatas.map((c, i) => (
              <li key={c.registroId} className={i === 0 ? "primeira" : ""}>
                <code>{c.registroId}</code> <span className="muted">solicitada em {formatarData(c.dataSolicitacao)}</span>
              </li>
            ))}
          </ol>
          {vaga.totalCandidatas > vaga.candidatas.length &&
            <p className="muted">+ {vaga.totalCandidatas - vaga.candidatas.length} candidatas na fila desta especialidade.</p>}
          <div className="acoes">
            <button disabled={ocupado} onClick={() => decidir(vaga, "registrar")}>Registrar sugestão</button>
            <button disabled={ocupado} className="secundario" onClick={() => decidir(vaga, "dispensar")}>Dispensar e ver próxima</button>
          </div>
        </>
      ) : <p className="sem-encaixe">{vaga.mensagem}</p>}
    </article>
  );
}

export default function Encaixes({ aoErro, aoSucesso, versao }) {
  const [sugestoes, setSugestoes] = useState(null);
  const [decisoes, setDecisoes] = useState([]);
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [lista, hist] = await Promise.all([requisicao("/api/encaixes"), requisicao("/api/encaixes/historico")]);
      setSugestoes(lista.sugestoes);
      setDecisoes(hist.decisoes);
      aoSucesso?.(); // um erro global de carregamento anterior deixa de valer
    } catch (erro) { aoErro(erro); }
  }, [aoErro, aoSucesso]);

  useEffect(() => { carregar(); }, [carregar, versao]);

  async function decidir(vaga, acao) {
    setOcupado(true);
    try {
      const corpo = await enviarJSON(`/api/encaixes/${encodeURIComponent(vaga.vagaId)}/${acao}`, { registroId: vaga.registroId, vagaId: vaga.vagaId });
      setMensagem(acao === "registrar"
        ? `Sugestão ${vaga.registroId} registrada para a vaga ${vaga.vagaId}. ${corpo.observacao}`
        : `Candidata ${vaga.registroId} dispensada. ${corpo.proxima?.registroId ? `Próxima: ${corpo.proxima.registroId}.` : corpo.proxima?.mensagem}`);
    } catch (erro) {
      if (erro.status === 401) return aoErro(erro);
      setMensagem(erro.status === 409 ? "A sugestão mudou desde a última leitura; a lista foi atualizada." : erro.message);
    } finally {
      setOcupado(false);
      carregar();
    }
  }

  if (!sugestoes) return <section className="card"><p className="muted">Carregando encaixes…</p></section>;

  return (
    <>
      <section className="card">
        <h2>Encaixes em vagas canceladas</h2>
        <p className="muted">
          Somente vagas futuras liberadas por cancelamento, com horário comprovado no cadastro de referência.
          Faltas e conclusões antecipadas não geram encaixe. O sistema apenas sugere: nenhum agendamento é alterado.
        </p>
        {mensagem && <p className="aviso-acao" role="status">{mensagem}</p>}
        {sugestoes.length === 0
          ? <p className="sem-encaixe">Não há vagas ociosas elegíveis no momento.</p>
          : <div className="vagas">{sugestoes.map(v => <CartaoVaga key={v.vagaId} vaga={v} decidir={decidir} ocupado={ocupado} />)}</div>}
      </section>
      <section className="card">
        <h3>Trilha de auditoria</h3>
        {decisoes.length === 0 ? <p className="muted">Nenhuma decisão registrada.</p> : (
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>Data/hora</th><th>Decisão</th><th>Vaga</th><th>Solicitação</th><th>Usuário</th><th>Critério</th></tr></thead>
              <tbody>
                {decisoes.map(d => (
                  <tr key={d.id}>
                    <td>{formatarDataHora(d.criadoEm)}</td>
                    <td><span className={`selo ${d.decisao === "REGISTRADA" ? "ok" : "neutro"}`}>{d.decisao === "REGISTRADA" ? "Registrada" : "Dispensada"}</span></td>
                    <td><code>{d.vagaId}</code></td><td><code>{d.registroId}</code></td>
                    <td>{d.usuarioNome}</td><td className="muted">{d.criterio}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
