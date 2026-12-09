// CSV/zip do projeto, IndexedDB (idb-keyval, stores sob demanda) e exemplo. Contrato em AGENTS.md.
import { createStore, get, set, setMany, del, values } from '../vendor/idb-keyval.js';
import { normalizarCodigo, grupoDoCodigo, kmParaMetros } from './regras.js';

const COLUNAS = ['id', 'rodovia', 'km', 'sentido', 'codigo', 'velocidade', 'acao', 'dimensao', 'suporte', 'acao_suporte',
  'lat', 'lon', 'imagem', 'prancha', 'observacao'];
const OBRIGATORIAS = ['id', 'rodovia', 'km', 'codigo', 'acao', 'lat', 'lon'];
const ACOES = ['COL', 'EX', 'RET', 'REM'];

// Sob demanda: createStore abre o IndexedDB na hora, e o módulo precisa ser importável no node --test.
const lojas = {};
const loja = nome => (lojas[nome] ??= createStore(`sv-${nome}`, 'kv'));

function decodificar(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); } // Excel pt-BR regrava em ANSI
}

// shortcut: campo entre aspas com quebra de linha dentro não é aceito (D5 e Excel não geram), usar um parser completo se aparecer.
const campos = linha => [...linha.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;]*))/g)]
  .map(m => (m[1] != null ? m[1].replace(/""/g, '"') : m[2]));

const numero = s => (s.trim() === '' ? NaN : Number(s.replace(',', '.')));

function paraItem(o) {
  const n = normalizarCodigo(o.codigo);
  return {
    id: o.id, rodovia: o.rodovia, km: o.km, kmM: kmParaMetros(o.km), sentido: o.sentido, codigo: n.codigo,
    velocidade: o.velocidade || n.velocidade, acao: o.acao.toUpperCase(), dimensao: o.dimensao, suporte: o.suporte,
    acao_suporte: o.acao_suporte, lat: numero(o.lat), lon: numero(o.lon), imagem: o.imagem, prancha: o.prancha,
    observacao: o.observacao, grupo: grupoDoCodigo(n.codigo),
  };
}

export function lerCsv(bytes) {
  const linhas = decodificar(bytes).split(/\r?\n/);
  const cab = campos(linhas[0]).map(h => h.trim().toLowerCase());
  const faltam = OBRIGATORIAS.filter(c => !cab.includes(c));
  if (faltam.length) return { itens: [], erros: [`faltam as colunas: ${faltam.join(', ')}`] };
  const itens = [], erros = [], ids = new Set();
  linhas.slice(1).forEach((linha, k) => {
    if (!linha.replace(/;/g, '').trim()) return; // linha vazia ou só ';;;' (o Excel deixa)
    const vals = campos(linha);
    const item = paraItem(Object.fromEntries(COLUNAS.map(c => [c, (vals[cab.indexOf(c)] ?? '').trim()])));
    // |lat| ≤ 90 também pega o '-19.1234' que o Excel pt-BR transforma em -191234
    const erro = !item.id ? 'sem id'
      : ids.has(item.id) ? 'id repetido'
      : !item.rodovia ? 'sem rodovia'
      : !ACOES.includes(item.acao) ? `ação "${item.acao}" não é COL, EX, RET nem REM`
      : !(Math.abs(item.lat) <= 90 && Math.abs(item.lon) <= 180) ? 'sem lat/lon válida'
      : '';
    if (erro) erros.push(`linha ${k + 2}${item.id ? ` (${item.id})` : ''}: ${erro}`);
    else { ids.add(item.id); itens.push(item); }
  });
  return { itens, erros };
}

export async function importarArquivo(file) {
  const itens = [], erros = [];
  const ler = (bytes, nome) => {
    const r = lerCsv(bytes);
    itens.push(...r.itens);
    erros.push(...r.erros.map(e => `${nome}: ${e}`));
  };
  let zip, imagens = [];
  if (/\.zip$/i.test(file.name)) {
    zip = await globalThis.JSZip.loadAsync(file);
    const nomes = Object.keys(zip.files).filter(n => !zip.files[n].dir && !n.startsWith('__MACOSX'));
    const csvs = nomes.filter(n => /\.csv$/i.test(n));
    if (!csvs.length) return { rodovias: [], total: 0, erros: [`${file.name}: o .zip não tem CSV`] };
    for (const n of csvs) ler(await zip.file(n).async('uint8array'), n);
    imagens = nomes.filter(n => /(^|\/)imagens\/[^/]+$/i.test(n));
  } else if (/\.csv$/i.test(file.name)) {
    ler(new Uint8Array(await file.arrayBuffer()), file.name);
  } else {
    return { rodovias: [], total: 0, erros: [`${file.name}: use um .csv ou um .zip`] };
  }
  if (!itens.length) return { rodovias: [], total: 0, erros };

  globalThis.navigator?.storage?.persist?.()?.catch(() => {});
  for (let i = 0; i < imagens.length; i += 100) { // em lotes, para não segurar milhares de Blobs na memória
    const lote = await Promise.all(imagens.slice(i, i + 100)
      .map(async n => [`imagens/${n.split('/').pop()}`, await zip.file(n).async('blob')]));
    await setMany(lote, loja('imagens'));
  }
  // Substitui só o projeto das rodovias do arquivo; os registros de campo ficam como estão.
  const porRodovia = Map.groupBy(itens, i => i.rodovia);
  const importadoEm = new Date().toISOString();
  await setMany([...porRodovia].map(([rodovia, its]) => [rodovia, { rodovia, itens: its, arquivo: file.name, importadoEm }]),
    loja('projeto'));
  return { rodovias: [...porRodovia.keys()], total: itens.length, erros };
}

export async function listarItens() { return (await values(loja('projeto'))).flatMap(p => p.itens); }
export async function salvarRegistro(reg) { await set(reg.id, reg, loja('registros')); }
export async function listarRegistros() { return values(loja('registros')); }
export async function apagarRegistro(id) { await del(id, loja('registros')); }
export async function proximoN() {
  return (await listarRegistros()).reduce((max, r) => Math.max(max, r.n || 0), 0) + 1;
}
export async function salvarFoto(id, blob) { await set(id, blob, loja('fotos')); }
export async function lerFoto(id) { return get(id, loja('fotos')); }
export async function lerImagemProjeto(nome) { return get(nome, loja('imagens')); }

// [codigo, velocidade, acao]. Os itens 10 e 11 são o par no mesmo ponto (mesmo suporte, dois lados).
const EXEMPLO = [
  ['R-1', '', 'COL'], ['A-18', '', 'EX'], ['MQ', '', 'COL'], ['C-34', '', 'EX'], ['MP-1', '', 'COL'],
  ['R-6a', '', 'RET'], ['MAE', '', 'COL'], ['ESC-1', '', 'EX'], ['IE-12', '', 'REM'], ['A-21a', '', 'COL'],
  ['R-19', '80', 'COL'], ['A-2a', '', 'EX'],
  ['R-7', '', 'REM'], ['MAD', '', 'COL'], ['AC-1', '', 'RET'], ['R-2', '', 'EX'], ['MQ-2', '', 'COL'],
  ['C-34', '', 'RET'], ['A-32b', '', 'REM'], ['R-19', '60', 'EX'], ['MA', '', 'COL'], ['IE-1', '', 'COL'],
];

// Pista norte-sul a 50 m a leste do ponto: uma placa a cada 25 m, alternando os lados (40 m / 60 m a leste).
// Vizinhas ficam a 32 m, fora do raio do pop-up uma da outra; só o par divide o ponto. A mais longe fica a ~253 m.
export function exemploPerto(lat, lon) {
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos(lat * Math.PI / 180));
  return EXEMPLO.map(([codigo, velocidade, acao], k) => {
    const p = (k <= 10 ? k : k - 1) - 10; // posição na pista, de -10 a 10; o par fica em 0
    const lado = Math.abs(p) % 2;
    return paraItem({
      id: `DEMO-P001-${String(k + 1).padStart(2, '0')}`, rodovia: 'DEMO',
      km: `100+${String(250 + 25 * p).padStart(3, '0')}`, sentido: (lado || k === 11) ? 'Decrescente' : 'Crescente',
      codigo, velocidade, acao, dimensao: '', suporte: '', acao_suporte: '',
      lat: (lat + 25 * p * mLat).toFixed(7), lon: (lon + (40 + 20 * lado) * mLon).toFixed(7),
      imagem: '', prancha: '1', observacao: 'exemplo para treino',
    });
  });
}
