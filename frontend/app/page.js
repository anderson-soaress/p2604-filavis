"use client";

import { useCallback, useEffect, useState } from "react";
import { requisicao, enviarJSON } from "./lib/api";
import Dashboard from "./components/Dashboard";
import Importacao from "./components/Importacao";
import Encaixes from "./components/Encaixes";

const ROTULO_PERFIL = { GESTOR: "Gestor", REGULACAO: "Equipe de regulação" };

// RF011: o menu mostra só as funções do perfil. O controle real está na API (401/403);
// esconder o menu é só conveniência (CQ-06).
const ABAS = [
  { id: "dashboard", nome: "Dashboard", perfis: ["GESTOR", "REGULACAO"] },
  { id: "importar", nome: "Importar CSV", perfis: ["REGULACAO"] },
  { id: "encaixes", nome: "Encaixes", perfis: ["REGULACAO"] }
];

function Login({ aoEntrar, aviso }) {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function entrar(evento) {
    evento.preventDefault();
    setEnviando(true);
    setErro("");
    try {
      const dados = await enviarJSON("/api/auth/login", { email, senha });
      aoEntrar(dados.usuario);
    } catch (e) {
      setErro(e.message); // mensagem genérica (CT21)
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="login">
      <section className="card">
        <h1>FilaVis</h1>
        <p className="muted">Indicadores de filas de consultas e exames especializados</p>
        {aviso && <p className="aviso-acao">{aviso}</p>}
        <form onSubmit={entrar} className="form-login">
          <label className="campo"><span>E-mail</span><input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
          <label className="campo"><span>Senha</span><input type="password" autoComplete="current-password" value={senha} onChange={e => setSenha(e.target.value)} required /></label>
          <button type="submit" disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
        </form>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <p className="muted pequeno">Contas sintéticas de demonstração: ver README. Dados exclusivamente sintéticos.</p>
      </section>
    </main>
  );
}

export default function Home() {
  const [usuario, setUsuario] = useState(null);
  const [verificado, setVerificado] = useState(false);
  const [aba, setAba] = useState("dashboard");
  const [versao, setVersao] = useState(0);
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    requisicao("/api/auth/me")
      .then(dados => setUsuario(dados.usuario))
      .catch(() => {})
      .finally(() => setVerificado(true));
  }, []);

  // Sessão expirada ou ausente (401) → volta ao login com aviso (UC-04, 4a).
  const tratarErro = useCallback(erroApi => {
    if (erroApi.status === 401) {
      setUsuario(null);
      setAviso(erroApi.message === "Sessão expirada." ? "Sua sessão expirou após 30 minutos sem uso. Entre novamente." : "Entre para continuar.");
      return;
    }
    setErro(erroApi.message);
  }, []);
  // Carregamento bem-sucedido em Dashboard/Encaixes: o erro global anterior some sozinho.
  const limparErro = useCallback(() => setErro(""), []);

  async function sair() {
    try { await requisicao("/api/auth/logout", { method: "POST" }); } catch { /* sessão já encerrada */ }
    setUsuario(null);
    setAviso("");
    setAba("dashboard");
  }

  if (!verificado) return null;
  if (!usuario) return <Login aviso={aviso} aoEntrar={u => { setUsuario(u); setAviso(""); setErro(""); setAba("dashboard"); }} />;

  const abas = ABAS.filter(a => a.perfis.includes(usuario.perfil));
  return (
    <>
      <header className="topo">
        <div className="marca">FilaVis</div>
        <nav aria-label="Seções">
          {abas.map(a => (
            <button key={a.id} className={a.id === aba ? "aba ativa" : "aba"} aria-current={a.id === aba ? "page" : undefined}
              onClick={() => { setAba(a.id); setErro(""); }}>{a.nome}</button>
          ))}
        </nav>
        <div className="usuario">
          <span>{usuario.nome}<small>{ROTULO_PERFIL[usuario.perfil]}</small></span>
          <button className="secundario" onClick={sair}>Sair</button>
        </div>
      </header>
      <main>
        {erro && <p className="erro" role="alert">{erro}</p>}
        {aba === "dashboard" && <Dashboard aoErro={tratarErro} aoSucesso={limparErro} versao={versao} />}
        {aba === "importar" && <Importacao aoErro={tratarErro} aoImportar={() => setVersao(v => v + 1)} />}
        {aba === "encaixes" && <Encaixes aoErro={tratarErro} aoSucesso={limparErro} versao={versao} />}
      </main>
    </>
  );
}
