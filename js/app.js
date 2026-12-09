// Liga os módulos nas abas Mapa · Números · Exportar · Projeto (AGENTS.md, PLANO.md A6).
import { RAIO_POPUP_M, PRECISAO_MAX_M, GRUPOS_FORA_PADRAO, noRaio, filtrar, kmParaMetros, distanciaM } from './regras.js';
import { importarArquivo, listarItens, listarRegistros, exemploPerto } from './dados.js';
import { criarMapa, desenhar, seguirGps } from './mapa.js';
import { abrirConferencia, abrirForaDoProjeto } from './conferencia.js';
import { renderNumeros, renderExportar } from './saidas.js';

const $ = (s) => document.querySelector(s);
const CABECALHO = 'id;rodovia;km;sentido;codigo;velocidade;acao;dimensao;suporte;acao_suporte;lat;lon;imagem;prancha;observacao';
const SITUACAO = { implantada: 'implantada', 'implantada-fora-posicao': 'implantada fora da posição', pendente: 'pendente',
  retirada: 'retirada', 'nao-retirada': 'não retirada', 'fora-projeto': 'fora do projeto' };

let itens = [], registros = [], visiveis = [], pos = null, aba = 'mapa';
const pulados = new Set(); // "Pular" vale só nesta sessão: recarregar o app oferece a placa de novo
let gruposFora = lerGruposFora();

function lerGruposFora() {
  try { return JSON.parse(localStorage.getItem('sv-grupos-fora')) ?? GRUPOS_FORA_PADRAO; } catch { return GRUPOS_FORA_PADRAO; }
}

// Movimento reduzido: o Leaflet anima zoom e pan em JS, fora do alcance do CSS; vale para o mapa criado a seguir.
const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (calmo) L.Map.mergeOptions({ zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false });

const mapa = criarMapa($('#mapa'));
mapa.zoomControl.remove(); // o padrão do Leaflet fica no canto de cima e com rótulos em inglês
L.control.zoom({ position: 'bottomleft', zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(mapa);

let tAviso;
function avisar(texto, fixo = false) {
  const el = $('#aviso');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(tAviso);
  if (!fixo) tAviso = setTimeout(() => { el.hidden = true; }, 4000);
}

// Km digitado como "141" ou "141+500"; vira metros para o filtrar().
function km(v) {
  v = v.trim();
  return !v ? '' : v.includes('+') ? kmParaMetros(v) : Number(v.replace(',', '.')) * 1000;
}

function opcoes(sel, valores) {
  const atual = sel.value;
  sel.replaceChildren(sel.options[0], ...valores.map((v) => new Option(v, v)));
  sel.value = valores.includes(atual) ? atual : '';
}

const porProjeto = () => new Map(registros.filter((r) => r.projetoId).map((r) => [r.projetoId, r]));

function atualizar() {
  window.__sv = { itens, registros };
  const form = $('#form-filtros'), f = Object.fromEntries(new FormData(form));
  opcoes(form.rodovia, [...new Set(itens.map((i) => i.rodovia))].sort());
  opcoes(form.grupo, [...new Set(itens.map((i) => i.grupo))].filter((g) => !gruposFora.includes(g)).sort());
  visiveis = filtrar(itens, porProjeto(), { ...f, rodovia: form.rodovia.value, grupo: form.grupo.value,
    kmDe: km(f.kmDe), kmAte: km(f.kmAte), gruposFora });
  desenhar(mapa, visiveis, registros, tocar);
  const ativos = ['rodovia', 'kmDe', 'kmAte', 'grupo', 'situacao'].filter((k) => form[k].value).length;
  $('#contagem').textContent = itens.length ? `${visiveis.length} placas${ativos ? ` · ${ativos} filtro${ativos > 1 ? 's' : ''}` : ''}` : '';
  $('#vazio').hidden = itens.length > 0;
}

function conferir(candidatos) {
  abrirConferencia(candidatos, pos, { aoSalvar, aoFechar: () => candidatos.forEach((c) => pulados.add(c.item.id)) });
}

// Pop-up sozinho: só no Mapa, com GPS bom, sem folha aberta, nas placas visíveis ainda sem resposta.
function verificar() {
  if (!pos || pos.acc > PRECISAO_MAX_M || aba !== 'mapa' || $('.conf-folha')) return;
  const respondidos = porProjeto();
  const perto = noRaio(visiveis.filter((i) => !respondidos.has(i.id) && !pulados.has(i.id)), pos.lat, pos.lon, RAIO_POPUP_M);
  if (perto.length) conferir(perto);
}

// shortcut: tocar num F- só mostra o código; corrigir ou apagar um F- fica para quando o campo pedir.
function tocar(item, reg) {
  if (item === reg) return avisar(`${reg.codigo} · fora do projeto · ${reg.km ? `km ${reg.km}` : reg.id}`);
  conferir([{ item, distM: pos ? distanciaM(pos.lat, pos.lon, item.lat, item.lon) : NaN }]);
}

function aoSalvar(reg) {
  registros = [...registros.filter((r) => r.id !== reg.id), reg];
  atualizar();
  avisar(`Salvo: ${reg.codigo} ${SITUACAO[reg.situacao] ?? reg.situacao}`);
  verificar(); // placa vizinha no mesmo ponto abre em seguida
}

// A folha de conferência (conferencia.js) vira diálogo para teclado e leitor de tela: o foco entra nela ao abrir,
// Esc equivale a "Pular" e, ao fechar, o foco volta para onde estava.
let focoAntes = null;
// Botão voltar do Android: a folha aberta ganha uma entrada no histórico; voltar fecha a folha (= "Pular") em vez
// de fechar o app. Fechou por Salvar/Pular? A entrada sai do histórico.
new MutationObserver(() => {
  const folha = $('.conf-folha');
  if (folha && !history.state?.svFolha) history.pushState({ svFolha: true }, '');
  if (!folha && history.state?.svFolha) history.back();
  if (folha && !folha.hasAttribute('tabindex')) {
    focoAntes ??= document.activeElement;
    folha.tabIndex = -1;
    folha.focus({ preventScroll: true });
  } else if (!folha && focoAntes) {
    focoAntes.focus({ preventScroll: true });
    focoAntes = null;
  }
}).observe(document.body, { childList: true });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('.conf-folha .conf-pular')?.click();
});
addEventListener('popstate', () => $('.conf-folha .conf-pular')?.click());

const aqui = () => (pos ? Promise.resolve(pos) : new Promise((ok, falha) => navigator.geolocation.getCurrentPosition(
  ({ coords: c }) => ok({ lat: c.latitude, lon: c.longitude, acc: c.accuracy }), falha,
  { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 })));
// e.message vem do navegador, em inglês; o código do erro já diz o motivo.
const semGps = (e) => (e?.code === 1 ? 'GPS bloqueado: permita a localização para este site nas configurações do navegador.'
  : 'Sem sinal de GPS. Ligue a localização, vá para um lugar aberto e tente de novo.');

$('#centralizar').addEventListener('click', () => {
  if (pos) mapa.setView([pos.lat, pos.lon], Math.max(mapa.getZoom(), 18), { animate: !calmo });
  else avisar('Aguardando o GPS…');
});

// Sem GPS ainda, a leitura leva até 20 s: o botão diz o que está fazendo e não abre duas folhas.
$('#fora').addEventListener('click', async ({ currentTarget: b }) => {
  const texto = b.textContent;
  Object.assign(b, { disabled: true, textContent: 'Lendo o GPS…' });
  try { abrirForaDoProjeto(await aqui(), { aoSalvar }); } catch (e) { avisar(semGps(e)); }
  Object.assign(b, { disabled: false, textContent: texto });
});

const form = $('#form-filtros');
form.addEventListener('input', atualizar);
form.addEventListener('reset', () => setTimeout(atualizar));

// Abas: o mapa fica sempre montado por baixo (o Leaflet não lida bem com contêiner escondido); os painéis cobrem.
function mostrar(nome) {
  aba = nome;
  document.querySelectorAll('.painel').forEach((s) => { s.hidden = s.id !== `aba-${nome}`; });
  $('#aba-mapa').inert = nome !== 'mapa';
  document.querySelectorAll('nav.abas button').forEach((b) => {
    if (b.dataset.aba === nome) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const vazio = !itens.length && !registros.length;
  if (nome === 'numeros') vazio ? semProjeto($('#numeros')) : renderNumeros($('#numeros'), itens, registros, gruposFora);
  if (nome === 'exportar') vazio ? semProjeto($('#exportar')) : renderExportar($('#exportar'));
  if (nome === 'projeto') renderProjeto();
  if (nome === 'mapa') verificar();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-aba], [data-ir]');
  if (b) mostrar(b.dataset.aba ?? b.dataset.ir);
  if (e.target.closest('.conf-candidato')) $('.conf-folha')?.focus(); // a lista virou a ficha: o foco não fica no body
});

// Sem projeto, Números e Exportar mostram o mesmo aviso do mapa, não uma tabela de zeros nem botões que exportam nada.
function semProjeto(el) {
  const v = $('#vazio').cloneNode(true);
  v.removeAttribute('id');
  v.hidden = false;
  el.replaceChildren(v);
}

function renderProjeto() {
  const porRodovia = Map.groupBy(itens, (i) => i.rodovia);
  $('#projeto-atual').textContent = porRodovia.size
    ? `${[...porRodovia].map(([r, its]) => `${r}: ${its.length} placas`).join(' · ')}. ${registros.length} respostas de campo guardadas neste celular.`
    : 'Nenhum projeto neste celular. Importe o CSV (ou o .zip com as imagens) ou carregue o exemplo para treinar.';
  const grupos = [...new Set([...itens.map((i) => i.grupo), ...gruposFora])].sort();
  $('#grupos-lista').replaceChildren(...grupos.map((g) => {
    const caixa = Object.assign(document.createElement('input'), { type: 'checkbox', value: g, checked: gruposFora.includes(g) });
    const rotulo = document.createElement('label');
    rotulo.append(caixa, g);
    return rotulo;
  }));
}

$('#grupos').addEventListener('change', () => {
  gruposFora = [...document.querySelectorAll('#grupos-lista input:checked')].map((c) => c.value);
  localStorage.setItem('sv-grupos-fora', JSON.stringify(gruposFora));
  atualizar();
});

async function importar(file) {
  const res = $('#projeto-resultado');
  res.classList.remove('erro');
  res.textContent = `Importando ${file.name}…`;
  try {
    const r = await importarArquivo(file);
    itens = await listarItens();
    const linhas = [r.total ? `${r.rodovias.join(', ')}: ${r.total} placas importadas.` : 'Nenhuma placa importada.'];
    if (r.erros.length) linhas.push(`${r.erros.length === 1 ? '1 linha ficou' : `${r.erros.length} linhas ficaram`} de fora:`);
    const lista = document.createElement('ul');
    lista.append(...r.erros.map((e) => Object.assign(document.createElement('li'), { textContent: e })));
    res.replaceChildren(...linhas.map((t) => Object.assign(document.createElement('p'), { textContent: t })), r.erros.length ? lista : '');
    res.classList.toggle('erro', !r.total);
    const novos = itens.filter((i) => r.rodovias.includes(i.rodovia));
    if (novos.length) mapa.fitBounds(L.latLngBounds(novos.map((i) => [i.lat, i.lon])), { padding: [24, 24], maxZoom: 17, animate: !calmo });
  } catch (e) {
    res.textContent = `Não foi possível importar ${file.name}: ${e?.message || e}`;
    res.classList.add('erro');
  }
  atualizar();
  renderProjeto();
}

$('#btn-importar').addEventListener('click', () => $('#importar').click());
$('#importar').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // permite reimportar o mesmo arquivo corrigido
  if (file) importar(file);
});

// Sem salvarProjeto em dados.js: o exemplo passa pelo mesmo caminho de um CSV importado e fica guardado.
$('#exemplo').addEventListener('click', async ({ currentTarget: b }) => {
  const res = $('#projeto-resultado');
  b.disabled = true;
  res.classList.remove('erro');
  res.textContent = 'Lendo o GPS…';
  let p;
  try { p = await aqui(); } catch (e) {
    res.textContent = semGps(e);
    res.classList.add('erro');
  }
  if (p) {
    const colunas = CABECALHO.split(';');
    const csv = [CABECALHO, ...exemploPerto(p.lat, p.lon).map((i) => colunas.map((c) => i[c] ?? '').join(';'))].join('\n');
    await importar(new File([csv], 'projeto-sv_DEMO.csv'));
  }
  b.disabled = false;
});

try {
  [itens, registros] = await Promise.all([listarItens(), listarRegistros()]);
} catch (e) {
  avisar(`Não consegui ler os dados guardados no celular: ${e?.message || e}`, true);
}
atualizar();

const gpsFraco = $('#gps-fraco');
seguirGps(mapa, (p) => {
  pos = p;
  gpsFraco.hidden = p.acc <= PRECISAO_MAX_M;
  gpsFraco.textContent = `GPS fraco (±${Math.round(p.acc)} m). O pop-up não abre sozinho: toque na placa.`;
  verificar();
});

// Shell offline (sw.js); falha aqui só tira o modo offline, o app segue funcionando.
navigator.serviceWorker?.register('./sw.js').catch((e) => avisar(`Modo sem internet indisponível: ${e.message}`));
