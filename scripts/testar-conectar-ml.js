/* Trava LUC-200: o pacote funciona sem autenticação do Mercado Livre. */
const fs = require("fs"), path = require("path"), assert = require("assert");
const raiz = path.join(__dirname, "..");
function conferir(base = raiz) {
  for (const nome of ["conectar-ml.js", "meli-auth.js"]) assert.ok(!fs.existsSync(path.join(base, "scripts", nome)), "login ML voltou: " + nome);
  const proibido = /ml-mcp-(?:tokens|config)|MELI_TOKEN|ml-conta\.json|meli-auth|conectar-ml|--meu-app|api\.mercadolibre\.com\/oauth/;
  function andar(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, ent.name);
      if (ent.isDirectory()) andar(f);
      else if (/\.js$/.test(f) && !/^(testar-|revisar\.)/.test(ent.name) && ent.name !== "servidor-de-teste.js") {
        const texto = fs.readFileSync(f, "utf8");
        // Bloqueios de segurança de arquivos antigos são permitidos; leitura nunca.
        const codigo = texto.replace(/\/\*[\s\S]*?\*\//g, "");
        assert.ok(!proibido.test(codigo), "autenticação ML voltou em " + f);
      }
    }
  }
  andar(path.join(base, "scripts"));
  andar(path.join(base, "nucleo"));
  for (const nome of ["server.js", "app.js", "instalar.js"]) {
    const codigo = fs.readFileSync(path.join(base, nome), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!proibido.test(codigo), "leitura/token ML voltou em " + nome);
  }
  const textos = ["README.md", "AGENTS.md", "CLAUDE.md", "docs/cliente/GUIA.md", "agente/skills/comecar/SKILL.md", "agente/skills/destravar/SKILL.md", "agente/skills/buscar-produto/SKILL.md"];
  const loginAntigo = /(?:Mercado Livre|ML) é opcional|oferec(?:e|er) a opcional|três conexões|login da Joom Pulse e o do\s+Mercado Livre|conta do Mercado Livre\*\* conectada/;
  for (const f of textos) {
    const arquivo = path.join(base, f);
    if (fs.existsSync(arquivo)) assert.ok(!loginAntigo.test(fs.readFileSync(arquivo, "utf8")), "texto oferece login ML removido: " + f);
  }

}
if (require.main === module) { conferir(process.argv[2] || raiz); console.log("APROVADO: sem login nem leitura de tokens ML"); }
module.exports = conferir;
