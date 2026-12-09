// Números, planilha, KMZ e pacote (globais XLSX e JSZip no navegador). Contrato em AGENTS.md.
import { numeros, situacaoDoItem, nomeFoto, COR, GRUPOS_FORA_PADRAO } from './regras.js';
import { listarItens, listarRegistros, lerFoto } from './dados.js';

const ROTULO = { implantada: 'implantada', 'implantada-fora-posicao': 'implantada fora da posição', pendente: 'pendente',
  retirada: 'retirada', 'nao-retirada': 'não retirada', 'fora-projeto': 'fora do projeto', 'nao-conferido': 'não conferido' };
const CAB_REGISTRO = ['Código', 'Rodovia', 'Km', 'Sentido', 'Latitude', 'Longitude', 'Situação', 'Foto', 'Data', 'Observação'];
const CAB_PROJETO = ['ID', 'Rodovia', 'Km', 'Sentido', 'Código', 'Velocidade', 'Ação', 'Dimensão', 'Suporte',
  'Ação do suporte', 'Latitude', 'Longitude', 'Prancha', 'Grupo', 'Observação do projeto', 'Situação', 'Foto de campo',
  'Data', 'Observação de campo'];
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const porProjeto = (registros) => new Map(registros.filter((r) => r.projetoId).map((r) => [r.projetoId, r]));
// v = nome do arquivo: é o que sobra em "Só a planilha" e o que mostra quem não recalcula a fórmula.
const linkFoto = (r) => (r?.fotoId ? { t: 's', v: nomeFoto(r), f: `HYPERLINK("fotos/${nomeFoto(r)}","ver foto")` } : '');
const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const linhaRegistro = (r) => [r.codigo, r.rodovia, r.km, r.sentido, r.lat, r.lon, ROTULO[r.situacao] ?? r.situacao,
  linkFoto(r), dataHora(r.em), r.obs ?? ''];

export function linhasPlanilha(itens, registros, gruposFora) {
  const mapa = porProjeto(registros), fora = new Set(gruposFora);
  const projeto = itens.map((i) => {
    const r = mapa.get(i.id), s = situacaoDoItem(i, mapa);
    return { s, linha: [i.id, i.rodovia, i.km, i.sentido, i.codigo, i.velocidade, i.acao, i.dimensao, i.suporte,
      i.acao_suporte, i.lat, i.lon, i.prancha, i.grupo, i.observacao,
      s === 'nao-conferido' && fora.has(i.grupo) ? 'fora da conferência' : ROTULO[s],
      linkFoto(r), dataHora(r?.em), r?.obs ?? ''] };
  });
  return {
    Resumo: [['Rodovia', 'Total', 'Implantado', 'Pendente', 'Não retirado', 'Retirado', 'Fora do projeto', 'Não conferido', '% implantado'],
      ...numeros(itens, registros, gruposFora).map((n) => [n.rodovia, n.total, n.implantado, n.pendente, n.naoRetirado,
        n.retirado, n.foraProjeto, n.naoConferido, n.pctImplantado])],
    'Sinalização existente': [CAB_REGISTRO, ...registros.filter((r) => r.fotoId).map(linhaRegistro)],
    Pendentes: [CAB_PROJETO, ...projeto.filter((p) => p.s === 'pendente' || p.s === 'nao-retirada').map((p) => p.linha)],
    'Fora do projeto': [CAB_REGISTRO, ...registros.filter((r) => r.situacao === 'fora-projeto').map(linhaRegistro)],
    Projeto: [CAB_PROJETO, ...projeto.map((p) => p.linha)],
  };
}

export function kml(itens, registros) {
  const mapa = porProjeto(registros);
  const pontos = [
    ...itens.map((i) => {
      const r = mapa.get(i.id), s = situacaoDoItem(i, mapa), p = s === 'implantada-fora-posicao' ? r : i;
      return { nome: i.codigo, s, lat: p.lat, lon: p.lon, desc: [i.id, `km ${i.km}`, i.sentido, i.acao, ROTULO[s], i.observacao, r?.obs] };
    }),
    ...registros.filter((r) => r.situacao === 'fora-projeto').map((r) => ({ nome: r.codigo, s: r.situacao, lat: r.lat,
      lon: r.lon, desc: [r.id, `km ${r.km}`, r.sentido, ROTULO[r.situacao], r.obs] })),
  ];
  // KML usa aabbggrr; COR está em #rrggbb.
  const estilos = Object.entries(COR).map(([s, c]) => `<Style id="${s}"><IconStyle><color>ff${c.slice(5, 7)}${c.slice(3, 5)}${c.slice(1, 3)}</color>`
    + '<Icon><href>http://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle></Style>');
  const marcas = pontos.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)).map((p) => `<Placemark><name>${esc(p.nome)}</name>`
    + `<description>${esc(p.desc.filter(Boolean).join(' · '))}</description><styleUrl>#${p.s}</styleUrl>`
    + `<Point><coordinates>${p.lon},${p.lat},0</coordinates></Point></Placemark>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Conferidor SV</name>\n`
    + `${estilos.join('\n')}\n${marcas.join('\n')}\n</Document></kml>\n`;
}

const lerJson = (chave, padrao) => JSON.parse(localStorage.getItem(chave) ?? 'null') ?? padrao;

// shortcut: zip montado em memória; acima de ~300 fotos use "só as novas" (o app antigo grava aos pedaços).
export async function gerarPacote({ rodovia, soNovas, soPlanilha } = {}) {
  const agora = new Date();
  const daRodovia = (x) => !rodovia || x.rodovia === rodovia;
  const itens = (await listarItens()).filter(daRodovia);
  const registros = (await listarRegistros()).filter(daRodovia);
  const exportados = lerJson('sv-exportados', {});
  const novos = soNovas ? registros.filter((r) => !exportados[r.id] || (r.atualizadoEm ?? r.em) > exportados[r.id]) : registros;
  if (!novos.length && soNovas) throw new Error('Nada novo desde o último pacote.');

  const dia = new Date(agora - agora.getTimezoneOffset() * 60000).toISOString().slice(0, 10); // data local, não UTC
  const base = `cadastro_sv_${rodovia || 'todas'}_${dia}`;
  const wb = XLSX.utils.book_new();
  for (const [aba, linhas] of Object.entries(linhasPlanilha(itens, registros, lerJson('sv-grupos-fora', GRUPOS_FORA_PADRAO)))) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(soPlanilha ? linhas.map((l) => l.map((c) => (c?.f ? c.v : c))) : linhas), aba);
  }
  const xlsx = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  if (soPlanilha) return { blob: new Blob([xlsx], { type: MIME_XLSX }), nome: `${base}.xlsx` };

  // Planilha e KMZ vão sempre completos; "só as novas" corta dados.json e fotos/ (extraídos na mesma pasta, os pacotes se somam).
  const zip = new JSZip();
  zip.file(`${base}.xlsx`, xlsx);
  zip.file(`${base}.kmz`, await new JSZip().file('doc.kml', kml(itens, registros)).generateAsync({ type: 'uint8array' }));
  zip.file('dados.json', JSON.stringify({ formato: 'epr-cadastro-sv', versao: 1, registros: novos }, null, 1));
  for (const r of novos) {
    const foto = r.fotoId && (await lerFoto(r.fotoId));
    if (foto) zip.file(`fotos/${nomeFoto(r)}`, foto);
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  // shortcut: marca ao gerar, mesmo se o compartilhamento for cancelado; o "Pacote completo" sempre leva tudo.
  for (const r of novos) exportados[r.id] = agora.toISOString();
  localStorage.setItem('sv-exportados', JSON.stringify(exportados));
  return { blob, nome: `${base}${soNovas ? '_novas' : ''}.zip` };
}

export async function compartilharOuBaixar(blob, nome) {
  const arquivo = new File([blob], nome, { type: blob.type });
  if (navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo], title: nome }); return; } catch (e) {
      if (e.name === 'AbortError') return; // o técnico fechou a folha de compartilhar
      // outros erros (gesto expirado na geração longa, arquivo grande): cai no download
    }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const METRICAS = [['total', 'Placas no projeto'], ['implantado', 'Implantado', 'implantada'], ['pendente', 'Pendente', 'pendente'],
  ['naoRetirado', 'Não retirado', 'nao-retirada'], ['retirado', 'Retirado', 'retirada'],
  ['naoConferido', 'Não conferido', 'nao-conferido'], ['foraProjeto', 'Fora do projeto', 'fora-projeto']];
const pct = (p) => (Number.isFinite(p) ? `${p.toLocaleString('pt-BR')}%` : '—');

// shortcut: só por rodovia (a premissa §6.1 pede também por trecho), quando o escritório pedir o recorte por km.
export function renderNumeros(el, itens, registros, gruposFora) {
  const linhas = numeros(itens, registros, gruposFora);
  const mostrar = linhas.length === 2 ? linhas.filter((n) => n.rodovia !== 'Todas') : linhas; // 1 rodovia: "Todas" repetiria
  el.innerHTML = `<div class="sv-num">${mostrar.map((n) => `<table class="sv-numeros">
    <caption>${esc(n.rodovia)} · <b>${pct(n.pctImplantado)} implantado</b></caption><tbody>
    ${METRICAS.map(([k, rotulo, s]) => `<tr><th scope="row">${s ? `<span class="sv-cor" style="border-color:${COR[s]};background:${s === 'nao-conferido' ? 'transparent' : COR[s]}"></span>` : ''}${rotulo}</th><td>${n[k]}</td></tr>`).join('')}
    </tbody></table>`).join('') || '<p>Nenhum projeto importado.</p>'}</div>`;
}

export function renderExportar(el) {
  el.innerHTML = `<div class="sv-exportar">
    <label>Rodovia <select><option value="">Todas</option></select></label>
    <button type="button" data-op="completo">Pacote completo</button>
    <button type="button" data-op="novas">Só as novas</button>
    <button type="button" data-op="planilha">Só a planilha</button>
    <p class="sv-status" role="status" aria-live="polite"></p>
    <p class="sv-dica">Extraia o .zip antes de abrir a planilha: os links das fotos apontam para a pasta fotos/.
      Mande "Só as novas" ao fim de cada dia.</p></div>`;
  const sel = el.querySelector('select'), status = el.querySelector('.sv-status'), botoes = el.querySelectorAll('button');
  const avisar = (texto, erro) => { status.textContent = texto; status.classList.toggle('sv-erro', !!erro); };
  Promise.all([listarItens(), listarRegistros()])
    .then(([itens, regs]) => [...new Set([...itens, ...regs].map((x) => x.rodovia).filter(Boolean))].sort()
      .forEach((r) => sel.add(new Option(r, r))))
    .catch((e) => avisar(`Erro ao ler os dados: ${e.message}`, true));
  el.querySelector('.sv-exportar').addEventListener('click', async (ev) => {
    const op = ev.target.closest('button')?.dataset.op;
    if (!op) return;
    botoes.forEach((b) => { b.disabled = true; });
    avisar('Gerando…');
    try {
      const { blob, nome } = await gerarPacote({ rodovia: sel.value, soNovas: op === 'novas', soPlanilha: op === 'planilha' });
      await compartilharOuBaixar(blob, nome);
      avisar(`Pronto: ${nome} (${(blob.size / 1e6).toLocaleString('pt-BR', { maximumSignificantDigits: 2 })} MB)`);
    } catch (e) {
      avisar(`Erro: ${e.message}`, true);
    } finally {
      botoes.forEach((b) => { b.disabled = false; });
    }
  });
}
