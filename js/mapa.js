// Mapa Leaflet (global L). Contrato em AGENTS.md.
import { COR, situacaoDoItem } from './regras.js';

export function criarMapa(el) {
  el.classList.add('sv-mapa');
  const mapa = L.map(el).setView([-19.9, -44.0], 7);
  // crossOrigin: tile CORS não é "opaco", então o cache do sw.js não estoura a cota do navegador.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, crossOrigin: '',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  return mapa;
}

// Marcador visível de raio 9 + círculo transparente de raio 24 que recebe o toque (alvo de 48 px).
function marcar(camada, lat, lon, situacao, aoTocar) {
  const vazado = situacao === 'nao-conferido';
  L.circleMarker([lat, lon], {
    radius: 9, interactive: false, color: vazado ? COR[situacao] : '#ffffff',
    fillColor: vazado ? '#ffffff' : COR[situacao], fillOpacity: 1, weight: vazado ? 3 : 2,
  }).addTo(camada);
  L.circleMarker([lat, lon], { radius: 24, stroke: false, fillOpacity: 0 }).on('click', aoTocar).addTo(camada);
}

// aoTocar(item, reg): para um registro F-, item é o próprio registro.
export function desenhar(mapa, itens, registros, aoTocar) {
  mapa.svCamada ??= L.layerGroup().addTo(mapa);
  const camada = mapa.svCamada.clearLayers();
  const porProjeto = new Map(registros.filter(r => r.projetoId).map(r => [r.projetoId, r]));

  // "Eixo" cinza por rodovia em ordem de km: dá referência quando não há tiles (offline em área não vista).
  const porRodovia = Map.groupBy(itens.filter(i => Number.isFinite(i.kmM)), i => i.rodovia);
  for (const lista of porRodovia.values()) {
    L.polyline(lista.sort((a, b) => a.kmM - b.kmM).map(i => [i.lat, i.lon]),
      { color: '#9e9e9e', weight: 2, opacity: 0.7, interactive: false }).addTo(camada);
  }

  for (const item of itens) {
    const reg = porProjeto.get(item.id), situacao = situacaoDoItem(item, porProjeto);
    if (situacao === 'implantada-fora-posicao' && reg) {
      L.polyline([[item.lat, item.lon], [reg.lat, reg.lon]],
        { color: COR[situacao], weight: 3, dashArray: '6 6', interactive: false }).addTo(camada);
      marcar(camada, reg.lat, reg.lon, situacao, () => aoTocar(item, reg));
    } else {
      marcar(camada, item.lat, item.lon, situacao, () => aoTocar(item, reg));
    }
  }
  for (const reg of registros) {
    if (!reg.projetoId) marcar(camada, reg.lat, reg.lon, 'fora-projeto', () => aoTocar(reg, reg));
  }

  if (!mapa.svAjustado && itens.length) {
    mapa.fitBounds(L.latLngBounds(itens.map(i => [i.lat, i.lon])), { padding: [24, 24], maxZoom: 17 });
    mapa.svAjustado = true;
  }
}

// Ponto do GPS em tinta escura com anel branco: fora da tabela de cores das situações (o azul é o F-).
// Fica numa camada própria acima dos marcadores, sem receber toque; o círculo de precisão vai para trás deles.
export function seguirGps(mapa, aoMover) {
  if (!mapa.getPane('svGps')) Object.assign(mapa.createPane('svGps').style, { zIndex: 650, pointerEvents: 'none' });
  const precisao = L.circle([0, 0], { radius: 1, color: '#111111', weight: 1, fillOpacity: 0.1, interactive: false, className: 'sv-gps-precisao' });
  const ponto = L.circleMarker([0, 0], { pane: 'svGps', radius: 8, color: '#ffffff', weight: 3, fillColor: '#111111', fillOpacity: 1, interactive: false, className: 'sv-gps' });
  const aviso = L.DomUtil.create('div', 'sv-gps-aviso', mapa.getContainer());
  aviso.hidden = true;
  let primeira = true;

  const id = navigator.geolocation.watchPosition(p => {
    const { latitude: lat, longitude: lon, accuracy: acc } = p.coords;
    aviso.hidden = true;
    precisao.setLatLng([lat, lon]).setRadius(acc).addTo(mapa).bringToBack();
    ponto.setLatLng([lat, lon]).addTo(mapa);
    if (primeira) mapa.setView([lat, lon], Math.max(mapa.getZoom(), 17));
    primeira = false;
    aoMover({ lat, lon, acc });
  }, erro => {
    aviso.textContent = erro.code === erro.PERMISSION_DENIED ? 'GPS bloqueado: permita a localização para este site.' : 'Sem sinal de GPS.';
    aviso.hidden = false;
  }, { enableHighAccuracy: true, maximumAge: 5000 });

  return () => {
    navigator.geolocation.clearWatch(id);
    precisao.remove();
    ponto.remove();
    aviso.remove();
  };
}
