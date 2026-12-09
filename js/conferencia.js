// Folha inferior de conferência (premissa §5.2), foto carimbada e placa fora do projeto. Contrato em AGENTS.md.
import { perguntaDe, respostasPossiveis, situacaoDe, precisaFoto, normalizarCodigo, noRaio } from './regras.js';
import { salvarRegistro, salvarFoto, proximoN, lerImagemProjeto, listarItens } from './dados.js';

const ROTULO = {
  sim: 'Sim', 'nao-outra': 'Não, existe outra placa no local', 'nao-nada': 'Não, não existe placa no local',
  'nao-outro-lugar': 'Não, está implantada em outro lugar', retirada: 'Sim', 'nao-retirada': 'Não',
};
const ACAO = { COL: 'COL · a colocar', EX: 'EX · existente', RET: 'RET · a retirar', REM: 'REM · a remanejar' };
const SENTIDOS = ['Crescente', 'Decrescente', 'Ambos'];
// "nao-outra" não tem foto no registro do projeto, mas a folha pede a da placa existente (vai no F-).
const pedeFoto = (r) => r === 'nao-outra' || precisaFoto(r);
const comCodigo = (r) => r === 'nao-outra' || r === 'fora';
const z = (v, n = 2) => String(v).padStart(n, '0');
const nomeCod = (o) => o.codigo + (o.velocidade ? ` ${o.velocidade} km/h` : '');

let atual = null; // a folha aberta

// Props que o elemento conhece viram propriedade; o resto (aria-*, capture) vira atributo.
function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in el ? (el[k] = v) : el.setAttribute(k, v);
  el.append(...filhos.filter((f) => f != null));
  return el;
}

// aoFechar: só quando o técnico fecha sem salvar ("Pular"); uma folha trocada por outra não chama.
function novaFolha(titulo, aoFechar) {
  if (atual?.mexeu) return null; // nunca descarta o que o técnico já começou a responder
  atual?.fechar();
  const corpo = h('div', { className: 'conf-corpo' });
  const erro = h('p', { className: 'conf-erro', role: 'alert' });
  const rodape = h('div', { className: 'conf-rodape' });
  const el = h('section', { className: 'conf-folha', role: 'dialog', 'aria-label': titulo }, corpo, erro, rodape);
  const f = {
    el, corpo, erro, rodape, urls: [], mexeu: false,
    fechar() {
      el.remove();
      f.urls.forEach((u) => URL.revokeObjectURL(u));
      if (atual === f) atual = null;
    },
  };
  el.addEventListener('click', () => { f.mexeu = true; });
  rodape.append(h('button', { type: 'button', className: 'conf-pular', textContent: 'Pular', onclick: () => { f.fechar(); aoFechar?.(); } }));
  document.body.append(el);
  return (atual = f);
}

export function abrirConferencia(candidatos, pos, { aoSalvar, aoFechar } = {}) {
  const f = novaFolha('Conferência da placa', aoFechar);
  if (!f) return;
  if (candidatos.length === 1) return ficha(f, candidatos[0], pos, aoSalvar);
  f.corpo.append(
    h('h2', { textContent: `${candidatos.length} placas aqui. Qual você está conferindo?` }),
    ...candidatos.map((c) => h('button', { type: 'button', className: 'conf-candidato', onclick: () => ficha(f, c, pos, aoSalvar) },
      h('strong', { textContent: nomeCod(c.item) }), h('span', { textContent: resumo(c) }))),
  );
}

export function abrirForaDoProjeto(pos, { aoSalvar, aoFechar } = {}) {
  const f = novaFolha('Placa fora do projeto', aoFechar);
  if (f) ficha(f, { item: null }, pos, aoSalvar);
}

function resumo({ item, distM }) {
  const dist = Number.isFinite(distM) ? ` · a ${Math.round(distM)} m` : '';
  return `${ACAO[item.acao] ?? item.acao} · km ${item.km} · ${item.sentido || 'sentido não informado'}${dist}`;
}

function ficha(f, cand, pos, aoSalvar) {
  const { item } = cand;
  const st = { resposta: item ? null : 'fora', sentido: item?.sentido || '', foto: null, ponto: null };
  const toggle = (rotulo, ativo, onclick) => h('button', { type: 'button', textContent: rotulo, 'aria-pressed': String(ativo), onclick });
  const marcar = (grupo, rotulo) => grupo.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === rotulo)));

  const codigo = h('input', { name: 'codigo', autocomplete: 'off', autocapitalize: 'characters', enterKeyHint: 'done' });
  const obs = h('input', { name: 'obs', autocomplete: 'off', placeholder: 'Opcional' });
  const arquivo = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const previa = h('img', { className: 'conf-previa', alt: 'Foto tirada', hidden: true });
  const btnFoto = h('button', { type: 'button', textContent: 'Tirar foto', onclick: () => arquivo.click() });
  arquivo.onchange = () => {
    st.foto = arquivo.files[0] || null;
    if (!st.foto) return;
    const url = URL.createObjectURL(st.foto);
    f.urls.push(url);
    Object.assign(previa, { src: url, hidden: false });
    btnFoto.textContent = 'Trocar foto';
  };
  const pontoTxt = h('p', { className: 'conf-ponto-txt' });
  const btnEstou = h('button', { type: 'button', textContent: 'Estou nela', onclick: marcarPonto });
  const sentidos = h('div', { className: 'conf-sentido', role: 'group', 'aria-label': 'Sentido' },
    ...SENTIDOS.map((s) => toggle(s, s === st.sentido, () => { st.sentido = s; marcar(sentidos, s); })));
  const respostas = item && h('div', { className: 'conf-respostas' },
    ...respostasPossiveis(item.acao).map((r) => toggle(ROTULO[r], false, () => { st.resposta = r; marcar(respostas, ROTULO[r]); atualizar(); })));

  const sec = {
    codigo: h('label', { className: 'conf-campo' }, item ? 'Código da placa existente' : 'Código da placa', codigo),
    ponto: h('div', { className: 'conf-ponto' }, h('p', { textContent: 'Vá até a placa e toque em "Estou nela".' }), btnEstou, pontoTxt),
    sentido: h('div', { className: 'conf-campo' }, h('span', { textContent: 'Sentido' }), sentidos),
    foto: h('div', { className: 'conf-foto' }, btnFoto, arquivo, previa),
    obs: h('label', { className: 'conf-campo' }, 'Observação', obs),
  };
  function atualizar() {
    const r = st.resposta;
    sec.codigo.hidden = !comCodigo(r);
    sec.ponto.hidden = r !== 'nao-outro-lugar';
    sec.sentido.hidden = sec.foto.hidden = !(r && pedeFoto(r));
    sec.obs.hidden = !r;
    f.erro.textContent = '';
  }

  function marcarPonto() {
    pontoTxt.textContent = 'Lendo o GPS…';
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        st.ponto = { lat: c.latitude, lon: c.longitude, acc: c.accuracy };
        pontoTxt.textContent = `Ponto marcado: ${c.latitude.toFixed(6)}, ${c.longitude.toFixed(6)} ±${Math.round(c.accuracy)} m`;
      },
      (e) => { pontoTxt.textContent = ''; f.erro.textContent = `Não consegui ler o GPS (${e.message}). Tente de novo.`; },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  async function salvar() {
    const r = st.resposta;
    const falta = !r ? 'Escolha uma resposta.'
      : comCodigo(r) && !codigo.value.trim() ? 'Digite o código da placa.'
      : r === 'nao-outro-lugar' && !st.ponto ? 'Vá até a placa e toque em "Estou nela".'
      : pedeFoto(r) && !st.sentido ? 'Escolha o sentido.'
      : pedeFoto(r) && !st.foto ? 'Tire a foto da placa.' : '';
    f.erro.textContent = falta;
    if (falta) return;
    btnSalvar.disabled = true;
    btnSalvar.textContent = 'Salvando…';
    let regs;
    try {
      regs = await gravar(item, r, st, pos, codigo.value, obs.value.trim());
    } catch (e) {
      f.erro.textContent = `Não foi possível salvar: ${e?.message || e}. Tente de novo.`;
      btnSalvar.disabled = false;
      btnSalvar.textContent = 'Salvar';
      return;
    }
    f.fechar();
    regs.forEach((reg) => aoSalvar?.(reg));
  }

  const cab = item
    ? [h('div', { className: 'conf-placa' }, h('span', { className: 'conf-codigo', textContent: nomeCod(item) })),
      h('p', { className: 'conf-info', textContent: resumo(cand) }),
      h('h2', { textContent: perguntaDe(item.acao) }), respostas]
    : [h('h2', { textContent: 'Placa fora do projeto' })];
  f.corpo.replaceChildren(...cab, sec.codigo, sec.ponto, sec.sentido, sec.foto, sec.obs);
  if (item?.imagem) {
    lerImagemProjeto(item.imagem).then((b) => {
      if (!b || !f.el.isConnected) return;
      const url = URL.createObjectURL(b);
      f.urls.push(url);
      f.corpo.querySelector('.conf-placa').prepend(h('img', { src: url, alt: `Placa ${item.codigo} no projeto` }));
    }).catch(() => {}); // sem imagem, o código grande já identifica a placa
  }
  const btnSalvar = h('button', { type: 'button', className: 'conf-salvar', textContent: 'Salvar', onclick: salvar });
  f.rodape.append(btnSalvar);
  atualizar();
}

// Foto antes dos registros: um registro gravado nunca aponta para foto que não existe.
async function gravar(item, r, st, pos, codigoDigitado, obs) {
  const agora = new Date(), em = agora.toISOString();
  const n = await proximoN();
  const gps = (r === 'nao-outro-lugar' ? st.ponto : pos) || {};
  // shortcut: rodovia e km do F- avulso vêm da placa do projeto mais perto (até 300 m); melhorar com o KMZ hectométrico.
  const perto = item ?? (await listarItens().then((its) => noRaio(its, pos.lat, pos.lon, 300)[0]?.item).catch(() => null)) ?? {};
  const base = {
    rodovia: perto.rodovia ?? '', km: perto.km ?? '', sentido: pedeFoto(r) ? st.sentido : item.sentido,
    lat: gps.lat ?? null, lon: gps.lon ?? null, acc: gps.acc ?? null, fotoId: null, obs, em, atualizadoEm: em,
  };
  // shortcut: reconferir sobrescreve o registro (n e em novos) e a foto antiga fica sem dono no IDB; melhorar se o campo pedir histórico.
  const regs = [];
  if (item) {
    regs.push({ ...base, id: item.id, n, projetoId: item.id, resposta: r, situacao: situacaoDe(r),
      codigo: item.codigo, velocidade: item.velocidade });
  }
  if (comCodigo(r)) {
    const nf = item ? n + 1 : n;
    regs.push({ ...base, id: `F-${z(nf, 4)}`, n: nf, projetoId: null, resposta: 'fora', situacao: situacaoDe('fora'),
      ...normalizarCodigo(codigoDigitado.trim()) });
  }
  const comFoto = regs.at(-1);
  if (pedeFoto(r)) {
    comFoto.fotoId = `foto-${z(comFoto.n, 4)}`;
    await salvarFoto(comFoto.fotoId, await carimbar(st.foto, linhasCarimbo(comFoto, agora)));
  }
  for (const reg of regs) await salvarRegistro(reg);
  return regs;
}

function linhasCarimbo(reg, q) {
  const quando = `${z(q.getDate())}/${z(q.getMonth() + 1)}/${q.getFullYear()} ${z(q.getHours())}:${z(q.getMinutes())}`;
  const onde = reg.lat == null ? 'sem GPS' : `${reg.lat.toFixed(6)}, ${reg.lon.toFixed(6)} ±${Math.round(reg.acc)} m`;
  return [
    `${quando} · ${onde}`,
    `${reg.rodovia || '—'} km ${reg.km || '—'} · ${reg.sentido}`,
    `SV · ${nomeCod(reg)}${reg.obs ? ` · ${reg.obs}` : ''}`,
  ];
}

export async function carimbar(arquivo, linhas) {
  const img = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const w = Math.round(img.width * k), alt = Math.round(img.height * k);
  const cv = h('canvas', { width: w, height: alt });
  const g = cv.getContext('2d');
  g.drawImage(img, 0, 0, w, alt);
  img.close();
  const fs = Math.max(14, Math.round(Math.min(w, alt) * 0.03)), lh = Math.round(fs * 1.3), pad = Math.round(fs * 0.6);
  const faixa = linhas.length * lh + 2 * pad;
  g.fillStyle = 'rgba(0, 0, 0, 0.72)';
  g.fillRect(0, alt - faixa, w, faixa);
  Object.assign(g, { fillStyle: '#fff', font: `bold ${fs}px sans-serif`, textBaseline: 'top' });
  linhas.forEach((l, i) => g.fillText(l, pad, alt - faixa + pad + i * lh, w - 2 * pad));
  return new Promise((ok, falha) => cv.toBlob((b) => (b ? ok(b) : falha(new Error('falha ao gerar o JPEG'))), 'image/jpeg', 0.75));
}
