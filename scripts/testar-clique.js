/* ============================================================
   testar-clique.js — o que só o CLIQUE prova

       node scripts/testar-clique.js [http://127.0.0.1:8777]

   POR QUE ESTE ARQUIVO EXISTE E NÃO ESTÁ NO `npm run testar`

   Ele precisa de um painel NO AR com uma busca em disco — coisa que o CI não
   tem e não deve ter. Rodá-lo no conjunto seria uma trava que nunca roda, que
   é o defeito que este projeto já pagou caro.

   O que ele cobre é o que nenhuma trava de arquivo cobre: em 28/08/2026 eu
   entreguei o veredito humano tendo testado o endpoint por curl e conferido
   que os botões existiam no HTML. Não tinha clicado em nenhum. O painel deste
   projeto já quebrou três vezes exatamente aí — um `idDaBusca` indefinido, um
   par de fotos com cursor de lupa que não abria nada, um botão em destaque que
   não respondia. Todos passavam em qualquer teste que não fosse um clique.

   Sobe um Chromium com perfil temporário: não encosta no _browser_profile do
   projeto, não disputa lock e não precisa de login, porque o alvo é localhost.
   ============================================================ */

var path = require("path");
var os = require("os");
var fs = require("fs");
var { chromium } = require("playwright-core");
var CHROME = require("../nucleo/browser.js").exigirCaminho();

var ALVO = process.argv[2] || "http://127.0.0.1:8777";
var casos = 0, erros = 0;

function conferir(nome, valor, esperado) {
  casos++;
  var ok = JSON.stringify(valor) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + nome +
    (ok ? "" : "  → " + JSON.stringify(valor) + ", esperado " + JSON.stringify(esperado)));
}

(async function () {
  var perfil = fs.mkdtempSync(path.join(os.tmpdir(), "joom-clique-"));
  var ctx = await chromium.launchPersistentContext(perfil, {
    executablePath: CHROME, headless: true, viewport: { width: 1400, height: 900 }
  });
  var pg = ctx.pages()[0] || await ctx.newPage();
  var errosDaPagina = [];
  pg.on("pageerror", function (e) { errosDaPagina.push(String(e.message)); });

  /* O pedido de tarefa é INTERCEPTADO: o teste quer saber qual id sai da tela,
     não gastar minutos de IA rodando a conferência de verdade. */
  var tarefasPedidas = [];
  await pg.route("**/api/tarefa", async function (rota, req) {
    if (req.method() === "POST") {
      tarefasPedidas.push(JSON.parse(req.postData() || "{}").id);
      return rota.fulfill({ status: 200, contentType: "application/json",
        body: JSON.stringify({ ok: true, pedido: { id: "interceptado" } }) });
    }
    return rota.continue();
  });

  await pg.goto(ALVO + "/#buscar", { waitUntil: "networkidle", timeout: 60000 });
  await pg.waitForTimeout(3000);

  console.log("\no par de fotos abre grande e aceita o veredito");
  /* com o portão ligado os cards podem estar todos na lista de cortados */
  var abridores = pg.locator("button", { hasText: /^ver (os |o )/ });
  var quantos = await abridores.count();
  for (var i = 0; i < quantos; i++) {
    try { await abridores.nth(i).click(); await pg.waitForTimeout(500); } catch (e) {}
  }
  await pg.waitForTimeout(1000);

  var par = pg.locator(".supp__par--clicavel[data-produto][data-fornecedor]").first();
  if (!(await par.count())) {
    console.log("  --   nenhum par com dono nesta busca: o caminho do veredito não foi exercitado");
  } else {
    await par.click();
    await pg.waitForTimeout(700);
    conferir("o clique no par abre a lupa", await pg.locator(".lupa").count() > 0, true);

    var larguras = await pg.locator(".lupa__img").evaluateAll(function (ns) {
      return ns.map(function (n) { return Math.round(n.getBoundingClientRect().width); });
    });
    conferir("as duas fotos ficam do mesmo tamanho",
      larguras.length === 2 && larguras[0] === larguras[1], true);

    conferir("a lupa pergunta se é a mesma peça",
      await pg.locator(".lupa__pergunta").count() > 0, true);

    await pg.locator(".lupa__acao button", { hasText: "Sim, é a mesma peça" }).click();
    await pg.waitForTimeout(2500);
    var recado = String(await pg.locator(".lupa__recado").textContent() || "");
    conferir("e o veredito é gravado, com resposta na tela",
      /Confirmado por você/.test(recado), true);

    /* A lupa cobre a tela inteira: sem fechá-la, o clique seguinte bate nela
       e não no botão. O Esc é o mesmo caminho que a pessoa usa. */
    await pg.keyboard.press("Escape");
    await pg.waitForTimeout(500);
    conferir("e o Esc fecha a lupa", await pg.locator(".lupa").count(), 0);
  }

  console.log("\no botão da conferência dispara a tarefa certa");
  var b = pg.locator("#enriquecer");
  if (await b.isDisabled()) {
    conferir("sem nada a conferir, o botão não fica chamativo",
      /btn--ghost/.test(await b.getAttribute("class") || ""), true);
  } else {
    conferir("com algo a conferir, o botão fica em destaque",
      /btn--go/.test(await b.getAttribute("class") || ""), true);
    conferir("e o rótulo diz o verbo e o número",
      /Conferir as fotos/.test(await b.textContent() || ""), true);
    await b.click();
    await pg.waitForTimeout(1200);
    var ir = pg.locator("#enriquecer-ir");
    if (await ir.count()) { await ir.click(); await pg.waitForTimeout(1500); }
    /* refinar-visao é o refino binário que a esteira abandonou; conferir-ficha
       é o caminho padrão, e é ele que preenche a identidade que o portão pede */
    conferir("e roda a conferência por ficha, não o refino antigo",
      tarefasPedidas, ["conferir-ficha"]);
  }

  conferir("e nada disso estourou na página", errosDaPagina, []);

  await ctx.close();
  try { fs.rmSync(perfil, { recursive: true, force: true }); } catch (e) {}

  if (erros) {
    console.error("\n" + erros + " de " + casos + " casos falharam.");
    console.error("O painel já quebrou três vezes em coisas que só o clique revela.");
    process.exit(1);
  }
  console.log("\nTUDO VERDE · " + casos + " casos · o que só o clique prova.");
})().catch(function (e) {
  console.error("estourou: " + e.message.slice(0, 300));
  process.exit(1);
});
