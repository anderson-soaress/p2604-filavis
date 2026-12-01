// UC-04 / RF010: verificação de credenciais (extraída de app.js, DT-10).
const bcrypt = require("bcrypt");

/**
 * Devolve o usuário público ({ id, nome, email, perfil }) ou null.
 * Para e-mail inexistente e senha errada o resultado é o mesmo (CT21).
 */
async function autenticar(prisma, email, senha) {
  if (!email || !senha) return null;
  const usuario = await prisma.usuario.findUnique({ where: { email: String(email) } });
  const senhaCorreta = usuario && await bcrypt.compare(String(senha), usuario.senhaHash);
  if (!senhaCorreta) return null;
  return { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil };
}

module.exports = { autenticar };
