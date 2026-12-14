"use strict";
// Os dados chegam criptografados (AES-GCM) e só abrem com a senha, aqui no aparelho. Nada é enviado para lugar nenhum.
const $ = (s) => document.querySelector(s);
const GUARDA = "painel-chave";
const ABAS = [["agenda", "Agenda"], ["producao", "Produção"], ["roteiros", "Roteiros"], ["metas", "Metas"]];
const DIAS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const FUSO = "America/Sao_Paulo";
let dados = null;
let aba = "agenda";
let canal = null;

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const guarda = {
  ler() { try { return JSON.parse(localStorage.getItem(GUARDA)); } catch { return null; } },
  gravar(v) { try { localStorage.setItem(GUARDA, JSON.stringify(v)); } catch { /* navegação privada */ } },
  apagar() { try { localStorage.removeItem(GUARDA); } catch { /* idem */ } },
};

async function buscar() {
  const r = await fetch(`dados.json?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" });
  if (!r.ok) throw new Error("sem-dados");
  return r.json();
}
async function chaveDaSenha(senha, p) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes(p.sal), iterations: p.it }, base, 256));
}
async function abrir(crua, p) {
  const k = await crypto.subtle.importKey("raw", crua, "AES-GCM", false, ["decrypt"]);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(p.iv) }, k, bytes(p.dados))));
}

/* ---------- montar elementos sem innerHTML ---------- */
function el(tag, props, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "cor") e.style.background = v;
    else if (k === "larg") e.style.width = v;
    else e.setAttribute(k, v);
  }
  const itens = filhos.flat().filter((f) => f != null && f !== false);
  // texto solto numa linha de detalhes vira <span>, para o espaço entre eles valer
  e.append(...(e.className === "sob" ? itens.map((f) => (typeof f === "string" ? el("span", {}, f) : f)) : itens));
  return e;
}
const fmt = (o) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, ...o });
const hora = (d) => fmt({ hour: "2-digit", minute: "2-digit" }).format(d);
const chaveDia = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(d);
function nomeDia(d) {
  const dif = Math.round((Date.parse(chaveDia(d)) - Date.parse(chaveDia(new Date()))) / 864e5);
  const data = fmt({ weekday: "long", day: "numeric", month: "long" }).format(d);
  if (dif === 0) return `Hoje, ${data}`;
  if (dif === 1) return `Amanhã, ${data}`;
  return data[0].toUpperCase() + data.slice(1);
}
const num = (n) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: n < 100 ? 1 : 0 }).format(n);
const semTags = (t) => t.replace(/\s#\S+/g, "").trim();
const canais = () => dados.canais.filter((c) => !canal || c.nome === canal);
const seloCanal = (c) => el("span", { class: "canal" }, el("span", { class: "cor", cor: c.cor }), c.nome);
const grupo = (titulo, ...conteudo) => el("section", { class: "grupo" }, el("h2", {}, titulo), ...conteudo);
const vazio = (t) => el("p", { class: "vazio" }, t);

function porDia(itens, linha) {
  const dias = new Map();
  for (const i of itens.sort((a, b) => a.d - b.d)) {
    const k = chaveDia(i.d);
    if (!dias.has(k)) dias.set(k, []);
    dias.get(k).push(i);
  }
  return [...dias.values()].map((l) => grupo(nomeDia(l[0].d), ...l.map(linha)));
}

/* ---------- telas ---------- */
function telaAgenda() {
  const agora = Date.now();
  const itens = canais().flatMap((c) => c.agenda.filter((v) => v.quando).map((v) => ({ ...v, c, d: new Date(v.quando) })));
  const futuros = itens.filter((v) => v.situacao === "agendado" && +v.d > agora);
  const esperando = itens.filter((v) => v.situacao !== "agendado").sort((a, b) => a.d - b.d);
  const passou = itens.filter((v) => v.situacao === "agendado" && +v.d <= agora);
  const noAr = canais().flatMap((c) => c.no_ar.filter((v) => v.quando).map((v) => ({ ...v, c, d: new Date(v.quando) })))
    .concat(passou).sort((a, b) => b.d - a.d).slice(0, 10);
  const linha = (v) => el("div", { class: "item" },
    el("span", { class: "hora" }, hora(v.d)),
    el("div", {},
      el("div", { class: "titulo" }, semTags(v.titulo)),
      el("div", { class: "sob" }, seloCanal(v.c), v.tipo === "short" ? "Short" : "Vídeo longo",
        el("span", { class: "selo certo" }, "agendado"))));
  return [
    esperando.length ? grupo("Esperando você aprovar na Vila", ...esperando.map((v) => el("div", { class: "item largo" },
      el("div", { class: "titulo" }, semTags(v.titulo)),
      el("div", { class: "sob" }, seloCanal(v.c), v.tipo === "short" ? "Short" : "Vídeo longo")))) : null,
    ...(futuros.length ? porDia(futuros, linha) : [grupo("Próximos vídeos", vazio("Nada agendado. Os vídeos entram aqui assim que ficam prontos."))]),
    noAr.length ? grupo("Já no ar", ...noAr.map((v) => el("div", { class: "item largo" },
      el("div", { class: "titulo" }, semTags(v.titulo)),
      el("div", { class: "sob" }, seloCanal(v.c), fmt({ day: "2-digit", month: "2-digit" }).format(v.d),
        v.views != null && `${num(v.views)} views`,
        v.link && /^https:\/\//.test(v.link) && el("a", { href: v.link, target: "_blank", rel: "noreferrer" }, "ver no YouTube"))))) : null,
  ];
}

function telaProducao() {
  const agora = new Date();
  const itens = [];
  for (const c of canais()) for (const p of c.producao) {
    for (let i = 0; i < 4; i++) {
      const dia = chaveDia(new Date(+agora + i * 864e5));
      const d = new Date(`${dia}T${p.hora}:00-03:00`);
      if (p.dias.includes((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7) && d > agora) itens.push({ c, d, o: p.o_que });
    }
  }
  const semana = canais().filter((c) => c.producao.length).map((c) => el("section", { class: "grupo" },
    el("h2", {}, el("span", { class: "cor", cor: c.cor }), c.nome),
    ...c.producao.map((p) => el("div", { class: "item" }, el("span", { class: "hora" }, p.hora),
      el("div", {}, el("div", { class: "titulo" }, p.o_que),
        el("div", { class: "sob" }, p.dias.length === 7 ? "todo dia" : p.dias.map((d) => DIAS[d]).join(", ")))))));
  const semHora = canais().filter((c) => !c.producao.length);
  return [
    ...(itens.length ? porDia(itens, (p) => el("div", { class: "item" }, el("span", { class: "hora" }, hora(p.d)),
      el("div", {}, el("div", { class: "titulo" }, p.o), el("div", { class: "sob" }, seloCanal(p.c))))) : []),
    itens.length ? el("h2", { class: "vazio" }, "Horários de toda semana") : null,
    ...semana,
    ...semHora.map((c) => el("section", { class: "grupo" }, el("h2", {}, el("span", { class: "cor", cor: c.cor }), c.nome),
      vazio("Sem horário fixo: cada vídeo é feito quando você pede."))),
  ];
}

function telaRoteiros() {
  return canais().map((c) => el("section", { class: "grupo" },
    el("h2", {}, el("span", { class: "cor", cor: c.cor }), c.nome, el("small", {}, c.roteiros.length ? `${c.roteiros.length} a produzir` : "")),
    ...(c.roteiros.length ? c.roteiros.map((r) => el("div", { class: "item largo" },
      el("div", { class: "titulo" }, semTags(r.titulo)),
      r.gancho && el("p", { class: "gancho" }, r.gancho),
      el("div", { class: "sob" },
        el("span", { class: `selo ${/esperando|ajuste/.test(r.situacao) ? "espera" : r.situacao === "na fila" ? "" : "certo"}` }, r.situacao),
        r.universo, r.previsao && `previsto para ${fmt({ weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(r.previsao))}`)))
      : [vazio("Nenhum roteiro na fila.")])));
}

function telaMetas() {
  const v = (n, u) => (n == null ? "sem dado" : num(n) + u);
  return canais().map((c) => el("section", { class: "grupo" },
    el("h2", {}, el("span", { class: "cor", cor: c.cor }), c.nome),
    c.metas.length ? el("div", { class: "metas" }, ...c.metas.map((m) => el("div", { class: "meta" },
      el("div", {}, m.nome),
      el("div", { class: "linha" }, el("b", {}, v(m.atual, m.unidade)), el("span", { class: "alvo" }, `meta ${v(m.meta, m.unidade)}`)),
      el("div", { class: "barra" }, el("i", { larg: `${Math.min(100, ((m.atual || 0) / (m.meta || 1)) * 100)}%` })),
      el("p", {}, m.ajuda)))) : vazio("Ainda sem números deste canal.")));
}

function desenhar() {
  const telas = { agenda: telaAgenda, producao: telaProducao, roteiros: telaRoteiros, metas: telaMetas };
  const d = new Date(dados.atualizado_em);
  const horas = (Date.now() - d) / 36e5;
  $("#quando").textContent = `Atualizado ${chaveDia(d) === chaveDia(new Date()) ? "hoje" : "em " + fmt({ day: "2-digit", month: "2-digit" }).format(d)} às ${hora(d)}${horas > 13 ? ". O computador deve estar desligado desde então." : ""}`;
  $("#quando").className = horas > 13 ? "velho" : "";
  $("#canais").replaceChildren(...[null, ...dados.canais].map((c) => el("button", {
    type: "button", "aria-pressed": String(canal === (c ? c.nome : null)),
    onclick: () => { canal = c ? c.nome : null; desenhar(); },
  }, c ? el("span", { class: "cor", cor: c.cor }) : null, c ? c.nome : "Todos")));
  $("#abas").replaceChildren(...ABAS.map(([k, nome]) => el("button", {
    type: "button", "aria-current": aba === k ? "page" : null,
    onclick: () => { aba = k; desenhar(); scrollTo(0, 0); },
  }, nome)));
  $("#conteudo").replaceChildren(...telas[aba]().filter(Boolean));
}

function mostrar(d) {
  dados = d;
  $("#porta").hidden = true;
  $("#painel").hidden = false;
  desenhar();
}
function pedirSenha(msg) {
  $("#painel").hidden = true;
  $("#porta").hidden = false;
  $("#aviso").textContent = msg || "";
}

$("#entrar").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const b = ev.target.querySelector("button");
  b.disabled = true;
  $("#aviso").textContent = "Abrindo…";
  try {
    const p = await buscar();
    const k = await chaveDaSenha($("#senha").value.trim().toLowerCase(), p);
    const d = await abrir(k, p);
    if ($("#lembrar").checked) guarda.gravar({ sal: p.sal, k: btoa(String.fromCharCode(...k)) });
    $("#senha").value = "";
    $("#aviso").textContent = "";
    sessao = k;
    mostrar(d);
  } catch (e) {
    $("#aviso").textContent = e.name === "OperationError" ? "Senha errada. Confira e tente de novo." : "Não deu para baixar os dados. Confira a internet e tente de novo.";
  } finally {
    b.disabled = false;
  }
});
$("#sair").addEventListener("click", () => { guarda.apagar(); sessao = null; dados = null; pedirSenha(); });

let sessao = null;
async function atualizar() {
  if (!sessao) return;
  try { mostrar(await abrir(sessao, await buscar())); } catch { /* sem internet: fica o que já está na tela */ }
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) atualizar(); });
setInterval(atualizar, 5 * 60000);

(async () => {
  const g = guarda.ler();
  if (!g) return pedirSenha();
  try {
    const p = await buscar();
    if (p.sal !== g.sal) throw new DOMException("", "OperationError");
    sessao = bytes(g.k);
    mostrar(await abrir(sessao, p));
  } catch (e) {
    sessao = null;
    if (e.name === "OperationError") { guarda.apagar(); pedirSenha("A senha mudou. Entre de novo."); }
    else pedirSenha("Não deu para baixar os dados. Confira a internet e tente de novo.");
  }
})();
