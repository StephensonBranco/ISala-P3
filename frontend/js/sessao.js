/* ==========================================================================
   iSala · sessão do aluno, fotos, transferência de chave, conta e avisos
   - Sessão ativa: foto de abertura com lembretes (RF10), devolução, transferência (RF09)
   - Verificação periódica de prazos: alertas de 2h (RF07), lembretes de foto (RF10)
   - Conta: perfil e foto (RF22), senha, penalidades (RF20), histórico (RF18), cancelamento (RF13)
   - Central de avisos (RF14)
   Carregado por último: desenha a primeira tela.
   ========================================================================== */

// ---------------------------------------------------------------------------
// Regras da sessão
// ---------------------------------------------------------------------------

// Sessão ativa = chave com o aluno e ainda não devolvida (no máximo uma por aluno)
const sessaoAtiva = (u) => db.reqs.find((x) => x.user === u.id && x.status === "aprovada" && x.out && !x.retAt);

// Um empréstimo imediato por vez, e nunca com uma chave em mãos
function bloqueioEmprestimo(u) {
  if (sessaoAtiva(u)) return "Você já está com a chave de uma sala. Devolva-a antes de pedir um empréstimo imediato.";
  const x = db.reqs.find((r) => r.owner === u.id && r.type === "emprestimo" && (r.status === "pendente" || (r.status === "aprovada" && !r.out)));
  if (!x) return "";
  return x.status === "pendente"
    ? `Você já tem um empréstimo imediato (${codigo(x)}) aguardando aprovação. Aguarde a resposta da secretaria ou cancele o pedido.`
    : `Seu empréstimo ${codigo(x)} foi aprovado. Retire a chave na secretaria antes de pedir outro.`;
}

const lembretesAbertura = (x) => (x.out && !x.pO ? Math.min(MAX_LEMBRETES, Math.floor((Date.now() - x.out) / INTERVALO_LEMBRETE)) : 0);
const convitesPara = (u) => db.reqs.filter((x) => x.tr && x.tr.m === "email" && x.tr.to === u.email && x.status === "aprovada" && x.out && !x.retAt);

// Número exibido na aba Sessão: convites recebidos e foto de abertura pendente
function pendenciasSessao(u) {
  const a = sessaoAtiva(u);
  return convitesPara(u).length + (a && a.owner === u.id && !a.pO ? 1 : 0);
}

const duracao = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ""}` : `${m} min`);

// ---------------------------------------------------------------------------
// Câmera e fotos (RF10, RNF10)
// ---------------------------------------------------------------------------

let stream = null,
  fotoCb = null;
function pararCamera() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
}
// Abre a câmera (ao vivo ou a nativa do celular) e devolve { img, at } ao callback
function capturar(titulo, instrucao, cb) {
  fotoCb = cb;
  abrir(
    M(
      titulo,
      "Foto panorâmica obrigatória",
      `<div class="cam col">
  <p class="s">${instrucao}</p>
  <video id="v" autoplay playsinline muted aria-label="Visualização da câmera" style="display:none"></video>
  <div class="err-msg" id="m" role="alert"></div>
  <button class="btn lg block" id="sh" onclick="A.tirarFoto()">${ic("cam", "sm")} Tirar foto</button>
  <input type="file" id="fi" accept="image/jpeg,image/png" capture="environment" hidden onchange="A.fotoArquivo(this)">
</div>`,
    ),
  );
  // Sem câmera ao vivo (ex.: HTTP pelo IP no celular), "Tirar foto" abre a câmera nativa do aparelho
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
  navigator.mediaDevices
    .getUserMedia({ video: { facingMode: { ideal: "environment" } } })
    .then((s) => {
      if (!modal) return s.getTracks().forEach((t) => t.stop());
      stream = s;
      const v = $("#v");
      if (v) {
        v.srcObject = s;
        v.style.display = "";
      }
    })
    .catch(() => {}); // sem permissão ou sem HTTPS: "Tirar foto" usa a câmera nativa
}
const entregarFoto = (img) => {
  const cb = fotoCb;
  fotoCb = null;
  pararCamera();
  modal = null;
  cb({ img, at: Date.now() });
};
Object.assign(A, {
  tirarFoto() {
    const v = $("#v");
    if (!stream) {
      const fi = $("#fi");
      return fi && fi.click();
    }
    if (!v || !v.videoWidth) return err("A câmera ainda não está pronta.");
    const c = document.createElement("canvas"),
      k = Math.min(1, 1024 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    entregarFoto(c.toDataURL("image/jpeg", 0.7));
  },
  fotoArquivo(input) {
    const f = input.files[0];
    if (!f) return;
    const e = validarImagem(f);
    if (e) return err(e);
    reduzirImagem(f, 1024, false, entregarFoto);
  },
});

// ---------------------------------------------------------------------------
// Ações do aluno na sessão
// ---------------------------------------------------------------------------

// Quem pode receber uma chave (conferência rápida; a regra vale no servidor)
function podeReceber(u, x) {
  if (x.user === u.id) return "Você já é o responsável por esta chave.";
  if (bloqueio(u)) return bloqueio(u);
  if (sessaoAtiva(u)) return "Devolva a chave que está com você antes de receber outra.";
  return "";
}
let codigoLido = ""; // código do QR Code em análise

Object.assign(A, {
  fotoAbertura(id) {
    const x = req(id);
    capturar("Foto de abertura", `Fotografe a sala <b>${esc(room(x.room).code)}</b> inteira, como você a encontrou.`, (f) =>
      executar(async () => {
        await api("POST", `/api/solicitacoes/${id}/foto-abertura`, { foto: f.img });
        await recarregar("Foto de abertura registrada.");
      }),
    );
  },
  devolver(id) {
    const x = req(id);
    capturar("Foto de fechamento", `Fotografe a sala <b>${esc(room(x.room).code)}</b> inteira: organizada, com luzes e equipamentos desligados.`, (f) =>
      executar(async () => {
        await api("POST", `/api/solicitacoes/${id}/devolver`, { foto: f.img });
        await recarregar("Foto registrada. Leve a chave à secretaria.");
      }),
    );
  },
  // RF09: transferência de posse por QR Code ou e-mail
  transferir(id) {
    abrir(
      M(
        "Transferir chave",
        "O novo responsável precisa aceitar a transferência.",
        `<p class="s mb">Como o novo responsável vai receber a chave?</p>
<div class="opt-grid">
  <button class="opt" onclick="A.trMetodo('${id}','qr')">${ic("qr", "lg")}<p class="b mt2">QR Code</p><p class="m xs">Ele escaneia o código na sua tela</p></button>
  <button class="opt" onclick="A.trMetodo('${id}','email')">${ic("mail", "lg")}<p class="b mt2">E-mail</p><p class="m xs">Ele recebe um aviso no sistema</p></button>
</div>
<div class="note info mt">${ic("cam", "sm")}<div>Depois de escolher, tire a foto panorâmica da sala. Ela registra o estado da sala no momento do repasse.</div></div>`,
      ),
    );
  },
  trMetodo(id, m) {
    const x = req(id),
      gerar = (email) =>
        capturar("Foto da transferência", `Fotografe a sala <b>${esc(room(x.room).code)}</b> no momento do repasse da chave.`, (f) =>
          executar(async () => {
            await api("POST", `/api/solicitacoes/${id}/transferencia`, { metodo: m, email, foto: f.img });
            await carregar();
            if (m === "qr") return A.mostrarQR(id);
            R();
            toast("Convite enviado para " + email);
          }),
        );
    if (m === "qr") return gerar();
    formulario(
      { titulo: "Transferir por e-mail", ok: "Continuar", campos: [{ n: "e", l: "E-mail institucional do novo responsável", tipo: "email", req: true, ph: "colega@ic.ufal.br" }] },
      (f) => {
        const em = f.e.trim().toLowerCase();
        if (!/@ic\.ufal\.br$/.test(em)) return "Informe um e-mail com final @ic.ufal.br.";
        if (em === me().email) return "Informe o e-mail de outro aluno.";
        gerar(em);
      },
    );
  },
  mostrarQR(id) {
    const x = req(id);
    if (!x || !x.tr || x.tr.m !== "qr") return R();
    const vencido = x.tr.exp < Date.now();
    abrir(
      M(
        "Transferir por QR Code",
        `Sala ${esc(room(x.room).code)}`,
        `<div style="text-align:center">
  <p class="s">Peça para o novo responsável abrir <b>Sessão → Ler QR Code</b> e apontar a câmera para este código.</p>
  ${vencido ? nota("Este código expirou. Gere um novo.", "warn", "clock") : `<div class="qr mt" id="qr" data-tk="${esc(x.tr.tk)}"></div>`}
  <p class="m xs mt">Código: <b class="mono" style="user-select:all;font-size:15px;letter-spacing:.08em">${esc(x.tr.tk)}</b></p>
  <p class="lbl mt2">${vencido ? "expirado" : "válido até " + hm(x.tr.exp)}</p>
</div>`,
        `<button class="btn sec" onclick="A.novoQR('${id}')">Gerar novo código</button><button class="btn" onclick="fechar()">Fechar</button>`,
      ),
    );
  },
  novoQR(id) {
    executar(async () => {
      await api("POST", `/api/solicitacoes/${id}/transferencia/novo-codigo`, {});
      await carregar();
      A.mostrarQR(id);
    });
  },
  cancelarTr(id) {
    executar(async () => {
      await api("DELETE", `/api/solicitacoes/${id}/transferencia`, {});
      await recarregar("Transferência cancelada.");
    });
  },
  // Código lido pela câmera ou digitado
  codigo(c) {
    c = String(c || "").trim().toUpperCase();
    if (!c) return toast("Digite ou leia o código de transferência.", true);
    executar(async () => {
      const r = await api("POST", "/api/transferencias/codigo", { codigo: c });
      await carregar();
      codigoLido = c;
      A.perguntaAceite(String(r.id));
    });
  },
  perguntaAceite(id) {
    const x = req(id);
    if (!x) return toast("Chave não encontrada.", true);
    abrir(
      M(
        "Aceitar a chave?",
        `Sala ${esc(room(x.room).code)} · ${esc(room(x.room).name)}`,
        `<div class="row start nw" style="gap:12px">${avatar(usr(x.user), 44)}<p class="s"><b>${esc(usr(x.user).name)}</b> quer transferir para você a chave da sala <b>${esc(room(x.room).code)}</b>. Horário combinado de devolução: <b>${x.end}</b>.</p></div>
<div class="note info mt">${ic("info", "sm")}<div>Ao aceitar, você passa a ser o responsável pela chave e deverá enviar a foto de fechamento na devolução.</div></div>`,
        `<button class="btn danger" onclick="A.aceitar('${id}',0)">Recusar</button><button class="btn" onclick="A.aceitar('${id}',1)">${ic("check", "sm")} Aceitar chave</button>`,
      ),
    );
  },
  aceitar(id, ok) {
    executar(async () => {
      await api("POST", `/api/solicitacoes/${id}/transferencia/responder`, { aceitar: !!ok, codigo: codigoLido || undefined });
      codigoLido = "";
      modal = null;
      if (ok) tab = "ses";
      await recarregar(ok ? "Chave recebida. Agora você é o responsável pela sala." : "Transferência recusada.");
    });
  },
  lerQR() {
    if (!window.jsQR) return toast("Leitor de QR indisponível. Digite o código.", true);
    abrir(
      M(
        "Ler QR Code",
        "Aponte a câmera para o código na tela de quem vai transferir a chave.",
        `<div class="cam"><video id="v" autoplay playsinline muted aria-label="Visualização da câmera" style="display:none"></video><div class="err-msg" id="m" role="alert"></div>
  <button class="btn sec block" onclick="$('#qf').click()">${ic("cam", "sm")} Fotografar o QR Code</button>
  <input type="file" id="qf" accept="image/*" capture="environment" hidden onchange="A.qrArquivo(this)"></div>`,
      ),
    );
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
      return err(
        window.isSecureContext === false
          ? "O navegador só libera a câmera ao vivo em HTTPS ou localhost. Use o botão abaixo para fotografar o QR Code ou digite o código."
          : "Câmera indisponível neste navegador. Use o botão abaixo para fotografar o QR Code ou digite o código.",
      );
    const pedir = () =>
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } }).catch((e) => {
        // restrições não atendidas pelo aparelho: tenta qualquer câmera
        if (e && (e.name === "OverconstrainedError" || e.name === "NotFoundError")) return navigator.mediaDevices.getUserMedia({ video: true });
        throw e;
      });
    pedir()
      .then((s) => {
        stream = s;
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d", { willReadFrequently: true });
        const varrer = () => {
          const video = $("#v");
          if (!stream || !video) return;
          if (!video.srcObject) {
            video.srcObject = stream;
            video.style.display = "";
          }
          if (video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height),
              lido = jsQR(img.data, img.width, img.height);
            if (lido && lido.data) {
              pararCamera();
              modal = null;
              R();
              return A.codigo(lido.data);
            }
          }
          requestAnimationFrame(varrer);
        };
        varrer();
      })
      .catch((e) => {
        const n = e && e.name;
        err(
          n === "NotAllowedError" || n === "SecurityError"
            ? "A permissão da câmera foi negada. Libere a câmera para este site (ícone de cadeado ao lado do endereço) ou fotografe o QR Code pelo botão abaixo."
            : n === "NotReadableError"
              ? "A câmera está sendo usada por outro aplicativo. Feche-o e tente de novo, ou fotografe o QR Code pelo botão abaixo."
              : n === "NotFoundError"
                ? "Nenhuma câmera encontrada. Fotografe o QR Code pelo botão abaixo ou digite o código."
                : "Não foi possível abrir a câmera. Fotografe o QR Code pelo botão abaixo ou digite o código.",
        );
      });
  },
  // Lê o QR Code a partir de uma foto tirada com a câmera nativa (funciona sem HTTPS)
  qrArquivo(inp) {
    const f = inp.files && inp.files[0];
    inp.value = "";
    if (!f) return;
    const url = URL.createObjectURL(f),
      im = new Image();
    im.onload = () => {
      const max = 1600,
        k = Math.min(1, max / Math.max(im.width, im.height)),
        canvas = document.createElement("canvas");
      canvas.width = Math.round(im.width * k);
      canvas.height = Math.round(im.height * k);
      const cx = canvas.getContext("2d", { willReadFrequently: true });
      cx.drawImage(im, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const d = cx.getImageData(0, 0, canvas.width, canvas.height),
        lido = jsQR(d.data, d.width, d.height);
      if (lido && lido.data) {
        pararCamera();
        modal = null;
        R();
        return A.codigo(lido.data);
      }
      err("Não encontrei um QR Code na foto. Chegue mais perto, com boa luz, e tente de novo.");
    };
    im.onerror = () => {
      URL.revokeObjectURL(url);
      err("Não foi possível ler a foto. Tente de novo.");
    };
    im.src = url;
  },
  // RF13: cancelamento de pedido pendente ou de reserva aprovada antes da retirada
  cancelar(id) {
    const x = req(id);
    confirmar(
      "Cancelar solicitação?",
      `${tipoNome(x)} ${codigo(x)} · sala ${esc(room(x.room).code)} · ${periodo(x)}. A sala volta a ficar livre e a secretaria é avisada.`,
      "Cancelar solicitação",
      async () => {
        await api("POST", `/api/solicitacoes/${id}/cancelar`, {});
        await concluir("Solicitação cancelada.");
      },
      true,
    );
  },
});

// ---------------------------------------------------------------------------
// Tela Sessão
// ---------------------------------------------------------------------------

function cartaoSessao(x, u) {
  const fim = ts(x.date, x.end),
    resta = Math.round((fim - Date.now()) / MIN),
    recebida = x.user !== x.owner ? x.hist[x.hist.length - 1] : null,
    k = lembretesAbertura(x);
  let foto = "";
  if (!recebida) {
    if (!x.pO)
      foto = `<div class="stepbox" style="border-color:var(--am-bd);background:var(--am-bg)">
  <div class="row nw start" style="gap:10px"><span class="num" style="background:var(--a)">${ic("cam", "sm")}</span><div class="grow"><b class="s">Envie a foto panorâmica de abertura</b><p class="xs" style="color:var(--am-tx)">${Date.now() < x.out + PRAZO_FOTO ? `Prazo: até ${hm(x.out + PRAZO_FOTO)} (5 min após a retirada)` : `Prazo vencido · ${k} de ${MAX_LEMBRETES} lembrete(s) enviados`}</p></div></div>
  ${k >= MAX_LEMBRETES ? `<div class="note err mt">${ic("alert", "sm")}<div>A secretaria foi alertada: foto de abertura não enviada.</div></div>` : ""}
  <button class="btn block lg mt" onclick="A.fotoAbertura('${x.id}')">${ic("cam", "sm")} Tirar foto de abertura</button></div>`;
    else
      foto = `<div class="card"><div class="row"><b class="s">Foto de abertura</b>${badge("Registrada", "green")}</div><div class="photo-ok mt2"><img src="${x.pO.img}" alt="Foto de abertura da sala"><span>${badge("às " + hm(x.pO.at), "navy")}</span></div></div>`;
  } else
    foto = nota(`Você recebeu a chave de <b>${esc(usr(recebida.from).name)}</b> às ${hm(recebida.at)}${recebida.m === "manual" ? " (transferência feita pela secretaria)" : ""}. A foto de fechamento será sua responsabilidade.`, "info", "swap");

  let acoes;
  if (x.ret === "pendente")
    acoes = `<div class="stepbox done"><div class="row nw start" style="gap:10px"><span class="num ok">${ic("check", "sm")}</span><b class="s">Foto de fechamento enviada às ${hm(x.pC.at)}</b></div><div class="photo-ok mt"><img src="${x.pC.img}" alt="Foto de fechamento da sala"></div></div>
<div class="stepbox"><div class="row nw start" style="gap:10px"><span class="num">2</span><div><b class="s">Leve a chave à secretaria</b><p class="m xs">A devolução é concluída quando a secretaria confirmar o recebimento.</p></div></div>${badge("Aguardando secretaria", "blue")}
<button class="btn ghost block mt" onclick="A.devolver('${x.id}')">Refazer foto de fechamento</button></div>`;
  else if (x.tr)
    acoes = `<div class="card"><div class="row"><b class="s">${ic("swap", "sm")} Transferência aguardando resposta</b>${badge("Pendente", "blue")}</div>
<p class="m s mt2">${x.tr.m === "qr" ? `QR Code gerado às ${hm(x.tr.at)} · ${x.tr.exp < Date.now() ? "expirado" : "válido até " + hm(x.tr.exp)}` : `Convite enviado para <b>${esc(x.tr.to)}</b>`}</p>
<div class="row mt" style="gap:8px">${x.tr.m === "qr" ? `<button class="btn sm" onclick="A.mostrarQR('${x.id}')">${ic("qr", "sm")} Mostrar QR Code</button>` : "<span></span>"}<button class="btn danger sm" onclick="A.cancelarTr('${x.id}')">Cancelar transferência</button></div></div>`;
  else
    acoes = `<button class="act${!x.pO && !recebida ? " off" : ""}" onclick="${!x.pO && !recebida ? "toast('Envie a foto de abertura antes de transferir a chave.',true)" : `A.transferir('${x.id}')`}"><span class="box">${ic("swap")}</span><div class="grow"><b class="s">Transferir chave</b><p class="m xs">QR Code ou e-mail · foto da sala obrigatória</p></div>${ic("right")}</button>
<button class="act" onclick="A.devolver('${x.id}')"><span class="box">${ic("ret")}</span><div class="grow"><b class="s">Devolver chave</b><p class="m xs">Foto panorâmica de fechamento obrigatória</p></div>${ic("right")}</button>`;

  return `<div class="key-card">
  <div class="row">${lbl("chave ativa")}${ic("key", "lg")}</div>
  <div class="big mt2">${esc(room(x.room).code)}</div><p style="opacity:.7" class="s">${esc(room(x.room).name)} · ${esc(x.cat || tipoNome(x))}</p>
  <div class="sep"></div>
  <div class="row">
    <div>${lbl("retirada")}<p class="b">${hm(x.out)}</p></div>
    <div style="text-align:right">${lbl("devolução combinada")}<p class="b${resta < 15 ? " warn" : ""}">${x.end} · ${resta >= 0 ? "faltam " + duracao(resta) : "há " + duracao(-resta)}</p></div>
  </div>
</div>
<div class="col mt">${foto}${acoes}${x.type === "reserva" ? `
<div class="note warn">${ic("clock", "sm")}<div><b>Lembrete de devolução</b><br>Devolva a chave até ${x.end}. Se a devolução não for registrada em até 2h após esse horário, a secretaria é alertada.</div></div>` : ""}</div>`;
}

V.ses = (u) => {
  const ativa = sessaoAtiva(u),
    convites = convitesPara(u),
    aguardando = db.reqs.filter((x) => x.owner === u.id && x.status === "aprovada" && !x.out).sort((a, b) => ts(a.date, a.start) - ts(b.date, b.start)),
    pend = db.reqs.filter((x) => x.owner === u.id && x.status === "pendente").sort((a, b) => ts(a.date, a.start) - ts(b.date, b.start));
  const conv = convites
    .map(
      (x) => `<div class="card" style="border-color:var(--bl-bd)"><div class="row start nw" style="gap:12px">${avatar(usr(x.user), 40)}<p class="s"><b>${esc(usr(x.user).name)}</b> quer transferir para você a chave da sala <b>${esc(room(x.room).code)}</b>.</p></div>
<div class="row mt" style="gap:8px"><button class="btn danger sm" onclick="A.aceitar('${x.id}',0)">Recusar</button><button class="btn sm" onclick="A.aceitar('${x.id}',1)">${ic("check", "sm")} Aceitar</button></div></div>`,
    )
    .join("");
  const receber = `<div class="card mt"><b class="s">Receber chave de um colega</b><p class="m xs" style="margin-bottom:10px">Leia o QR Code na tela de quem está com a chave.</p>
<button class="btn block" onclick="A.lerQR()">${ic("qr", "sm")} Ler QR Code</button>
<div class="row nw mt2" style="gap:8px"><label class="sr" for="cd">Código</label><input id="cd" placeholder="ou digite o código" autocomplete="off"><button class="btn sec" onclick="A.codigo($('#cd').value)">OK</button></div></div>`;
  const lista = (titulo, l, extra) =>
    l.length
      ? `<div class="sec-t"><h2 style="font-size:15px">${titulo}</h2></div>${l
          .map(
            (x) => `<div class="card"><div class="row">${lbl(codigo(x))}${stBadge(x)}</div><p class="b mt2">${esc(room(x.room).code)} · ${esc(room(x.room).name)}</p><p class="s">${x.date === today() ? "Hoje" : fdk(x.date)} · ${x.start}–${x.end} · ${esc(x.cat)}</p>${extra(x)}
<button class="btn danger sm mt" onclick="A.cancelar('${x.id}')">Cancelar solicitação</button></div>`,
          )
          .join("")}`
      : "";
  return `${conv}
${ativa ? cartaoSessao(ativa, u) : `<div class="card empty">${ic("key")}<b>Nenhuma chave com você</b><p class="m s">Quando a secretaria registrar a retirada, a sessão aparece aqui.</p></div>${receber}`}
${lista("Aprovadas · retire a chave", aguardando, (x) => `<div class="note ok mt">${ic("key", "sm")}<div>Retire a chave na secretaria${x.type === "reserva" ? ` a partir das ${x.start}` : " agora"}. Depois da retirada você terá 5 minutos para enviar a foto de abertura.</div></div>`)}
${lista("Aguardando aprovação", pend, () => "")}`;
};

// ---------------------------------------------------------------------------
// Tela Conta: perfil, senha, penalidades e histórico
// ---------------------------------------------------------------------------

const CT = { f: "todos", open: null };
function trocarFoto(input) {
  const f = input.files[0];
  if (!f) return;
  const e = validarImagem(f);
  if (e) return toast(e, true);
  reduzirImagem(f, 240, true, (url) =>
    executar(async () => {
      await api("POST", "/api/conta/foto", { foto: url });
      await recarregar("Foto de perfil atualizada.");
    }),
  );
}
Object.assign(A, {
  senha(e) {
    e.preventDefault();
    const form = e.target,
      f = Object.fromEntries(new FormData(form)),
      msg = (t, ok) => {
        $("#m").textContent = ok ? "" : t;
        $("#ok").textContent = ok ? t : "";
      };
    if (f.nova.length < 8) return msg("A nova senha deve ter pelo menos 8 caracteres.");
    if (f.nova === f.atual) return msg("A nova senha deve ser diferente da atual.");
    if (f.nova !== f.conf) return msg("A confirmação não confere com a nova senha.");
    executar(async () => {
      await api("POST", "/api/conta/senha", { atual: f.atual, nova: f.nova });
      form.reset();
      msg("Senha alterada com sucesso.", true);
    });
  },
  ctFiltro(v) {
    CT.f = v;
    R();
  },
  ctOpen(id) {
    CT.open = CT.open === id ? null : id;
    R();
  },
});

V.conta = (u) => {
  const ativos = strikesAtivos(u),
    r = restricaoAtiva(u),
    antigos = (u.strikes || []).filter((s) => !ativos.includes(s));
  const meus = db.reqs.filter((x) => x.owner === u.id || (x.hist || []).some((h) => h.to === u.id)).sort((a, b) => b.at - a.at);
  const filtros = {
    todos: () => true,
    and: (x) => x.status === "pendente" || x.status === "aprovada",
    conc: (x) => x.status === "concluida",
    out: (x) => ["recusada", "cancelada", "expirada"].includes(x.status),
  };
  const l = meus.filter(filtros[CT.f]);
  // RF10/RNF02: o aluno só vê as fotos que ele mesmo registrou
  const minhasFotos = (x) => {
    const f = [];
    if (x.owner === u.id && x.pO) f.push(["Abertura", x.pO]);
    (x.hist || []).forEach((h) => h.from === u.id && h.ph && f.push(["Transferência", h.ph]));
    if (x.user === u.id && x.pC) f.push(["Fechamento", x.pC]);
    return f;
  };
  const historico = l
    .map((x) => {
      const aberto = CT.open === x.id,
        fotos = minhasFotos(x),
        cancelavel = x.owner === u.id && (x.status === "pendente" || (x.status === "aprovada" && !x.out));
      return `<div class="hist-i"><button onclick="A.ctOpen('${x.id}')" aria-expanded="${aberto}"><span class="tag ${x.type === "reserva" ? "res" : "emp"}">${x.type === "reserva" ? "RES" : "EMP"}</span><div class="grow"><div class="row start" style="gap:6px"><b class="s">${esc(room(x.room).code)}</b>${stBadge(x)}</div><p class="m xs mono">${periodo(x)}</p></div>${ic(aberto ? "up" : "down")}</button>
${
  aberto
    ? `<div class="body"><p class="lbl">${codigo(x)} · ${esc(x.cat || "")}</p><p class="s mt2">${esc(x.why)}</p>
<div class="kv mt"><div>${lbl("Solicitado")}<b class="xs">${fmt(x.at)}</b></div><div>${lbl("Retirada")}<b class="xs">${x.out ? fmt(x.out) : "—"}</b></div><div>${lbl("Devolução")}<b class="xs">${x.retAt ? fmt(x.retAt) : "—"}</b></div><div>${lbl("Avaliado por")}<b class="xs">${x.by ? esc(usr(x.by).name) : "—"}</b></div></div>
${x.just ? `<div class="note ${x.status === "recusada" ? "err" : "gray"} mt">${ic("info", "sm")}<div>${x.status === "recusada" ? "Motivo da recusa" : "Observação da secretaria"}: ${esc(x.just)}</div></div>` : ""}
${x.hist && x.hist.length ? `<p class="m xs mt">Transferências: ${x.hist.map((h) => `${esc(primeiro(usr(h.from).name))} → ${esc(primeiro(usr(h.to).name))} às ${hm(h.at)}`).join(" · ")}</p>` : ""}
${fotos.length ? `<div class="photos mt">${fotos.map(([t, f]) => `<div class="photo"><div class="im"><img src="${f.img}" alt="Foto de ${t.toLowerCase()}"></div><div class="cap"><b>${t}</b><div class="m mono xs">${fmt(f.at)}</div></div></div>`).join("")}</div>` : ""}
${cancelavel ? `<button class="btn danger sm mt" onclick="A.cancelar('${x.id}')">Cancelar solicitação</button>` : ""}</div>`
    : ""
}</div>`;
    })
    .join("");
  return `
<div class="card"><div class="row nw start" style="gap:14px">${avatar(u, 72)}<div class="grow"><b style="font-size:16px">${esc(u.name)}</b><p class="m xs mono trunc">${esc(u.email)}</p><p class="m xs">Matrícula ${esc(u.mat)}${u.course ? " · " + esc(u.course) : ""}</p><div class="mt2">${badge(...situacao(u))}</div></div></div>
  <div class="g2 mt" style="grid-template-columns:1fr 1fr"><label class="btn sec sm">${ic("cam", "sm")} Alterar foto<input type="file" accept="image/jpeg,image/png" hidden onchange="trocarFoto(this)"></label><button class="btn sec sm" onclick="A.out()">${ic("out", "sm")} Sair</button></div>
</div>
<div class="card"><div class="row"><div><b class="s">Tema</b><p class="m xs">${document.documentElement.dataset.tema === "escuro" ? "Escuro" : "Claro"}</p></div><button class="btn sec sm" onclick="A.tema()">${ic(document.documentElement.dataset.tema === "escuro" ? "sun" : "moon", "sm")} Alternar</button></div>
<div class="row mt"><div><b class="s">Privacidade</b><p class="m xs">Como seus dados e fotos são usados</p></div><button class="btn ghost sm" onclick="A.privacidade()">Ver aviso</button></div></div>

<div class="sec-t"><h2 style="font-size:15px">Minhas penalidades</h2><span class="m xs">${ativos.length} de 3 strikes ativos</span></div>
${banido(u) ? `<div class="panel ban"><div><b class="s">Banimento permanente</b><p class="xs" style="opacity:.7">${esc(u.ban.why || "")}</p></div></div>` : ""}
${r && !banido(u) ? `<div class="panel rst"><div><b class="s">Restrição ativa</b><p class="xs">Reservas e empréstimos bloqueados até ${fd(r.exp)}</p></div><div style="text-align:right"><b style="font-size:20px">${diasAte(r.exp)}</b><div class="lbl" style="color:inherit">dias</div></div></div>` : ""}
${
  ativos.length
    ? ativos.map((s, i) => `<div class="strike"><span class="n">${i + 1}</span><div class="grow"><p class="s b">${esc(s.why)}</p><p class="m xs mono">${fd(s.at)}${s.room ? " · sala " + esc(room(s.room).code) : ""}</p></div><div class="exp${diasAte(s.exp) <= 30 ? " soon" : ""}"><b class="xs">${diasAte(s.exp)} dias</b><div class="m xs mono">expira ${fd(s.exp)}</div></div></div>`).join("")
    : `<div class="note ok">${ic("check", "sm")}<div>Nenhum strike ativo. Continue assim!</div></div>`
}
${antigos.length ? `<p class="m xs mt2">${antigos.length} strike(s) expirado(s) ou removido(s) no histórico.</p>` : ""}

<form class="card mt" onsubmit="A.senha(event)" novalidate>
  <h3>Alterar senha</h3>
  <div class="field"><label class="lbl" for="sa">Senha atual</label><input id="sa" type="password" name="atual" autocomplete="current-password" required></div>
  <div class="field"><label class="lbl" for="sn">Nova senha</label><input id="sn" type="password" name="nova" placeholder="Mínimo de 8 caracteres" autocomplete="new-password" required></div>
  <div class="field"><label class="lbl" for="sc">Confirmar nova senha</label><input id="sc" type="password" name="conf" autocomplete="new-password" required></div>
  <div class="err-msg" id="m" role="alert"></div><p class="s" id="ok" style="color:var(--g)"></p>
  <button class="btn block" style="margin-top:12px">Salvar nova senha</button>
</form>

<div class="sec-t"><h2 style="font-size:15px">Meu histórico</h2><span class="m xs">${meus.length} registro(s)</span></div>
<div class="chips">${[
    ["todos", "Todos"],
    ["and", "Em andamento"],
    ["conc", "Concluídos"],
    ["out", "Recusados/cancelados"],
  ]
    .map(([k, t]) => `<button class="chip${CT.f === k ? " on" : ""}" onclick="A.ctFiltro('${k}')">${t}</button>`)
    .join("")}</div>
${historico || vazio("Nenhum registro nesta categoria.", "hist")}`;
};

// ---------------------------------------------------------------------------
// Central de avisos (RF14)
// ---------------------------------------------------------------------------

let marcarLidos = false;
V.avisos = (u) => {
  const l = (db.notes || []).filter((n) => n.u === u.id).sort((a, b) => b.at - a.at);
  marcarLidos = true;
  return l.length
    ? `<p class="m xs mb">Pedidos aprovados ou recusados, transferências, lembretes de foto e penalidades.</p>${l
        .map((n) => `<div class="notif${n.read ? "" : " new"}"><span class="box">${ic(n.ic || "bell", "sm")}</span><div class="grow"><p class="s">${esc(n.t)}</p><p class="m xs mono">${fmt(n.at)}</p></div>${n.read ? "" : `<span class="dot d-blue" aria-label="não lido"></span>`}</div>`)
        .join("")}`
    : vazio("Você não tem avisos.", "bell");
};

// ---------------------------------------------------------------------------
// Depois de cada desenho
// ---------------------------------------------------------------------------

function depoisDeDesenhar() {
  // Câmera: reconecta o vídeo ao fluxo após redesenhar
  const v = $("#v");
  if (v && stream && !v.srcObject) v.srcObject = stream;
  // QR Code da transferência
  const q = $("#qr");
  if (q && q.dataset.tk && !q.childElementCount) {
    try {
      new QRCode(q, { text: q.dataset.tk, width: 180, height: 180 });
    } catch (e) {
      q.innerHTML = `<p class="m xs" style="width:180px;padding:20px 0">QR indisponível sem internet. Use o código abaixo.</p>`;
    }
  }
  // Avisos exibidos passam a contar como lidos
  if (marcarLidos) {
    marcarLidos = false;
    const u = me();
    const novos = (db.notes || []).filter((n) => u && n.u === u.id && !n.read);
    if (novos.length) {
      novos.forEach((n) => (n.read = true));
      api("POST", "/api/notificacoes/lidas", {}).catch(() => {});
    }
  }
}

// Atualização automática: busca o estado no servidor a cada 20 s
// (prazos, lembretes, aprovações e transferências feitas por outras pessoas)
setInterval(async () => {
  if (!db.me || document.hidden) return;
  try {
    await carregar();
  } catch (e) {
    return;
  }
  const campo = document.activeElement;
  if (modal || (campo && /INPUT|TEXTAREA|SELECT/.test(campo.tagName))) return;
  R();
}, 20000);

// Início: trata links recebidos por e-mail (?confirmar=... e ?redefinir=...) e carrega os dados
async function iniciar() {
  const p = new URLSearchParams(location.search);
  if (p.has("confirmar") || p.has("redefinir")) history.replaceState(null, "", location.pathname);
  if (p.get("confirmar")) {
    try {
      const r = await api("POST", "/api/auth/confirmar", { token: p.get("confirmar") });
      pendEmail = r.email;
      mode = "ok";
    } catch (e) {
      erroLink = e.message + " Entre com seu e-mail e senha para pedir um novo link.";
      mode = "link";
    }
  } else if (p.get("redefinir")) {
    tokenLink = p.get("redefinir");
    mode = "nova";
  }
  try {
    await carregar();
  } catch (e) {
    toast(e.message, true);
  }
  if (db.me) {
    const u = me();
    tab = u && u.role === "sec" ? "dash" : "home";
  }
  R();
}
iniciar();
