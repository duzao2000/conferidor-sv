// Regras puras do Conferidor SV (sem DOM e sem IndexedDB). Contrato em AGENTS.md.

export const RAIO_POPUP_M = 30, PRECISAO_MAX_M = 50;
export const GRUPOS_FORA_PADRAO = ['Marcador de alinhamento'];
export const COR = { implantada: '#2e7d32', 'implantada-fora-posicao': '#2e7d32', retirada: '#2e7d32', pendente: '#ef6c00', 'fora-projeto': '#1565c0', 'nao-retirada': '#c62828', 'nao-conferido': '#757575' };

// MP01 → MP-1, C-034 → C-34, R -24B → R-24b, R-19.8 → R-19 a 80 km/h (26-cadastro-sv §Códigos).
export function normalizarCodigo(bruto) {
  const s = String(bruto ?? '').toUpperCase().replace(/\s+/g, '');
  const m = /^([A-Z]+)-?(\d+)([A-Z]?)(?:\.(\d+))?$/.exec(s);
  if (!m) return { codigo: s, velocidade: '' };
  const [, prefixo, num, letra, dec] = m;
  const r19 = prefixo === 'R' && Number(num) === 19;
  const codigo = `${prefixo}-${Number(num)}${letra.toLowerCase()}${dec && !r19 ? '.' + dec : ''}`;
  return { codigo, velocidade: r19 && dec ? String(Number(dec) * 10) : '' };
}

const GRUPO_POR_PREFIXO = {
  R: 'Regulamentação', A: 'Advertência', AC: 'Advertência', MQ: 'Marco quilométrico', MP: 'Marcador de perigo',
  MAE: 'Marcador de alinhamento', MAD: 'Marcador de alinhamento', MA: 'Marcador de alinhamento', ESC: 'Escudo',
};
export function grupoDoCodigo(codigo) {
  const prefixo = /^[A-Z]*/.exec(String(codigo ?? '').trim().toUpperCase())[0];
  return GRUPO_POR_PREFIXO[prefixo] ?? 'Indicação e outras';
}

export function kmParaMetros(km) {
  const m = /^\s*(\d+)\s*\+\s*(\d+(?:[.,]\d+)?)\s*$/.exec(String(km ?? ''));
  return m ? Number(m[1]) * 1000 + Number(m[2].replace(',', '.')) : NaN;
}

export function distanciaM(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

export function perguntaDe(acao) {
  return acao === 'RET' ? 'Esta placa foi retirada?' : 'Esta placa está implantada?';
}

export function respostasPossiveis(acao) {
  return acao === 'RET' ? ['retirada', 'nao-retirada'] : ['sim', 'nao-outra', 'nao-nada', 'nao-outro-lugar'];
}

const RESPOSTAS = { // resposta → [situação, precisa de foto]; nao-outra: a foto vai no registro F-
  sim: ['implantada', true], 'nao-outra': ['pendente', false], 'nao-nada': ['pendente', false],
  'nao-outro-lugar': ['implantada-fora-posicao', true], retirada: ['retirada', false],
  'nao-retirada': ['nao-retirada', true], fora: ['fora-projeto', true],
};
export function situacaoDe(resposta) { return RESPOSTAS[resposta]?.[0]; }
export function precisaFoto(resposta) { return RESPOSTAS[resposta]?.[1] ?? false; }

export function situacaoDoItem(item, regPorProjetoId) {
  return regPorProjetoId?.get(item.id)?.situacao ?? 'nao-conferido';
}

export function noRaio(itens, lat, lon, raioM) {
  return itens.map((item) => ({ item, distM: distanciaM(lat, lon, item.lat, item.lon) }))
    .filter((x) => x.distM <= raioM)
    .sort((a, b) => a.distM - b.distM);
}

const numOuNaN = (v) => (v === '' || v == null ? NaN : Number(v));
export function filtrar(itens, regPorProjetoId, f = {}) {
  const fora = f.gruposFora ?? GRUPOS_FORA_PADRAO;
  const de = numOuNaN(f.kmDe), ate = numOuNaN(f.kmAte);
  return itens.filter((it) => !fora.includes(it.grupo) &&
    (!f.rodovia || it.rodovia === f.rodovia) &&
    (!f.grupo || it.grupo === f.grupo) &&
    (!Number.isFinite(de) || it.kmM >= de) &&
    (!Number.isFinite(ate) || it.kmM <= ate) &&
    (!f.situacao || situacaoDoItem(it, regPorProjetoId) === f.situacao));
}

// Só o registro do próprio item conta (o F- de "nao-outra" não); registro de id que sumiu do CSV é ignorado.
const porProjetoId = (registros) => new Map(registros.filter((r) => r.projetoId && r.id === r.projetoId).map((r) => [r.projetoId, r]));

function linhaNumeros(rodovia, itens, porId, foras) {
  const c = { implantada: 0, 'implantada-fora-posicao': 0, pendente: 0, 'nao-retirada': 0, retirada: 0, 'nao-conferido': 0 };
  for (const it of itens) c[situacaoDoItem(it, porId)]++;
  const implantado = c.implantada + c['implantada-fora-posicao'];
  const base = itens.filter((it) => it.acao !== 'RET').length; // % sobre COL, EX e REM
  return {
    rodovia, total: itens.length, implantado, pendente: c.pendente, naoRetirado: c['nao-retirada'], retirado: c.retirada,
    foraProjeto: foras.length, naoConferido: c['nao-conferido'], pctImplantado: base ? Math.round(implantado / base * 1000) / 10 : 0,
  };
}

export function numeros(itens, registros, gruposFora = GRUPOS_FORA_PADRAO) {
  const porId = porProjetoId(registros);
  const conta = itens.filter((it) => !gruposFora.includes(it.grupo));
  const foras = registros.filter((r) => r.situacao === 'fora-projeto');
  const rodovias = [...new Set([...conta, ...foras].map((x) => x.rodovia))].sort((a, b) => String(a).localeCompare(String(b)));
  return [
    ...rodovias.map((rod) => linhaNumeros(rod, conta.filter((it) => it.rodovia === rod), porId, foras.filter((r) => r.rodovia === rod))),
    linhaNumeros('Todas', conta, porId, foras),
  ];
}

const SENTIDO_CURTO = { Crescente: 'Cresc', Decrescente: 'Decr', Ambos: 'Ambos' };
export function nomeFoto(reg) {
  const partes = [reg.rodovia, `km${reg.km ?? ''}`, SENTIDO_CURTO[reg.sentido], reg.codigo, String(reg.n).padStart(4, '0')];
  // Código digitado em campo pode ter barra ou espaço: não pode virar pasta dentro do zip.
  return partes.filter(Boolean).join('_').replace(/[\\/:*?"<>|\s]+/g, '-') + '.jpg';
}
