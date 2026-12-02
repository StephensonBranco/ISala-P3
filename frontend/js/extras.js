/* ==========================================================================
   iSala · calendário semanal e portal da secretaria
   - Calendário semanal por sala (RF08), em grade (desktop) ou por dia (mobile)
   - Painel, Solicitações, Chaves, Salas, Usuários, Histórico, Alertas e Registros
   Usa o núcleo de app.js; completa os objetos A e V.
   ========================================================================== */

// ---------------------------------------------------------------------------
// Calendário semanal (RF08)
// ---------------------------------------------------------------------------

const CAL = { rid: "", ws: 0, dia: "" };
const inicioSemana = (t) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};
function calInit(rid, dia) {
  CAL.rid = rid;
  CAL.dia = dia || today();
  CAL.ws = inicioSemana(new Date(CAL.dia + "T12:00").getTime());
}
const diasSemana = () => [...Array(7)].map((_, i) => dkey(CAL.ws + i * D + 2 * H));
const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

// Eventos de um dia: aprovados, em uso, concluídos (horário real) e pendentes
function eventosDia(rid, k) {
  const sec = (me() || {}).role === "sec";
  return db.reqs
    .filter((x) => x.room === rid && ["pendente", "aprovada", "concluida"].includes(x.status))
    .map((x) => {
      let a, b, cls;
      if (x.status === "concluida" && x.out && x.retAt) {
        if (dkey(x.out) !== k) return null;
        a = mn(hm(x.out));
        b = dkey(x.retAt) === k ? mn(hm(x.retAt)) : 24 * 60;
        cls = x.type === "reserva" ? "ev-res" : "ev-emp";
      } else {
        if (x.date !== k) return null;
        a = mn(x.start);
        b = mn(x.end);
        if (x.out && !x.retAt) {
          a = Math.min(a, mn(hm(x.out)));
          if (k === today()) b = Math.max(b, mn(hm(Date.now())));
          cls = "ev-uso";
        } else cls = x.status === "pendente" ? "ev-pend" : x.type === "reserva" ? "ev-res" : "ev-emp";
      }
      const nome = sec ? usr(x.user).name : primeiro(usr(x.user).name);
      const rot = x.status === "pendente" ? "Pendente" : x.out && !x.retAt ? "Em uso" : x.type === "reserva" ? "Reserva" : "Empréstimo";
      return { a, b: Math.max(b, a + 15), cls, x, rot, txt: `${pad(Math.floor(a / 60))}:${pad(a % 60)}–${pad(Math.floor(b / 60))}:${pad(b % 60)} · ${nome}`, cat: x.cat || "" };
    })
    .filter(Boolean)
    .sort((p, q) => p.a - q.a);
}

const legenda = () =>
  `<div class="legend"><span><i class="ev-res"></i>Reserva</span><span><i class="ev-emp"></i>Empréstimo</span><span><i class="ev-uso"></i>Em uso</span><span><i class="ev-pend"></i>Pendente</span></div>`;
const navSemana = () => {
  const ini = new Date(CAL.ws),
    fim = new Date(CAL.ws + 6 * D);
  return `<div class="wk-nav"><button class="ib" onclick="A.cw(-1)" aria-label="Semana anterior">${ic("back")}</button><div style="text-align:center"><b class="s">${pad(ini.getDate())}/${pad(ini.getMonth() + 1)} – ${pad(fim.getDate())}/${pad(fim.getMonth() + 1)}</b><div class="lbl">semana</div></div><button class="ib" onclick="A.cw(1)" aria-label="Próxima semana">${ic("right")}</button></div>`;
};

// Grade semanal (secretaria)
function calGrade() {
  const H0 = 7,
    H1 = 22,
    HH = 44,
    dias = diasSemana(),
    alt = (H1 - H0) * HH,
    agora = new Date();
  const col = (k) => {
    const evs = eventosDia(CAL.rid, k)
      .map((e) => {
        const top = Math.max(0, ((e.a - H0 * 60) / 60) * HH),
          h = Math.max(18, ((Math.min(e.b, H1 * 60) - Math.max(e.a, H0 * 60)) / 60) * HH - 2);
        return `<div class="ev ${e.cls}" style="top:${top}px;height:${h}px" title="${esc(e.rot + " · " + e.txt + (e.cat ? " · " + e.cat : ""))}"><b>${esc(e.rot)}</b>${esc(e.txt)}</div>`;
      })
      .join("");
    const linha = k === today() && agora.getHours() >= H0 && agora.getHours() < H1 ? `<div class="now" style="top:${((agora.getHours() - H0) * 60 + agora.getMinutes()) / 60 * HH}px"></div>` : "";
    return `<div class="day" style="height:${alt}px;--hh:${HH}px">${evs}${linha}</div>`;
  };
  return `${navSemana()}<div class="wk-scroll"><div class="wk">
  <div class="hd" style="border-left:0"></div>
  ${dias.map((k, i) => `<div class="hd${k === today() ? " today" : ""}"><span class="lbl">${DIAS[i]}</span><b>${k.slice(8)}</b></div>`).join("")}
  <div class="hrs" style="height:${alt}px">${[...Array(H1 - H0)].map((_, i) => `<span style="top:${i * HH + (i ? 0 : 8)}px">${pad(H0 + i)}h</span>`).join("")}</div>
  ${dias.map(col).join("")}
</div></div><div class="mt">${legenda()}</div>`;
}

// Agenda por dia (aluno, mobile)
function calDia() {
  const dias = diasSemana();
  if (!dias.includes(CAL.dia)) CAL.dia = dias[0];
  const evs = eventosDia(CAL.rid, CAL.dia);
  const slots = [];
  for (let h = 7; h < 22; h++) {
    const e = evs.find((v) => v.a < (h + 1) * 60 && v.b > h * 60),
      ini = e && (Math.floor(e.a / 60) === h || (h === 7 && e.a < 420));
    slots.push(
      `<div class="slot"><span class="h">${pad(h)}h</span><div class="b ${e ? e.cls : ""}">${e ? (ini ? `<b>${esc(e.rot)}</b> · ${esc(e.txt)}${e.cat ? ` · ${esc(e.cat)}` : ""}` : "↳ continuação") : "Livre"}</div></div>`,
    );
  }
  return `${navSemana()}
<div class="days">${dias
    .map((k, i) => `<button class="${k === CAL.dia ? "on" : ""}${eventosDia(CAL.rid, k).length ? " has" : ""}" onclick="A.cd('${k}')" aria-pressed="${k === CAL.dia}"><span class="lbl">${DIAS[i]}</span><b>${k.slice(8)}</b></button>`)
    .join("")}</div>
<div class="slots">${slots.join("")}</div><div class="mt">${legenda()}</div>`;
}

const calHTML = () => ((me() || {}).role === "sec" ? calGrade() : calDia());
const calRender = () => {
  const e = $("#cal");
  if (e) e.innerHTML = calHTML();
};

Object.assign(A, {
  cw(d) {
    CAL.ws += d * 7 * D;
    CAL.ws = inicioSemana(CAL.ws + 2 * H);
    CAL.dia = diasSemana()[0];
    if (CAL.ws <= Date.now() && Date.now() < CAL.ws + 7 * D) CAL.dia = today();
    calRender();
  },
  cd(k) {
    CAL.dia = k;
    calRender();
    // Na reserva antecipada, tocar no dia preenche a data
    if (tab === "res" && RS.step === 1 && k >= today()) {
      RS.date = k;
      const i = $("#rsd");
      if (i) {
        i.value = k;
        A.rsCampo(i);
      }
    }
  },
});

// ---------------------------------------------------------------------------
// Formulário genérico em modal (justificativas obrigatórias etc.)
// ---------------------------------------------------------------------------

let formCb = null,
  formAnterior = null; // modal que estava aberto antes (volta a ele ao cancelar)
function formulario({ titulo, sub = "", campos, ok = "Confirmar", perigo = false, aviso = "" }, cb) {
  formCb = cb;
  formAnterior = modal;
  const campo = (c) => {
    const req = c.req ? " required" : "";
    let el;
    if (c.tipo === "textarea") el = `<textarea id="f_${c.n}" name="${c.n}" rows="3" maxlength="255" placeholder="${esc(c.ph || "")}"${req}>${esc(c.val || "")}</textarea>`;
    else if (c.tipo === "select") el = `<select id="f_${c.n}" name="${c.n}">${opts(c.opts, c.val)}</select>`;
    else el = `<input id="f_${c.n}" name="${c.n}" type="${c.tipo || "text"}" value="${esc(c.val || "")}" placeholder="${esc(c.ph || "")}"${c.min ? ` min="${c.min}"` : ""}${req}>`;
    return `<div class="field"><label class="lbl" for="f_${c.n}">${esc(c.l)}${c.req ? " *" : ""}</label>${el}${c.hint ? `<span class="hint">${c.hint}</span>` : ""}</div>`;
  };
  abrir(
    `<form onsubmit="A.formOk(event)" novalidate style="display:contents">${M(
      titulo,
      sub,
      `${aviso}${campos.map(campo).join("")}<div class="err-msg" id="m" role="alert"></div>`,
      `<button type="button" class="btn sec" onclick="A.formCancelar()">Cancelar</button><button class="btn${perigo ? " red" : ""}">${esc(ok)}</button>`,
    )}</form>`,
  );
  setTimeout(() => {
    const f = document.querySelector(".modal textarea, .modal input, .modal select");
    if (f) f.focus();
  }, 30);
}
A.formCancelar = () => {
  if (formAnterior) {
    modal = formAnterior;
    formAnterior = null;
    R();
  } else fechar();
};
A.formOk = async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  for (const el of e.target.querySelectorAll("[required]"))
    if (!String(f[el.name] || "").trim()) return err("Preencha os campos obrigatórios (*).");
  const botao = e.target.querySelector(".mf .btn:last-child");
  if (botao) botao.classList.add("off");
  try {
    const r = formCb && (await formCb(f)); // o callback devolve uma mensagem de erro, ou nada se deu certo
    if (r) err(r);
  } catch (x) {
    if (x.codigo === "SESSAO") return executar(() => Promise.reject(x));
    err(x.message);
  } finally {
    if (botao) botao.classList.remove("off");
  }
};
// Fecha o modal e atualiza a tela depois de uma ação concluída
const concluir = async (msg) => {
  modal = null;
  formAnterior = null;
  await recarregar(msg);
};
const confirmar = (titulo, texto, ok, cb, perigo = false) => formulario({ titulo, campos: [], ok, perigo, aviso: `<p class="s">${texto}</p>` }, cb);

// ---------------------------------------------------------------------------
// Estrutura do portal da secretaria (desktop)
// ---------------------------------------------------------------------------

const pendRetiradas = () => db.reqs.filter((x) => x.status === "aprovada" && !x.out && ts(x.date, x.start) - Date.now() < 12 * H);
const pendDevolucoes = () => db.reqs.filter((x) => x.status === "aprovada" && x.ret === "pendente");
const alertasPendentes = () => (db.alerts || []).filter((a) => a.st === "pendente");

function shellSecretaria(u) {
  const c = {
    sol: db.reqs.filter((x) => x.status === "pendente").length,
    chv: pendRetiradas().length + pendDevolucoes().length,
    ale: alertasPendentes().length,
  };
  const T = [
    ["dash", "Painel", "grid"],
    ["sol", "Solicitações", "inbox"],
    ["chv", "Chaves", "key"],
    ["sal", "Salas", "door"],
    ["usr", "Usuários", "users"],
    ["his", "Histórico", "hist"],
    ["ale", "Alertas", "bell"],
    ["log", "Registros", "list"],
  ];
  const escuro = document.documentElement.dataset.tema === "escuro";
  return `<div class="adm">
<aside class="side">
  <div class="brand"><img class="logo sm" src="img/logo.svg" alt="iSala"><span class="brand-n">iSala</span></div>
  <span class="lbl">Portal da secretaria</span>
  <nav aria-label="Navegação da secretaria">${T.map(
    ([k, l, i]) => `<button class="${tab === k ? "on" : ""}" onclick="A.go('${k}')"${tab === k ? ' aria-current="page"' : ""}>${ic(i)}${l}${c[k] ? `<span class="cnt">${c[k]}</span>` : ""}</button>`,
  ).join("")}</nav>
  <button class="theme" onclick="A.tema()" aria-label="Alternar tema"><span>${escuro ? ic("moon", "sm") + " Tema escuro" : ic("sun", "sm") + " Tema claro"}</span><span class="tg"></span></button>
  <div class="me-box"><span class="av-i" style="width:34px;height:34px;font-size:12px">SC</span><div class="grow"><p class="s b trunc">${esc(u.name)}</p><span class="lbl" style="padding:0">Administrador</span></div><button onclick="A.out()" aria-label="Sair" title="Sair">${ic("out")}</button></div>
</aside>
<main class="main">${V[tab](u)}</main>
</div>`;
}
const cab = (t, s, extra = "") => `<div class="ph"><div><h1>${t}</h1>${s ? `<p>${s}</p>` : ""}</div>${extra}</div>`;
const hojeExtenso = () => new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

// ---------------------------------------------------------------------------
// Painel (dashboard)
// ---------------------------------------------------------------------------

V.dash = () => {
  const salas = salasAtivas(),
    pend = db.reqs.filter((x) => x.status === "pendente"),
    ocup = salas.filter((r) => statusSala(r).k === "uso").length,
    al = alertasPendentes();
  const stat = (l, v, s, alerta, t) =>
    `<button class="stat" onclick="A.go('${t}')">${lbl(l)}<div class="v${alerta ? " alert" : ""}">${v}</div><div class="m xs">${s}</div><div class="more">Ver detalhes ${ic("right", "sm")}</div></button>`;
  return `${cab("Painel", hojeExtenso().replace(/^./, (c) => c.toUpperCase()))}
<div class="stats">
  ${stat("Solicitações pendentes", pend.length, `${pend.filter((x) => x.type === "reserva").length} reservas · ${pend.filter((x) => x.type === "emprestimo").length} empréstimos`, pend.length > 0, "sol")}
  ${stat("Salas ocupadas", `${ocup}<span class="m" style="font-size:16px"> / ${salas.length}</span>`, `${pendRetiradas().length} retirada(s) e ${pendDevolucoes().length} devolução(ões) a registrar`, false, "chv")}
  ${stat("Alertas pendentes", al.length, `${al.filter((a) => a.s === "critico").length} críticos · atrasos e fotos`, al.length > 0, "ale")}
</div>
<div class="card p0">
  <div class="card-h"><h3>Status de todas as salas</h3><div class="legend">${badge("Livre", "green")}${badge("Reservada", "blue")}${badge("Reservada · em uso", "amber")}${badge("Empréstimo ativo", "red")}</div></div>
  <div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>Sala</th><th>Status</th><th>Detentor / reserva</th><th>Finalidade</th><th>Horário</th><th>Ações</th></tr></thead>
    <tbody>${
      salas
        .map((r) => {
          const s = statusSala(r),
            x = s.x;
          return `<tr class="click" onclick="A.calSala('${r.id}')">
      <td><b class="mono">${esc(r.code)}</b><div class="m xs">${esc(r.name)}</div></td>
      <td>${badge(s.t, s.c)}</td>
      <td>${x ? quem(usr(x.user), 24) : '<span class="m">—</span>'}</td>
      <td class="s">${x ? esc(x.cat || "—") : '<span class="m">—</span>'}</td>
      <td class="mono xs m">${!x ? "—" : s.k === "uso" ? `retirada ${hm(x.out)} · até ${x.end}` : `${x.start}–${x.end}`}</td>
      <td onclick="event.stopPropagation()"><div class="row start" style="gap:6px">
        <button class="btn sec sm" onclick="A.calSala('${r.id}')">${ic("cal", "sm")} Calendário</button>
        <button class="btn sec sm" onclick="A.histSala('${r.id}')">${ic("hist", "sm")} Histórico</button>
        ${s.k === "uso" ? `<button class="btn sec sm" onclick="A.transfManual('${x.id}')">${ic("swap", "sm")} Transferir posse</button>` : ""}
      </div></td></tr>`;
        })
        .join("") || `<tr><td colspan="6"><div class="empty">Nenhuma sala cadastrada. Use a aba Salas.</div></td></tr>`
    }</tbody>
  </table></div>
</div>`;
};

Object.assign(A, {
  calSala(id) {
    calInit(id);
    const r = room(id);
    abrir(M(`${esc(r.code)} · ${esc(r.name)}`, "Calendário semanal da sala", `<div id="cal">${calHTML()}</div>`), "lg");
  },
  // Histórico de comodato por sala
  histSala(id) {
    const r = room(id),
      l = db.reqs.filter((x) => x.room === id).sort((a, b) => b.at - a.at);
    abrir(
      M(
        `${esc(r.code)} · ${esc(r.name)}`,
        "Histórico de comodato",
        l.length
          ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nº</th><th>Tipo</th><th>Aluno</th><th>Período</th><th>Retirada</th><th>Devolução</th><th>Status</th></tr></thead><tbody>${l
              .map(
                (x) =>
                  `<tr class="click" onclick="A.detalhe('${x.id}')"><td class="mono xs m">${codigo(x)}</td><td>${badge(x.type === "reserva" ? "Reserva" : "Empréstimo", x.type === "reserva" ? "blue" : "gray")}</td><td>${quem(usr(x.owner), 24)}</td><td class="mono xs">${periodo(x)}</td><td class="mono xs m">${x.out ? hm(x.out) : "—"}</td><td class="mono xs m">${x.retAt ? fmt(x.retAt) : "—"}</td><td>${stBadge(x)}</td></tr>`,
              )
              .join("")}</tbody></table></div>`
          : `<div class="empty">Nenhum registro para esta sala.</div>`,
      ),
      "lg",
    );
  },
});

// ---------------------------------------------------------------------------
// Solicitações (RF04, RF05, RF15)
// ---------------------------------------------------------------------------

const F = { sol: "pend", chv: "ret", usr: "todos", q: "", ale: "todos", aleSt: "pendente", hisSala: "", hisQ: "", hisTipo: "todos", hisSt: "todos", logQ: "" };
const chips = (lista, chave) =>
  `<div class="chips" role="group">${lista
    .map(([k, l, n]) => `<button class="chip${F[chave] === k ? " on" : ""}" onclick="A.f('${chave}','${k}')" aria-pressed="${F[chave] === k}">${l}${n !== undefined ? `<span class="n">${n}</span>` : ""}</button>`)
    .join("")}</div>`;
A.f = (k, v) => {
  F[k] = v;
  R();
};
// Busca sem perder o foco do campo
A.busca = (k, el) => {
  F[k] = el.value;
  const pos = el.selectionStart,
    id = el.id;
  R();
  const n = document.getElementById(id);
  if (n) {
    n.focus();
    n.setSelectionRange(pos, pos);
  }
};

// Cartão de solicitação (usado em Solicitações e no detalhe)
function cartaoSolicitacao(x) {
  const a = usr(x.owner),
    c = x.status === "pendente" ? conflitos(x.room, x.date, x.start, x.end, x.id) : [],
    ap = aprovadas(c),
    pe = pendentes(c);
  let acoes = "";
  if (x.status === "pendente")
    acoes = `<button class="btn danger sm" onclick="A.recusar('${x.id}')">Recusar</button><button class="btn sm${ap.length ? " off" : ""}" onclick="A.aprovar('${x.id}')">${ic("check", "sm")} Aprovar</button>`;
  else if (x.status === "aprovada" && !x.out) acoes = `<button class="btn danger sm" onclick="A.cancelarAprovada('${x.id}')">Cancelar reserva</button>`;
  return `<div class="card"><div class="req">
  ${avatar(a, 40, true)}
  <div class="grow">
    <div class="row start" style="gap:6px">${lbl(codigo(x))}${badge(x.type === "reserva" ? "Reserva" : "Empréstimo", "gray")}${stBadge(x)}${ap.length ? badge("Conflito com aprovada", "red") : pe.length ? badge(`Conflita com ${pe.length} pendente(s)`, "amber") : ""}${bloqueio(a) && x.status === "pendente" ? badge(banido(a) ? "Aluno banido" : "Aluno restrito", "red") : ""}</div>
    <p class="b" style="margin-top:4px">${esc(a.name)}</p><p class="m xs mono">${esc(a.email)} · matr. ${esc(a.mat)}</p>
    <div class="meta"><span>Sala <b class="mono">${esc(room(x.room).code)}</b></span><span>${x.type === "reserva" ? periodo(x) : `Hoje · ${x.start}–${x.end} (agora)`}</span><span>${esc(x.cat || "")}</span><span>Solicitado ${fmt(x.at)}</span></div>
    <p class="why">“${esc(x.why)}”</p>
    ${x.status === "recusada" && x.just ? `<p class="s mt2" style="color:var(--r)">Motivo da recusa: ${esc(x.just)}</p>` : ""}
    ${x.status === "cancelada" && x.just ? `<p class="s mt2 m">Cancelamento: ${esc(x.just)}</p>` : ""}
    ${x.by ? `<p class="m xs mt2">Avaliado por ${esc(usr(x.by).name)} em ${fmt(x.apAt)}</p>` : ""}
  </div>
  <div class="acts">${acoes}<button class="btn ghost sm" onclick="A.detalhe('${x.id}')">Detalhes</button></div>
</div></div>`;
}

V.sol = () => {
  const todos = [...db.reqs].sort((a, b) => (a.status === "pendente" && b.status === "pendente" ? a.at - b.at : b.at - a.at)),
    cont = (fn) => todos.filter(fn).length,
    filtros = {
      pend: (x) => x.status === "pendente",
      todas: () => true,
      reserva: (x) => x.type === "reserva",
      emprestimo: (x) => x.type === "emprestimo",
      aprov: (x) => x.status === "aprovada",
      rec: (x) => x.status === "recusada",
    },
    l = todos.filter(filtros[F.sol]);
  return `${cab("Solicitações", "Avalie reservas antecipadas e empréstimos imediatos. Pedidos que conflitam com uma reserva aprovada não podem ser aprovados.")}
${chips(
  [
    ["pend", "Pendentes", cont(filtros.pend)],
    ["todas", "Todas", todos.length],
    ["reserva", "Reserva", cont(filtros.reserva)],
    ["emprestimo", "Empréstimo", cont(filtros.emprestimo)],
    ["aprov", "Aprovadas", cont(filtros.aprov)],
    ["rec", "Recusadas", cont(filtros.rec)],
  ],
  "sol",
)}
${l.length ? l.map(cartaoSolicitacao).join("") : vazio("Nenhuma solicitação nesta categoria.")}`;
};

Object.assign(A, {
  // RF15: o servidor pede confirmação quando o pedido disputa o horário com outros pendentes
  aprovar(id) {
    executar(async () => {
      try {
        await api("POST", `/api/solicitacoes/${id}/aprovar`, {});
      } catch (e) {
        if (e.codigo !== "CONFIRMAR") throw e;
        return confirmar(
          "Aprovar mesmo assim?",
          e.message.split("\n").map((t) => nota(esc(t), "warn", "alert")).join(""),
          "Aprovar",
          async () => {
            await api("POST", `/api/solicitacoes/${id}/aprovar`, { forcar: true });
            await concluir("Solicitação aprovada. O aluno foi avisado.");
          },
        );
      }
      await concluir("Solicitação aprovada. O aluno foi avisado.");
    });
  },
  recusar(id) {
    const x = req(id);
    formulario(
      { titulo: `Recusar ${codigo(x)}`, sub: `${esc(usr(x.owner).name)} · ${esc(room(x.room).code)} · ${periodo(x)}`, ok: "Recusar solicitação", perigo: true, campos: [{ n: "j", l: "Justificativa da recusa", tipo: "textarea", req: true, ph: "Ex.: sala reservada para evento institucional", hint: "O aluno verá esta justificativa." }] },
      async (f) => {
        await api("POST", `/api/solicitacoes/${id}/recusar`, { justificativa: f.j });
        await concluir("Solicitação recusada.");
      },
    );
  },
  // RF06: manipulação de cronograma (cancelar reserva aprovada)
  cancelarAprovada(id) {
    const x = req(id);
    formulario(
      { titulo: `Cancelar ${codigo(x)}`, sub: "A sala volta a ficar livre e o aluno é avisado.", ok: "Cancelar reserva", perigo: true, campos: [{ n: "j", l: "Justificativa", tipo: "textarea", req: true }] },
      async (f) => {
        await api("POST", `/api/solicitacoes/${id}/cancelar`, { justificativa: f.j });
        await concluir("Solicitação cancelada.");
      },
    );
  },
});

// ---------------------------------------------------------------------------
// Chaves: retirada, posse e devolução (RF07, RF09, RF10, RF19)
// ---------------------------------------------------------------------------

// Trechos de posse de uma solicitação: cada um tem exatamente duas fotos
function trechos(x) {
  const hist = x.hist || [],
    l = [];
  let ini = { rot: "Abertura", f: x.pO, de: x.owner };
  let dono = x.owner,
    desde = x.out;
  hist.forEach((h) => {
    l.push({ u: dono, de: desde, ate: h.at, ini, fim: { rot: h.m === "manual" ? "Transferência manual" : "Transferência", f: h.ph, de: h.from, manual: h.m === "manual" } });
    ini = { rot: h.m === "manual" ? "Transferência manual" : "Transferência", f: h.ph, de: h.from, manual: h.m === "manual" };
    dono = h.to;
    desde = h.at;
  });
  l.push({ u: dono, de: desde, ate: x.retAt || null, ini, fim: { rot: "Fechamento", f: x.pC, de: dono }, atual: !x.retAt });
  return l;
}
const modoFotos = (t) => `${t.ini.rot.replace(" manual", "")} → ${t.fim.rot.replace(" manual", "")}`;
function fotoBox(p, quemVe = true) {
  const tem = p.f && p.f.img;
  return `<div class="photo${tem || p.manual ? "" : " miss"}"><div class="im">${
    tem ? (quemVe ? `<img class="zoomable" src="${p.f.img}" alt="Foto de ${esc(p.rot.toLowerCase())}" title="Clique para ampliar" onclick="A.ampliar(this.src)">` : ic("lock")) : p.manual ? `<span class="xs" style="text-align:center;padding:8px">${ic("shield")}<br>Registrada pela secretaria</span>` : `<span class="xs" style="text-align:center">${ic("alert")}<br>Não enviada</span>`
  }</div><div class="cap"><b>${esc(p.rot)}</b><div class="m mono xs">${tem ? hm(p.f.at) + " · " + esc(primeiro(usr(p.de).name)) : "—"}</div></div></div>`;
}
const fotosFaltando = (x) => trechos(x).some((t) => (!t.ini.f && !t.ini.manual) || (!t.fim.f && !t.fim.manual && !t.atual) || (t.atual && x.ret === "pendente" && !x.pC));
function cadeiaFotos(x) {
  return trechos(x)
    .map(
      (t, i) =>
        `<div class="seg"><div class="row" style="margin-bottom:8px"><span class="s">${quem(usr(t.u), 22)}</span><span class="lbl">Trecho ${i + 1} · ${esc(modoFotos(t))} · ${t.de ? hm(t.de) : "—"}–${t.ate ? hm(t.ate) : t.atual ? "agora" : "—"}</span></div><div class="photos">${fotoBox(t.ini)}${fotoBox(t.fim)}</div></div>`,
    )
    .join("");
}

V.chv = () => {
  const ret = db.reqs.filter((x) => x.status === "aprovada" && !x.out).sort((a, b) => ts(a.date, a.start) - ts(b.date, b.start)),
    uso = db.reqs.filter((x) => x.status === "aprovada" && x.out && x.ret !== "pendente"),
    dev = pendDevolucoes();
  const tabs = `<div class="tabs" role="tablist">${[
    ["ret", "Retiradas", ret.length],
    ["uso", "Chaves em uso", uso.length],
    ["dev", "Devoluções", dev.length],
  ]
    .map(([k, l, n]) => `<button role="tab" class="${F.chv === k ? "on" : ""}" aria-selected="${F.chv === k}" onclick="A.f('chv','${k}')">${l}${n ? `<span class="pill-n">${n}</span>` : ""}</button>`)
    .join("")}</div>`;
  let corpo = "";
  if (F.chv === "ret")
    corpo =
      nota("Registre a entrega da chave quando o aluno vier buscá-la. O horário exato da retirada é gravado (RF07, RF19) e o aluno passa a ter 5 minutos para enviar a foto de abertura.", "info") +
      `<div class="mt">${
        ret.length
          ? ret
              .map((x) => {
                const atraso = Date.now() - (x.type === "reserva" ? ts(x.date, x.start) : x.apAt);
                return `<div class="card"><div class="req">${avatar(usr(x.owner), 40, true)}<div class="grow"><div class="row start" style="gap:6px">${lbl(codigo(x))}${badge(x.type === "reserva" ? "Reserva" : "Empréstimo", "gray")}${x.date === today() ? badge("Hoje", "blue") : ""}${atraso > TOLERANCIA ? badge("Retirada atrasada +2h", "red") : atraso > 0 ? badge("No horário", "green") : ""}</div><p class="b" style="margin-top:4px">${esc(usr(x.owner).name)}</p><div class="meta"><span>Sala <b class="mono">${esc(room(x.room).code)}</b></span><span>${periodo(x)}</span><span>${esc(x.cat)}</span></div></div><div class="acts"><button class="btn danger sm" onclick="A.cancelarAprovada('${x.id}')">Cancelar</button><button class="btn sm" onclick="A.retirada('${x.id}')">${ic("key", "sm")} Registrar retirada</button></div></div></div>`;
              })
              .join("")
          : vazio("Nenhuma retirada aguardando registro.", "key")
      }</div>`;
  else if (F.chv === "uso")
    corpo = uso.length
      ? uso
          .map((x) => {
            const atr = Date.now() - ts(x.date, x.end);
            return `<div class="card"><div class="req">${avatar(usr(x.user), 40, true)}<div class="grow"><div class="row start" style="gap:6px">${lbl(codigo(x))}${badge("Em uso", "amber")}${atr > TOLERANCIA ? badge("Possível retenção da chave", "red") : atr > 0 ? badge("Após o horário", "amber") : ""}${!x.pO ? badge("Sem foto de abertura", "red") : ""}${x.tr ? badge("Transferência pendente", "blue") : ""}</div><p class="b" style="margin-top:4px">${esc(usr(x.user).name)}${x.user !== x.owner ? ` <span class="m s">(recebeu de ${esc(primeiro(usr(x.hist[x.hist.length - 1].from).name))})</span>` : ""}</p><div class="meta"><span>Sala <b class="mono">${esc(room(x.room).code)}</b></span><span>Retirada ${fmt(x.out)}</span><span>Devolução combinada ${x.end}</span><span>Chave ${esc(x.chave || "—")}</span></div></div><div class="acts"><button class="btn sec sm" onclick="A.detalhe('${x.id}')">Fotos e detalhes</button><button class="btn sec sm" onclick="A.transfManual('${x.id}')">${ic("swap", "sm")} Transferir posse</button></div></div></div>`;
          })
          .join("")
      : vazio("Nenhuma chave fora da secretaria.", "key");
  else
    corpo =
      nota("Cada devolução mostra a cadeia de posse da chave. Cada trecho tem duas fotos: abertura ou transferência no início e transferência ou fechamento no fim. Sem a foto de fechamento a devolução não pode ser concluída (RF10).", "info") +
      `<div class="mt">${
        dev.length
          ? dev
              .map((x) => {
                const falta = fotosFaltando(x);
                return `<div class="card"><div class="req">${avatar(usr(x.user), 40, true)}<div class="grow"><div class="row start" style="gap:6px">${lbl(codigo(x))}${badge("Devolução", "gray")}${badge("Pendente", "blue")}${falta ? badge("Foto ausente", "amber") : ""}</div><p class="b" style="margin-top:4px">${esc(usr(x.user).name)}</p><p class="m xs mono">${esc(usr(x.user).email)}</p><div class="meta"><span>Sala <b class="mono">${esc(room(x.room).code)}</b></span><span>${periodo(x)}</span><span>Retirada ${hm(x.out)}</span><span>Foto de fechamento ${hm(x.pC.at)}</span></div></div><div class="acts"><button class="btn danger sm" onclick="A.recusarDevolucao('${x.id}')">Recusar</button><button class="btn sm" onclick="A.confirmarDevolucao('${x.id}')">${ic("check", "sm")} Confirmar devolução</button></div></div>
<div class="chain">${lbl("Fotos do comodato")}<div class="mt2">${cadeiaFotos(x)}</div>${falta ? `<div class="note warn mt">${ic("alert", "sm")}<div>Uma ou mais fotos não foram enviadas. Avalie se isso justifica recusar a devolução ou aplicar um strike. <button class="link" onclick="A.strike('${x.user}','${x.room}')">Aplicar strike</button></div></div>` : ""}</div></div>`;
              })
              .join("")
          : vazio("Nenhuma devolução aguardando confirmação.", "ret")
      }</div>`;
  return `${cab("Chaves", "Retirada, posse e devolução das chaves das salas.")}${tabs}${corpo}`;
};

Object.assign(A, {
  // Amplia uma foto em tela cheia (fora do modal, para não perder o que está aberto)
  ampliar(src) {
    if (!src || document.getElementById("lightbox")) return;
    const ov = document.createElement("div");
    ov.id = "lightbox";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-label", "Foto ampliada");
    ov.innerHTML = `<button class="ib" aria-label="Fechar">${ic("x")}</button><img alt="Foto ampliada">`;
    ov.querySelector("img").src = src;
    const fecha = () => {
      ov.remove();
      document.removeEventListener("keydown", tecla, true);
    };
    const tecla = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      fecha();
    };
    ov.addEventListener("click", fecha);
    document.addEventListener("keydown", tecla, true);
    document.body.appendChild(ov);
  },
  // RF19: secretaria confirma a retirada e gera o horário exato (RF07)
  retirada(id) {
    const x = req(id),
      a = usr(x.owner);
    formulario(
      {
        titulo: `Registrar retirada · ${esc(room(x.room).code)}`,
        sub: `${esc(a.name)} · ${periodo(x)}`,
        ok: "Entregar chave",
        aviso: (sessaoAtiva(a) ? nota(`${esc(a.name)} já está com outra chave. Registre a devolução dela antes.`, "err", "alert") : "") + (bloqueio(a) ? nota(`${esc(a.name)} está ${banido(a) ? "banido" : "restrito"}.`, "warn", "alert") : ""),
        campos: [{ n: "k", l: "Identificação da chave", val: `Chave ${room(x.room).code}`, req: true }],
      },
      async (f) => {
        await api("POST", `/api/solicitacoes/${id}/retirada`, { chave: f.k });
        await concluir("Retirada registrada.");
      },
    );
  },
  confirmarDevolucao(id) {
    executar(async () => {
      await api("POST", `/api/solicitacoes/${id}/devolucao/confirmar`, {});
      await concluir("Devolução confirmada.");
    });
  },
  recusarDevolucao(id) {
    const x = req(id);
    formulario(
      { titulo: "Recusar devolução", sub: `${esc(usr(x.user).name)} · ${esc(room(x.room).code)}`, ok: "Recusar", perigo: true, campos: [{ n: "j", l: "Motivo", tipo: "textarea", req: true, ph: "Ex.: foto não mostra a sala inteira; chave não foi entregue" }] },
      async (f) => {
        await api("POST", `/api/solicitacoes/${id}/devolucao/recusar`, { justificativa: f.j });
        await concluir("Devolução recusada. O aluno foi avisado.");
      },
    );
  },
  // RF06: transferência manual de posse pela secretaria
  transfManual(id) {
    const x = req(id),
      possiveis = alunos().filter((u) => u.id !== x.user && u.confirmed && !bloqueio(u) && !sessaoAtiva(u));
    if (!possiveis.length) return toast("Nenhum aluno disponível para receber a chave.", true);
    formulario(
      {
        titulo: `Transferir posse · ${esc(room(x.room).code)}`,
        sub: `Atual responsável: ${esc(usr(x.user).name)}`,
        ok: "Transferir",
        campos: [
          { n: "to", l: "Novo responsável", tipo: "select", opts: possiveis.map((u) => [u.id, `${u.name} · ${u.email}`]) },
          { n: "j", l: "Justificativa", tipo: "textarea", req: true },
        ],
      },
      async (f) => {
        await api("POST", `/api/solicitacoes/${id}/transferencia-manual`, { para: f.to, justificativa: f.j });
        await concluir("Posse transferida.");
      },
    );
  },
  // Detalhe completo de uma solicitação (dados, fotos e histórico de status)
  detalhe(id) {
    const x = req(id);
    if (!x) return;
    abrir(
      M(
        `${codigo(x)} · ${tipoNome(x)}`,
        `${esc(room(x.room).code)} · ${esc(room(x.room).name)}`,
        `<div class="kv">
  <div>${lbl("Solicitante")}<b>${esc(usr(x.owner).name)}</b></div><div>${lbl("Status")}<b>${stBadge(x)}</b></div>
  <div>${lbl("Horário combinado")}<b>${periodo(x)}</b></div><div>${lbl("Solicitado em")}<b>${fmt(x.at)}</b></div>
  <div>${lbl("Avaliado por")}<b>${x.by ? esc(usr(x.by).name) + " · " + fmt(x.apAt) : "—"}</b></div><div>${lbl("Finalidade")}<b>${esc(x.cat || "—")}</b></div>
  <div>${lbl("Retirada")}<b>${x.out ? fmt(x.out) + (x.outBy ? " · " + esc(usr(x.outBy).name) : "") : "—"}</b></div><div>${lbl("Devolução")}<b>${x.retAt ? fmt(x.retAt) + (x.retBy ? " · " + esc(usr(x.retBy).name) : "") : "—"}</b></div>
</div>
<div class="field">${lbl("Justificativa")}<p class="s">${esc(x.why) || "—"}</p></div>
${x.just ? `<div class="field">${lbl("Justificativa da secretaria")}<p class="s">${esc(x.just)}</p></div>` : ""}
${x.out ? `<div class="field">${lbl("Fotos do comodato")}<div>${cadeiaFotos(x)}</div></div>` : ""}
<div class="field">${lbl("Histórico de status")}<div class="col" style="gap:6px">${(x.log || [])
          .map((l) => `<div class="row nw s"><span class="mono xs m" style="width:110px;flex:none">${fmt(l.at)}</span><span class="grow">${badge((STATUS[l.st] || [l.st])[0], (STATUS[l.st] || [0, "gray"])[1])} ${esc(l.obs || "")}</span><span class="m xs">${esc(primeiro(usr(l.by).name))}</span></div>`)
          .join("")}</div></div>`,
      ),
      "md",
    );
  },
});

// ---------------------------------------------------------------------------
// Salas (RF03)
// ---------------------------------------------------------------------------

V.sal = () => {
  const salas = salasAtivas();
  return `${cab("Salas", "Adicione, edite ou remova salas. Clique na linha para ver o calendário.", `<button class="btn" onclick="A.novaSala()">${ic("plus", "sm")} Adicionar sala</button>`)}
<div class="card p0"><div class="tbl-wrap"><table class="tbl">
  <thead><tr><th>Código</th><th>Nome</th><th>Localização</th><th>Capacidade</th><th>Status</th><th>Ações</th></tr></thead>
  <tbody>${
    salas
      .map((r) => {
        const s = statusSala(r);
        return `<tr class="click" onclick="A.calSala('${r.id}')"><td><b class="mono">${esc(r.code)}</b></td><td>${esc(r.name)}</td><td class="m s">${esc(r.loc || "—")}</td><td class="mono s">${r.cap}</td><td>${badge(s.t, s.c)}</td>
      <td onclick="event.stopPropagation()"><div class="row start" style="gap:6px"><button class="btn sec sm" onclick="A.calSala('${r.id}')">${ic("cal", "sm")} Calendário</button><button class="btn sec sm" onclick="A.editarSala('${r.id}')">${ic("edit", "sm")} Editar</button><button class="btn danger sm" onclick="A.removerSala('${r.id}')">${ic("trash", "sm")} Remover</button></div></td></tr>`;
      })
      .join("") || `<tr><td colspan="6"><div class="empty">Nenhuma sala cadastrada.</div></td></tr>`
  }</tbody>
</table></div></div>`;
};

const camposSala = (r = {}) => [
  { n: "c", l: "Código", val: r.code, req: true, ph: "ex.: E-405" },
  { n: "n", l: "Nome", val: r.name, req: true, ph: "ex.: Laboratório de Redes" },
  { n: "k", l: "Capacidade", tipo: "number", val: r.cap, req: true, min: 1 },
  { n: "l", l: "Localização", val: r.loc, ph: "ex.: Bloco E · 4º andar" },
];
const dadosSala = (f) => ({ codigo: f.c, nome: f.n, capacidade: Number(f.k), localizacao: f.l });
Object.assign(A, {
  novaSala() {
    formulario({ titulo: "Nova sala", ok: "Salvar sala", campos: camposSala() }, async (f) => {
      if (!(+f.k > 0)) return "A capacidade deve ser maior que zero.";
      await api("POST", "/api/salas", dadosSala(f));
      await concluir("Sala cadastrada.");
    });
  },
  editarSala(id) {
    const r = room(id);
    formulario({ titulo: `Editar ${esc(r.code)}`, ok: "Salvar", campos: camposSala(r) }, async (f) => {
      if (!(+f.k > 0)) return "A capacidade deve ser maior que zero.";
      await api("PUT", `/api/salas/${id}`, dadosSala(f));
      await concluir("Sala atualizada.");
    });
  },
  // Remoção lógica: o histórico da sala é preservado
  removerSala(id) {
    const r = room(id),
      futuras = db.reqs.filter((x) => x.room === id && ocupa(x));
    if (usoAtual(id)) return toast("A chave desta sala está com um aluno. Registre a devolução antes de remover.", true);
    formulario(
      {
        titulo: `Remover ${esc(r.code)}?`,
        ok: "Remover sala",
        perigo: true,
        aviso: futuras.length ? nota(`${futuras.length} solicitação(ões) pendente(s) ou aprovada(s) serão canceladas e os alunos avisados.`, "warn", "alert") : nota("O histórico da sala continua disponível.", "gray"),
        campos: [{ n: "j", l: "Justificativa", tipo: "textarea", req: true }],
      },
      async (f) => {
        await api("DELETE", `/api/salas/${id}`, { justificativa: f.j });
        await concluir("Sala removida.");
      },
    );
  },
});

// ---------------------------------------------------------------------------
// Usuários e penalidades (RF06, RF12, RF20)
// ---------------------------------------------------------------------------

const PF = { id: null, view: "perfil", open: null };

V.usr = () => {
  const al = alunos(),
    q = F.q.toLowerCase(),
    filtros = {
      todos: () => true,
      sem: (u) => !strikesAtivos(u).length && !restricaoAtiva(u) && !banido(u),
      com: (u) => strikesAtivos(u).length && !restricaoAtiva(u) && !banido(u),
      rst: (u) => restricaoAtiva(u) && !banido(u),
      ban: (u) => banido(u),
      nc: (u) => !u.confirmed,
    },
    l = al.filter((u) => filtros[F.usr](u) && (u.name + " " + u.email + " " + u.mat).toLowerCase().includes(q));
  const st = (l2, v) => `<div class="stat">${lbl(l2)}<div class="v">${v}</div></div>`;
  return `${cab("Usuários", "Perfis, strikes e restrições. 3 strikes ativos = restrição de 6 meses · 3 restrições = banimento permanente.")}
<div class="stats s4">${st("Total de alunos", al.length)}${st("Com strike ativo", al.filter((u) => strikesAtivos(u).length).length)}${st("Restritos", al.filter(filtros.rst).length)}${st("Banidos", al.filter(banido).length)}</div>
${chips(
  [
    ["todos", "Todos", al.length],
    ["sem", "Sem ocorrências", al.filter(filtros.sem).length],
    ["com", "Com strikes", al.filter(filtros.com).length],
    ["rst", "Restritos", al.filter(filtros.rst).length],
    ["ban", "Banidos", al.filter(filtros.ban).length],
    ["nc", "E-mail não confirmado", al.filter(filtros.nc).length],
  ],
  "usr",
)}
<label class="search">${ic("search", "sm")}<span class="sr">Buscar</span><input id="busca-u" value="${esc(F.q)}" placeholder="Buscar por nome, e-mail ou matrícula" oninput="A.busca('q',this)"></label>
${
  l.length
    ? l
        .map((u) => {
          const n = strikesAtivos(u).length;
          return `<div class="card"><div class="row nw">
  ${avatar(u, 44, true)}
  <div class="grow"><div class="row start" style="gap:6px"><b>${esc(u.name)}</b>${badge(...situacao(u))}${!u.confirmed ? badge("E-mail não confirmado", "gray") : ""}</div><p class="m xs mono trunc">${esc(u.email)} · matr. ${esc(u.mat)} · ${esc(u.course || "")}</p></div>
  <div class="row nw" style="gap:14px">
    <div class="row nw" style="gap:6px">${lbl("Strikes")}<div class="strike-dots" aria-label="${n} de 3 strikes">${[0, 1, 2].map((i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</div></div>
    ${banido(u) ? "" : `<button class="btn danger sm" onclick="A.strike('${u.id}')">Aplicar strike</button>`}
    <button class="btn sec sm" onclick="A.perfil('${u.id}')">Ver perfil</button>
  </div>
</div></div>`;
        })
        .join("")
    : vazio(F.q ? `Nenhum usuário encontrado para “${esc(F.q)}”.` : "Nenhum usuário nesta categoria.", "users")
}`;
};

function perfilHTML() {
  const u = usr(PF.id);
  if (PF.view === "hist") {
    const l = db.reqs.filter((x) => x.owner === u.id || (x.hist || []).some((h) => h.to === u.id)).sort((a, b) => b.at - a.at);
    return M(
      `<button class="ib" onclick="A.pfView('perfil')" aria-label="Voltar ao perfil" style="margin-right:6px;vertical-align:middle">${ic("back")}</button>Reservas e agendamentos`,
      `${esc(u.name)} · matr. ${esc(u.mat)}`,
      l.length
        ? l
            .map((x) => {
              const aberto = PF.open === x.id;
              return `<div class="hist-i"><button onclick="A.pfOpen('${x.id}')" aria-expanded="${aberto}"><span class="tag ${x.type === "reserva" ? "res" : "emp"}">${x.type === "reserva" ? "RES" : "EMP"}</span><div class="grow"><div class="row start" style="gap:6px"><b>${esc(room(x.room).code)} · ${esc(room(x.room).name)}</b>${stBadge(x)}</div><p class="m xs mono">${periodo(x)} · ${codigo(x)}</p></div>${ic(aberto ? "up" : "down")}</button>
${
  aberto
    ? `<div class="body"><div class="kv"><div>${lbl("Finalidade")}<b>${esc(x.cat || "—")}</b></div><div>${lbl("Solicitado em")}<b>${fmt(x.at)}</b></div><div>${lbl("Retirada")}<b>${x.out ? fmt(x.out) : "—"}</b></div><div>${lbl("Devolução")}<b>${x.retAt ? fmt(x.retAt) : "—"}</b></div></div>
<p class="s mt"><span class="lbl">Justificativa</span><br>${esc(x.why) || "—"}</p>${x.just ? `<p class="s mt"><span class="lbl">Secretaria</span><br>${esc(x.just)}</p>` : ""}
<div class="mt">${x.out ? `${lbl("Fotografias de registro")}<div class="mt2">${cadeiaFotos(x)}</div>` : `<p class="m xs">Sem fotografias: a chave não foi retirada.</p>`}</div></div>`
    : ""
}</div>`;
            })
            .join("")
        : `<div class="empty">Nenhuma solicitação registrada.</div>`,
    );
  }
  const st = (u.strikes || []).slice().sort((a, b) => b.at - a.at),
    ativos = strikesAtivos(u),
    r = restricaoAtiva(u);
  const nHist = db.reqs.filter((x) => x.owner === u.id || (x.hist || []).some((h) => h.to === u.id)).length;
  return M(
    "Perfil do aluno",
    `Matrícula ${esc(u.mat)} · conta criada em ${fd(u.at || Date.now())}`,
    `<div class="prof">
  <div><div class="card flat" style="padding:14px">${u.photo ? `<img class="pic" src="${u.photo}" alt="Foto de perfil de ${esc(u.name)}">` : `<div class="pic-i">${esc(iniciais(u.name))}</div>`}
    <p class="b" style="font-size:16px;margin-top:12px">${esc(u.name)}</p><p class="m xs mono" style="word-break:break-all">${esc(u.email)}</p>
    <div class="row start mt2" style="gap:6px">${badge(...situacao(u))}${u.confirmed ? badge("E-mail confirmado", "green") : badge("E-mail não confirmado", "gray")}</div></div></div>
  <div class="col" style="gap:16px">
    <section>${lbl("Informações pessoais")}<div class="kv mt2"><div>${lbl("Curso")}<b>${esc(u.course || "—")}</b></div><div>${lbl("Matrícula")}<b class="mono">${esc(u.mat)}</b></div><div style="grid-column:1/-1">${lbl("E-mail institucional")}<b>${esc(u.email)}</b></div></div></section>
    <section>
      <div class="row" style="margin-bottom:8px">${lbl("Ocorrências e strikes")}<span class="s b" style="color:${ativos.length ? "var(--r)" : "var(--g)"}">${ativos.length} de 3 strikes ativos</span></div>
      ${banido(u) ? `<div class="panel ban"><div><b class="s">Banimento permanente</b><p class="xs" style="opacity:.7">Desde ${fd(u.ban.at)}. ${esc(u.ban.why || "")} A expiração dos strikes não reativa a conta.</p></div><span class="lbl" style="color:rgba(255,255,255,.7)">sem expiração</span></div>` : ""}
      ${r && !banido(u) ? `<div class="panel rst"><div><b class="s">Restrição temporária ativa</b><p class="xs">Expira em ${fd(r.exp)} · ${(u.restr || []).length}ª restrição do histórico</p></div><div style="text-align:right"><b style="font-size:20px">${diasAte(r.exp)}</b><div class="lbl" style="color:inherit">dias restantes</div></div></div>` : ""}
      ${(u.restr || []).length ? `<p class="m xs" style="margin-bottom:8px">Restrições no histórico: ${(u.restr || []).length} de ${RESTRICOES_PARA_BAN} (a 3ª gera banimento permanente).</p>` : ""}
      ${
        st.length
          ? st
              .map((s, i) => {
                const on = !s.rm && s.exp > Date.now(),
                  dias = diasAte(s.exp);
                return `<div class="strike${on ? "" : " off"}"><span class="n">${st.length - i}</span><div class="grow"><p class="s b">${esc(s.why)}</p><p class="m xs mono">${fd(s.at)}${s.room ? " · sala " + esc(room(s.room).code) : ""} · por ${esc(primeiro(usr(s.by).name))}</p>${s.rm ? `<p class="xs" style="margin-top:4px">Removido em ${fd(s.rm.at)}: ${esc(s.rm.why)}</p>` : ""}</div>
<div class="col" style="gap:6px;align-items:flex-end"><div class="exp${on && dias <= 30 ? " soon" : ""}"><b class="xs">${s.rm ? "Removido" : on ? `${dias} dias restantes` : "Expirado"}</b><div class="m xs mono">expira ${fd(s.exp)}</div></div>${on ? `<button class="btn ghost sm" onclick="A.removerStrike('${u.id}','${s.id}')">Remover</button>` : ""}</div></div>`;
              })
              .join("")
          : `<div class="note ok">${ic("check", "sm")}<div>Nenhuma ocorrência registrada para este aluno.</div></div>`
      }
      <div class="row start mt" style="gap:8px">
        ${banido(u) ? `<button class="btn sec sm" onclick="A.banir('${u.id}')">Revogar banimento</button>` : `<button class="btn danger sm" onclick="A.strike('${u.id}')">Aplicar strike</button>${r ? `<button class="btn sec sm" onclick="A.encerrarRestricao('${u.id}')">Encerrar restrição</button>` : ""}<button class="btn danger sm" onclick="A.banir('${u.id}')">Banir permanentemente</button>`}
      </div>
    </section>
    <button class="btn lg block" style="justify-content:space-between" onclick="A.pfView('hist')"><span style="text-align:left">Ver histórico de reservas e agendamentos<br><span class="xs" style="opacity:.7;font-weight:400">${nHist} registro(s)</span></span>${ic("right")}</button>
  </div>
</div>`,
  );
}
const redesenharPerfil = () => {
  modal = { html: perfilHTML(), size: "lg" };
  R();
};

Object.assign(A, {
  perfil(id) {
    PF.id = id;
    PF.view = "perfil";
    PF.open = null;
    redesenharPerfil();
  },
  pfView(v) {
    PF.view = v;
    PF.open = null;
    redesenharPerfil();
  },
  pfOpen(id) {
    PF.open = PF.open === id ? null : id;
    redesenharPerfil();
  },
  // RF12: strike com justificativa obrigatória e validade de 6 meses (regras aplicadas no servidor)
  strike(id, salaId = "") {
    const u = usr(id);
    if (banido(u)) return toast("Usuário banido: não é possível aplicar novos strikes.", true);
    const voltar = PF.id === String(id) && modal;
    formulario(
      {
        titulo: "Aplicar strike",
        sub: `${esc(u.name)} · ${strikesAtivos(u).length} de 3 strikes ativos`,
        ok: "Confirmar strike",
        perigo: true,
        aviso: strikesAtivos(u).length === 2 && !restricaoAtiva(u) ? nota("Este será o 3º strike ativo: o aluno ficará restrito por 6 meses.", "warn", "alert") : "",
        campos: [
          { n: "j", l: "Justificativa", tipo: "textarea", req: true, ph: "Ex.: chave devolvida 3h após o horário combinado" },
          { n: "s", l: "Sala relacionada", tipo: "select", opts: [["", "Nenhuma"], ...db.rooms.map((r) => [r.id, r.code + " · " + r.name])], val: salaId },
        ],
      },
      async (f) => {
        await api("POST", `/api/usuarios/${id}/strikes`, { justificativa: f.j, sala: f.s || null });
        if (voltar) await atualizarPerfil("Strike aplicado.");
        else await concluir("Strike aplicado.");
      },
    );
  },
  removerStrike(uidAluno, sid) {
    const s = usr(uidAluno).strikes.find((k) => k.id === String(sid));
    formulario({ titulo: "Remover strike", sub: esc(s.why), ok: "Remover strike", campos: [{ n: "j", l: "Justificativa da remoção", tipo: "textarea", req: true }] }, async (f) => {
      await api("POST", `/api/usuarios/${uidAluno}/strikes/${sid}/remover`, { justificativa: f.j });
      await atualizarPerfil("Strike removido.");
    });
  },
  encerrarRestricao(id) {
    const u = usr(id),
      r = restricaoAtiva(u);
    formulario({ titulo: "Encerrar restrição", sub: `${esc(u.name)} · restrito até ${fd(r.exp)}`, ok: "Encerrar", campos: [{ n: "j", l: "Justificativa", tipo: "textarea", req: true }] }, async (f) => {
      await api("POST", `/api/usuarios/${id}/restricao/encerrar`, { justificativa: f.j });
      await atualizarPerfil("Restrição encerrada.");
    });
  },
  banir(id) {
    const u = usr(id),
      revogar = banido(u);
    formulario(
      { titulo: revogar ? "Revogar banimento" : "Banir permanentemente", sub: esc(u.name), ok: revogar ? "Revogar" : "Banir", perigo: !revogar, campos: [{ n: "j", l: "Justificativa", tipo: "textarea", req: true }] },
      async (f) => {
        await api("POST", `/api/usuarios/${id}/banimento${revogar ? "/revogar" : ""}`, { justificativa: f.j });
        await atualizarPerfil(revogar ? "Banimento revogado." : "Aluno banido.");
      },
    );
  },
});

// Recarrega os dados e volta ao perfil aberto
async function atualizarPerfil(msg) {
  formAnterior = null;
  await carregar();
  redesenharPerfil();
  if (msg) toast(msg);
}

// ---------------------------------------------------------------------------
// Histórico geral (RF18) com filtro por sala e aluno
// ---------------------------------------------------------------------------

V.his = () => {
  const q = F.hisQ.toLowerCase(),
    l = db.reqs
      .filter(
        (x) =>
          (!F.hisSala || x.room === F.hisSala) &&
          (F.hisTipo === "todos" || x.type === F.hisTipo) &&
          (F.hisSt === "todos" || x.status === F.hisSt) &&
          (!q || [usr(x.owner), ...(x.hist || []).map((h) => usr(h.to))].some((u) => (u.name + " " + u.email + " " + u.mat).toLowerCase().includes(q))),
      )
      .sort((a, b) => b.at - a.at);
  return `${cab("Histórico", "Todas as reservas e empréstimos, com filtro por sala e por aluno.")}
<div class="row start mb" style="gap:10px;align-items:flex-end">
  <div class="field" style="margin:0;min-width:200px"><label class="lbl" for="hs">Sala</label><select id="hs" onchange="A.f('hisSala',this.value)">${opts([["", "Todas as salas"], ...db.rooms.map((r) => [r.id, r.code + " · " + r.name + (r.active === false ? " (removida)" : "")])], F.hisSala)}</select></div>
  <div class="field" style="margin:0;min-width:160px"><label class="lbl" for="ht">Tipo</label><select id="ht" onchange="A.f('hisTipo',this.value)">${opts([["todos", "Todos"], ["reserva", "Reserva"], ["emprestimo", "Empréstimo"]], F.hisTipo)}</select></div>
  <div class="field" style="margin:0;min-width:160px"><label class="lbl" for="hst">Status</label><select id="hst" onchange="A.f('hisSt',this.value)">${opts([["todos", "Todos"], ...Object.entries(STATUS).map(([k, v]) => [k, v[0]])], F.hisSt)}</select></div>
  <label class="search grow" style="margin:0;min-width:220px">${ic("search", "sm")}<span class="sr">Aluno</span><input id="busca-h" value="${esc(F.hisQ)}" placeholder="Aluno: nome, e-mail ou matrícula" oninput="A.busca('hisQ',this)"></label>
</div>
<div class="card p0"><div class="tbl-wrap"><table class="tbl">
  <thead><tr><th>Nº</th><th>Tipo</th><th>Aluno</th><th>Sala</th><th>Período</th><th>Retirada</th><th>Devolução</th><th>Status</th></tr></thead>
  <tbody>${
    l
      .map(
        (x) =>
          `<tr class="click" onclick="A.detalhe('${x.id}')"><td class="mono xs m">${codigo(x)}</td><td>${badge(x.type === "reserva" ? "Reserva" : "Empréstimo", x.type === "reserva" ? "blue" : "gray")}</td><td>${quem(usr(x.owner), 24)}${x.hist && x.hist.length ? `<div class="m xs">+ ${x.hist.length} transferência(s)</div>` : ""}</td><td class="mono b">${esc(room(x.room).code)}</td><td class="mono xs">${periodo(x)}</td><td class="mono xs m">${x.out ? fmt(x.out) : "—"}</td><td class="mono xs m">${x.retAt ? fmt(x.retAt) : "—"}</td><td>${stBadge(x)}</td></tr>`,
      )
      .join("") || `<tr><td colspan="8"><div class="empty">Nenhum registro encontrado.</div></td></tr>`
  }</tbody>
</table></div></div>`;
};

// ---------------------------------------------------------------------------
// Alertas (RF07, RF10, RF13, RF21)
// ---------------------------------------------------------------------------

const SEV = { critico: ["Crítico", "red"], atencao: ["Atenção", "amber"], info: ["Informação", "blue"] };
V.ale = () => {
  const todos = (db.alerts || []).slice().sort((a, b) => b.at - a.at),
    porSt = todos.filter((a) => a.st === F.aleSt),
    l = porSt.filter((a) => F.ale === "todos" || a.s === F.ale);
  return `${cab("Alertas do sistema", "Retiradas e devoluções sem registro em até 2h, fotos não enviadas e cancelamentos.")}
<div class="tabs">${[
    ["pendente", "Pendentes"],
    ["tratado", "Tratados"],
  ]
    .map(([k, t]) => `<button class="${F.aleSt === k ? "on" : ""}" onclick="A.f('aleSt','${k}')">${t}${k === "pendente" && alertasPendentes().length ? `<span class="pill-n">${alertasPendentes().length}</span>` : ""}</button>`)
    .join("")}</div>
${chips(
  [
    ["todos", "Todos", porSt.length],
    ["critico", "Crítico", porSt.filter((a) => a.s === "critico").length],
    ["atencao", "Atenção", porSt.filter((a) => a.s === "atencao").length],
    ["info", "Informação", porSt.filter((a) => a.s === "info").length],
  ],
  "ale",
)}
${
  l.length
    ? l
        .map((a) => {
          const x = req(a.req),
            u = x ? usr(x.user) : null;
          return `<div class="card alert-c ${a.s}${a.st === "tratado" ? " tratado" : ""}"><div class="row top">
  <div class="grow"><div class="row start" style="gap:6px">${x ? lbl(codigo(x)) : ""}${badge(...SEV[a.s])}${a.st === "tratado" ? badge("Tratado", "gray") : ""}</div>
  <p class="b" style="margin-top:6px">${esc(a.t)}</p>
  ${x ? `<p class="m s">${esc(u.name)} · sala <b class="mono">${esc(room(x.room).code)}</b> · ${periodo(x)}</p>` : ""}
  <p class="lbl" style="margin-top:6px">${fmt(a.at)}${a.st === "tratado" ? ` · tratado por ${esc(primeiro(usr(a.by).name))} em ${fmt(a.resAt)}` : ""}</p></div>
  <div class="row nw" style="gap:6px">${x ? `<a class="btn sec sm" href="mailto:${esc(u.email)}?subject=${encodeURIComponent("iSala · " + codigo(x))}">${ic("mail", "sm")} Contatar</a><button class="btn ghost sm" onclick="A.detalhe('${x.id}')">Ver</button>` : ""}${a.st === "pendente" ? `<button class="btn sm" onclick="A.tratar('${a.id}')">${ic("check", "sm")} Marcar como tratado</button>` : ""}</div>
</div></div>`;
        })
        .join("")
    : vazio(F.aleSt === "pendente" ? "Nenhum alerta pendente." : "Nenhum alerta tratado.", "bell")
}`;
};
A.tratar = (id) =>
  executar(async () => {
    await api("POST", `/api/alertas/${id}/tratar`, {});
    await recarregar("Alerta marcado como tratado.");
  });

// ---------------------------------------------------------------------------
// Registros de ações da secretaria (RNF07)
// ---------------------------------------------------------------------------

V.log = () => {
  const q = F.logQ.toLowerCase(),
    l = (db.log || []).filter((r) => !q || (r.acao + " " + r.det + " " + usr(r.by).name).toLowerCase().includes(q)).sort((a, b) => b.at - a.at);
  return `${cab("Registros", "Log das ações da secretaria com autor, data e hora.")}
<label class="search">${ic("search", "sm")}<span class="sr">Buscar</span><input id="busca-l" value="${esc(F.logQ)}" placeholder="Buscar por ação, aluno ou sala" oninput="A.busca('logQ',this)"></label>
<div class="card p0"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Data e hora</th><th>Autor</th><th>Ação</th><th>Detalhes</th></tr></thead><tbody>${
    l.map((r) => `<tr><td class="mono xs" style="white-space:nowrap">${fmt(r.at)}</td><td class="s">${esc(usr(r.by).name)}</td><td class="s b">${esc(r.acao)}</td><td class="s m">${esc(r.det)}</td></tr>`).join("") ||
    `<tr><td colspan="4"><div class="empty">Nenhuma ação registrada ainda.</div></td></tr>`
  }</tbody></table></div></div>`;
};
