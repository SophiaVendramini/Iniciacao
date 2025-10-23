// --- CONFIGURAÇÃO INICIAL ---
const apiKey = "eyJvcmciOiI1YjNjZTM1OTc4NTExMTAwMDFjZjYyNDgiLCJpZCI6IjM4OTIwMGIyMmM0ZTRjZDE4YzMzNGY1MjhhOGNjN2RjIiwiaCI6Im11cm11cjY0In0=";

// Inicializa o mapa Leaflet
const map = L.map("map").setView([-23.5505, -46.6333], 6);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
}).addTo(map);

let rotaSustentavelLayer = null;
let rotaTradicionalLayer = null;

// tabela de emissões (ICCT 2025)
const emissaoBase = {
  Carro: { Gasolina: 0.192, Diesel: 0.171, Elétrico: 0.05 },
  Moto: { Gasolina: 0.103, Diesel: 0.09, Elétrico: 0.02 },
  Caminhão: { Gasolina: 0.5, Diesel: 0.4, Elétrico: 0.1 },
};

// --- EVENTO DO BOTÃO ---
document.getElementById("optimizeBtn").addEventListener("click", async () => {
  const origem = document.getElementById("pontoPartida").value.trim();
  const destino = document.getElementById("destino").value.trim();
  const tipoVeiculo = document.getElementById("tipoVeiculo").value;
  const combustivel = document.getElementById("combustivel").value;

  if (!origem.includes(",") || !destino.includes(",")) {
    alert("Por favor, inclua rua, número e cidade (ex: Rua A, 123, São Paulo).");
    return;
  }

  try {
    const [coordsOrigem, coordsDestino] = await Promise.all([
      obterCoordenadas(origem),
      obterCoordenadas(destino),
    ]);

    if (!coordsOrigem || !coordsDestino) {
      alert("Endereço não encontrado. Verifique e tente novamente.");
      return;
    }

    // pede 2 rotas ao ORS: tradicional (fastest) e sustentável (shortest)
    const [rotaTradicional, rotaSustentavel] = await Promise.all([
      obterRota(coordsOrigem, coordsDestino, { preference: "fastest" }),   // tradicional
      obterRota(coordsOrigem, coordsDestino, { preference: "shortest" }),  // sustentável
    ]);

    if (!rotaTradicional || !rotaSustentavel) {
      alert("Não foi possível calcular uma ou ambas as rotas. Tente endereços diferentes.");
      return;
    }

    exibirRotasComparativas(
      rotaTradicional,
      rotaSustentavel,
      coordsOrigem,
      coordsDestino,
      tipoVeiculo,
      combustivel
    );

  } catch (erro) {
    console.error("Erro geral:", erro);
    alert("Erro ao calcular as rotas. Verifique o console para mais detalhes.");
  }
});

// --- FUNÇÃO PARA OBTER COORDENADAS (geocoding ORS) ---
async function obterCoordenadas(endereco) {
  const url = `https://api.openrouteservice.org/geocode/search?api_key=${apiKey}&text=${encodeURIComponent(endereco)}&size=1`;
  try {
    const resposta = await fetch(url);
    const dados = await resposta.json();
    if (dados && dados.features && dados.features.length > 0) {
      const [lng, lat] = dados.features[0].geometry.coordinates;
      return { lat, lng };
    }
  } catch (e) {
    console.error("Erro obterCoordenadas:", e);
  }
  return null;
}

// --- FUNÇÃO PARA CALCULAR ROTA (aceita opções extras no body) ---
async function obterRota(origem, destino, options = {}) {
  const urlRota = `https://api.openrouteservice.org/v2/directions/driving-car/geojson`;
  const body = {
    coordinates: [
      [origem.lng, origem.lat],
      [destino.lng, destino.lat],
    ],
    ...options, // insere preference por exemplo
  };

  try {
    const resposta = await fetch(urlRota, {
      method: "POST",
      headers: {
        "Authorization": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    const dados = await resposta.json();
    // validação: features e segments existem
    if (
      !dados ||
      !dados.features ||
      dados.features.length === 0 ||
      !dados.features[0].properties ||
      !dados.features[0].properties.segments ||
      dados.features[0].properties.segments.length === 0
    ) {
      console.warn("Resposta de rota inválida ou sem segments:", dados);
      return null;
    }

    return dados;
  } catch (e) {
    console.error("Erro obterRota:", e);
    return null;
  }
}

// --- EXIBIR ROTAS NO MAPA + ATUALIZAR TABELA ---
// --- EXIBIR ROTAS NO MAPA + ATUALIZAR TABELA ---
function exibirRotasComparativas(rotaTrad, rotaSust, origem, destino, tipoVeiculo, combustivel) {
  // remove camadas anteriores
  if (rotaTradicionalLayer) {
    try { map.removeLayer(rotaTradicionalLayer); } catch {}
    rotaTradicionalLayer = null;
  }
  if (rotaSustentavelLayer) {
    try { map.removeLayer(rotaSustentavelLayer); } catch {}
    rotaSustentavelLayer = null;
  }

  // adiciona GeoJSON no mapa (cores diferentes)
  rotaTradicionalLayer = L.geoJSON(rotaTrad, {
    style: { color: "#e74c3c", weight: 5, opacity: 0.9 },
  }).addTo(map);

  rotaSustentavelLayer = L.geoJSON(rotaSust, {
    style: { color: "#27ae60", weight: 5, opacity: 0.9 },
  }).addTo(map);

  // --- FUNÇÃO AUXILIAR PARA PEGAR DISTÂNCIA/TEMPO ---
  function extrairResumo(rota) {
    if (!rota || !rota.features || !rota.features[0]) return null;
    const props = rota.features[0].properties;

    // 1️⃣ formato normal (features[0].properties.segments[0].summary)
    if (props?.segments?.[0]?.summary) return props.segments[0].summary;

    // 2️⃣ formato alternativo (algumas versões vêm direto em summary)
    if (props?.summary) return props.summary;

    // 3️⃣ último fallback (distance/duration diretos)
    if (props?.distance && props?.duration)
      return { distance: props.distance, duration: props.duration };

    console.warn("Formato de rota inesperado:", rota);
    return null;
  }

  const resumoTrad = extrairResumo(rotaTrad);
  const resumoSust = extrairResumo(rotaSust);

  if (!resumoTrad || !resumoSust) {
    alert("Não foi possível extrair dados de tempo/distância das rotas.");
    console.error("Resumo tradicional:", resumoTrad, "Resumo sustentável:", resumoSust);
    return;
  }

  // conversões
  const distanciaTradKm = resumoTrad.distance / 1000;
  const duracaoTradMin = resumoTrad.duration / 60;
  const distanciaSustKm = resumoSust.distance / 1000;
  const duracaoSustMin = resumoSust.duration / 60;

  // emissões
  const fator = (emissaoBase[tipoVeiculo] && emissaoBase[tipoVeiculo][combustivel]) || 0;
  const co2TradKg = +(distanciaTradKm * fator).toFixed(2);
  const co2SustKg = +(distanciaSustKm * fator).toFixed(2);
  const reducPercent = co2TradKg > 0 ? +(((co2TradKg - co2SustKg) / co2TradKg) * 100).toFixed(1) : 0;

  // atualiza DOM
  document.getElementById("tempoSustentavel").textContent = `${Math.round(duracaoSustMin)} min`;
  document.getElementById("tempoTradicional").textContent = `${Math.round(duracaoTradMin)} min`;

  document.getElementById("distanciaSustentavel").textContent = `${distanciaSustKm.toFixed(2)} km`;
  document.getElementById("distanciaTradicional").textContent = `${distanciaTradKm.toFixed(2)} km`;

  document.getElementById("emissaoSustentavel").textContent = `${co2SustKg.toFixed(2)} kg`;
  document.getElementById("emissaoTradicional").textContent = `${co2TradKg.toFixed(2)} kg`;

  const elPercent = document.getElementById("emissaoPercent");
  if (elPercent) elPercent.textContent = `${reducPercent}%`;

  const elEconomia = document.getElementById("economia");
  if (elEconomia) {
    const kmEconomizados = (distanciaTradKm - distanciaSustKm);
    elEconomia.textContent = `${kmEconomizados > 0 ? kmEconomizados.toFixed(2) : 0} km economizados`;
  }

  // ajusta mapa
  try {
    const group = L.featureGroup([rotaTradicionalLayer, rotaSustentavelLayer]);
    map.fitBounds(group.getBounds(), { padding: [40, 40] });
  } catch {
    map.setView([(origem.lat + destino.lat) / 2, (origem.lng + destino.lng) / 2], 12);
  }
}
