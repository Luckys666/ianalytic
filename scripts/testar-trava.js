/* ============================================================
   testar-trava.js — TRAVA: a trava tem que travar

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   `dados/fila/`, o `ULTIMO.json` e o `data.js` são estado único da máquina:
   duas buscas ao mesmo tempo produzem um painel com produtos de uma e custos da
   outra, sem erro e sem aviso. A trava é a única exclusão mútua do produto — e
   a revisão de 16/08/2026 achou três buracos nela, todos silenciosos:

     · `tomar()` era ler-e-depois-escrever. Dois processos que começassem no
       mesmo instante liam `null` os dois e achavam que tinham a trava os dois.
     · `soltar()` apagava o lock de quem quer que fosse. O repositório tem UM
       lugar que toma e QUATRO que soltam; um refino em background terminando
       apagava o lock de uma esteira que estava rodando.
     · Quando a escrita falhava (pasta sem permissão, disco cheio), `tomar()`
       devolvia `true` em silêncio — a trava desligada sem nada na tela.

   O arquivo de lock deste teste é descartável, via JOOM_TRAVA_ARQ: nada aqui
   chega perto do lock real, que pode estar segurando uma busca de verdade.

       node scripts/testar-trava.js
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-trava-"));
var LOCK = path.join(tmp, "sub", ".teste.lock");
process.env.JOOM_TRAVA_ARQ = LOCK;      /* ANTES do require — ver trava.js */

var Trava = require("../nucleo/trava.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function limpar() { try { fs.unlinkSync(LOCK); } catch (e) {} }
function gravarLock(obj) {
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  fs.writeFileSync(LOCK, JSON.stringify(obj), "utf8");
}
function existeLock() { return fs.existsSync(LOCK); }
function donoDoLock() {
  try { return JSON.parse(fs.readFileSync(LOCK, "utf8")).pid; } catch (e) { return null; }
}

/* Um pid vivo que não é o meu: quem me lançou. */
var PID_ALHEIO = process.ppid;
var PID_MORTO = 2147483646;   /* fora da faixa usável em qualquer sistema */

try {
  console.log("\ntomar — uma por vez");

  limpar();
  conferir("pasta inexistente não impede (mkdir recursivo)", Trava.tomar("esteira"), true);
  conferir("e o lock é meu", donoDoLock(), process.pid);
  conferir("segunda tentativa com a trava ativa → recusa", Trava.tomar("outra"), false);
  conferir("e o dono não mudou", donoDoLock(), process.pid);

  console.log("\ntomar — lock de outro processo");

  if (!Trava.processoVivo(PID_ALHEIO)) {
    console.log("  ·    pulado: não há processo pai vivo para simular o dono alheio");
  } else {
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira alheia", em: Date.now() });
    conferir("dono vivo e no prazo → recusa", Trava.tomar("esteira"), false);
    conferir("e o lock continua sendo do outro", donoDoLock(), PID_ALHEIO);

    /* TTL estourado: o dono está vivo, mas há muito tempo. */
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira travada", em: Date.now() - 999 * 60000 });
    conferir("TTL estourado → toma", Trava.tomar("esteira"), true);
    conferir("e o lock passa a ser meu", donoDoLock(), process.pid);
  }

  limpar();
  gravarLock({ pid: PID_MORTO, dono: "esteira que morreu", em: Date.now() });
  conferir("lock órfão (dono morto) → toma", Trava.tomar("esteira"), true);
  conferir("e o lock passa a ser meu", donoDoLock(), process.pid);

  limpar();
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  fs.writeFileSync(LOCK, "isto não é json", "utf8");
  conferir("lock ilegível → toma (é lixo, não dono)", Trava.tomar("esteira"), true);

  console.log("\nsoltar — só o que é seu");

  limpar();
  Trava.tomar("esteira");
  conferir("solto o meu", Trava.soltar(), true);
  conferir("e o arquivo some", existeLock(), false);

  if (Trava.processoVivo(PID_ALHEIO)) {
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira alheia", em: Date.now() });
    conferir("NÃO solto o de outro que está vivo", Trava.soltar(), false);
    conferir("e o lock dele continua lá", existeLock(), true);
  }

  /* Lock inativo é lixo: qualquer um limpa, senão o cliente fica travado até
     alguém apagar o arquivo na mão. */
  limpar();
  gravarLock({ pid: PID_MORTO, dono: "esteira que morreu", em: Date.now() });
  conferir("solto o órfão (é lixo)", Trava.soltar(), true);
  conferir("e o arquivo some", existeLock(), false);

  console.log("\npassarPara — a posse muda de dono");

  limpar();
  Trava.tomar("esteira");
  Trava.passarPara(PID_MORTO, "refino de visão");
  conferir("o lock passou para o outro pid", donoDoLock(), PID_MORTO);
  /* Quem passou a posse não solta mais o que passou — mas aqui o novo dono
     está morto, então o lock é lixo e some. É o desenho: lock órfão não pode
     deixar ninguém travado. */
  conferir("e o órfão resultante é limpável", Trava.soltar(), true);

  console.log("\nTTL — um número inválido não pode desligar a trava");

  /* TTL_MIN é lido no require, então isto roda num processo à parte. Com o
     `|| 45` sozinho, JOOM_TRAVA_TTL_MIN=-5 passava: TTL negativo faz todo lock
     nascer estourado, e a trava deixa de travar sem dizer nada. */
  /* A IDADE do lock entra como parâmetro, e não "agora": a primeira versão
     gravava `em: Date.now()` e dependia de o filho demorar mais que o TTL para
     chegar ao `tomar()` — passava no Windows e reprovava no Linux, que é mais
     rápido. Teste que depende de quanto o computador demora não mede nada. */
  function ttlDoFilho(valor, idadeMs) {
    var r = cp.spawnSync(process.execPath, ["-e",
      "var T=require('" + path.join(__dirname, "..", "nucleo", "trava.js").replace(/\\/g, "\\\\") + "');" +
      "var fs=require('fs');" +
      "fs.mkdirSync(require('path').dirname(process.env.JOOM_TRAVA_ARQ),{recursive:true});" +
      "fs.writeFileSync(process.env.JOOM_TRAVA_ARQ, JSON.stringify(" +
      "{pid:process.ppid,dono:'x',em:Date.now()-" + Number(idadeMs || 0) + "}));" +
      "process.stdout.write(String(T.tomar('nova')));"
    ], {
      encoding: "utf8",
      env: Object.assign({}, process.env, { JOOM_TRAVA_TTL_MIN: valor, JOOM_TRAVA_ARQ: LOCK })
    });
    return String(r.stdout || "").trim();
  }

  limpar();
  conferir("TTL negativo é ignorado (lock de 1 min continua valendo)", ttlDoFilho("-5", 60000), "false");
  limpar();
  conferir("TTL vazio é ignorado", ttlDoFilho("", 60000), "false");
  limpar();
  conferir("TTL de 2 min libera um lock de 1 hora", ttlDoFilho("2", 3600000), "true");
  limpar();
  conferir("e segura um lock de 1 minuto", ttlDoFilho("2", 60000), "false");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("Sem trava, duas buscas escrevem o mesmo data.js — sem erro e sem aviso.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · uma busca por vez, e só o dono solta.");
