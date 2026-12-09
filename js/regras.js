// Regras puras do Conferidor SV (sem DOM e sem IndexedDB). Contrato em AGENTS.md. Stub da O0: a A1 implementa.

export const RAIO_POPUP_M = 30, PRECISAO_MAX_M = 50;
export const GRUPOS_FORA_PADRAO = ['Marcador de alinhamento'];
export const COR = { implantada: '#2e7d32', 'implantada-fora-posicao': '#2e7d32', retirada: '#2e7d32', pendente: '#ef6c00', 'fora-projeto': '#1565c0', 'nao-retirada': '#c62828', 'nao-conferido': '#757575' };

export function normalizarCodigo(bruto) { throw new Error('não implementado: normalizarCodigo'); }
export function grupoDoCodigo(codigo) { throw new Error('não implementado: grupoDoCodigo'); }
export function kmParaMetros(km) { throw new Error('não implementado: kmParaMetros'); }
export function distanciaM(lat1, lon1, lat2, lon2) { throw new Error('não implementado: distanciaM'); }
export function perguntaDe(acao) { throw new Error('não implementado: perguntaDe'); }
export function respostasPossiveis(acao) { throw new Error('não implementado: respostasPossiveis'); }
export function situacaoDe(resposta) { throw new Error('não implementado: situacaoDe'); }
export function precisaFoto(resposta) { throw new Error('não implementado: precisaFoto'); }
export function situacaoDoItem(item, regPorProjetoId) { throw new Error('não implementado: situacaoDoItem'); }
export function noRaio(itens, lat, lon, raioM) { throw new Error('não implementado: noRaio'); }
export function filtrar(itens, regPorProjetoId, f) { throw new Error('não implementado: filtrar'); }
export function numeros(itens, registros, gruposFora) { throw new Error('não implementado: numeros'); }
export function nomeFoto(reg) { throw new Error('não implementado: nomeFoto'); }
