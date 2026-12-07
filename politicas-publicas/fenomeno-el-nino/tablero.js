/* =========================================================
   Fenómeno El Niño: sala de salud — Observatorio para la Democracia y Gobernabilidad (EGPP-PUCP)

   Datos: datos.json, que arma procesos/fenomeno-el-nino/procesar.py. Los arreglos por región
   siguen el orden de D.regiones (25 departamentos; Lima va entera).
   Patrón: un objeto `estado`, funciones para leer los datos y una sola render().
   Parámetros de URL: ?modulo=dengue &region=PIURA &ind=lepto &cama=uci &embed=1
   Las muertes son solo confirmadas (dengue y leptospirosis); las de diarreas no se cuentan.
   ========================================================= */
const MODULOS = ["panorama", "dengue", "lepto", "eda", "hospitales", "fuentes"];
const NACIONAL = "NACIONAL";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
const estado = { modulo: "panorama", region: NACIONAL, ind: "dengue", dir: "", cama: "hosp" };
// Colores por tema (de claro a oscuro) y escalas de los mapas
const COLOR = { dengue: "#e2284d", lepto: "#7f32c8", eda: "#008768", azul: "#2841dd" };
const ESCALA = {
  dengue: ["#f2a0b0", "#ea6480", "#d3214a", "#9c1638", "#5c0a22"],
  lepto: ["#c9a6ea", "#a673dc", "#7f32c8", "#571f8f", "#2f0f52"],
  eda: ["#78c4b1", "#3fa58d", "#008768", "#005e49", "#00382c"],
};
// Colores de los años de comparación (finos y rotulados en su pico)
const ANIO = { 2017: "#008768", 2023: "#0a7bc2", 2024: "#7f32c8", 2025: "#99b3b3" };

let D, GEO, REG, NOMBRE, IND, SC;   // SC: última semana completa de dengue
let mapaDist = null, distSel = null, DIST = [];
const mapas = {};
const $ = (s) => document.querySelector(s);
const N = Obs.fmtN, P = Obs.fmtPct;

/* ---------- Lectura de los datos ---------- */
const suma = (a) => a.reduce((s, x) => s + x, 0);
const esNac = (r) => r === NACIONAL;
const val = (arr, r) => (esNac(r) ? suma(arr) : arr[REG.indexOf(r)]);                  // arreglo por región
const serie = (obj, r) => (esNac(r) ? obj[REG[0]].map((_, i) => suma(REG.map((x) => obj[x][i] ?? 0))) : obj[r]);  // { región: [semanas] }
const hasta = (a, n) => suma(a.slice(0, n));
const ult4 = (a, n) => suma(a.slice(n - 4, n));
const tasa = (n, r, por) => (n / val(D.poblacion, r)) * por;
const lugar = (r) => (esNac(r) ? "el Perú" : r === "CALLAO" ? "el Callao" : NOMBRE.get(r));
const mayus = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fecha = (s) => { const [, m, d] = s.split("-"); return d ? `${+d} de ${MESES[m - 1]}` : MESES[m - 1]; };
const casos = (n, s, p) => `${N(n)} ${n === 1 ? s : p}`;
const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;

// Cambio frente a 2025, en palabras
function cambio(a, b) {
  if (!b) return a ? "sin casos en 2025" : "igual que en 2025";
  if (a / b >= 2) return `${N(a / b, 1)} veces lo de 2025`;
  const v = a / b - 1;
  return Math.abs(v) < 0.0005 ? "igual que en 2025" : `${P(Math.abs(v))} ${v > 0 ? "más" : "menos"} que en 2025`;
}
const flecha = (a, b) => (a === b ? "" : `<span class="flecha-kpi ${a > b ? "baja" : "sube"}" aria-hidden="true">${a > b ? "▲" : "▼"}</span>`);
const kpis = (id, lista) => { $(id).innerHTML = lista.map((k) => `<div class="kpi"><span class="kpi-etiqueta">${k[0]}</span><span class="kpi-valor">${k[1]}</span>${k[3] ? `<span class="kpi-cambio">${k[3]}</span>` : ""}<span class="kpi-pie">${k[2]}</span></div>`).join(""); };
const cambioKpi = (a, b) => flecha(a, b) + cambio(a, b);

const dengue = (r) => {
  const s = serie(D.dengue.casos, r);
  return { s, total: suma(s), muertes: val(D.dengue.muertes, r), invest: val(D.dengue.investigacion, r), alaSE: hasta(s, SC), previo: hasta(serie(D.dengue.curvas[2025], r), SC), ult: ult4(s, SC), antes: ult4(s, SC - 4) };
};
const eda = (r) => {
  const s = esNac(r) ? D.eda.nacional[2026] : D.eda.s2026[r], p = esNac(r) ? D.eda.nacional[2025] : D.eda.s2025[r];
  return { s, p, total: suma(s), previo: hasta(p, D.eda.semana), ult: ult4(s, D.eda.semana) };
};
const lepto = (r) => ({ total: val(D.lepto.casos, r), previo: val(D.lepto.previo, r), conf: val(D.lepto.confirmados, r), tasa: esNac(r) ? D.lepto.nac.incidencia : D.lepto.incidencia[REG.indexOf(r)] });
const libres = (tipo, r) => (val(D.camas[tipo], r) ? val(D.camas[`${tipo}_libres`], r) / val(D.camas[tipo], r) : null);
const vacuna = (r, d = "dosis1") => (val(D.vacunas.meta, r) ? val(D.vacunas[d], r) / val(D.vacunas.meta, r) : null);

/* ---------- Indicadores de la matriz (inverso: menos es más grave) ---------- */
const armarIndicadores = () => [
  { id: "dengue", corto: "Casos de dengue, 4 semanas, por 100 mil", color: COLOR.dengue, f: (r) => tasa(dengue(r).ult, r, 1e5), fmt: (v) => N(v, 1) },
  { id: "muertes", corto: "Muertes por dengue confirmadas", color: COLOR.dengue, f: (r) => dengue(r).muertes, fmt: (v) => N(v) },
  { id: "lepto", corto: "Leptospi­rosis, 2026, por 100 mil", color: COLOR.lepto, f: (r) => lepto(r).tasa, fmt: (v) => N(v, 1) },
  { id: "eda", corto: "Diarreas, 4 semanas, por mil", color: COLOR.eda, f: (r) => tasa(eda(r).ult, r, 1e3), fmt: (v) => N(v, 1) },
  { id: "hosp", corto: "Camas de hospital libres", color: COLOR.azul, f: (r) => libres("hosp", r), fmt: (v) => P(v), inverso: true },
  { id: "uci", corto: "Camas UCI libres", color: COLOR.azul, f: (r) => libres("uci", r), fmt: (v) => P(v), inverso: true },
  { id: "vacuna", corto: "Vacuna dengue, 1.ª dosis", color: COLOR.azul, f: (r) => vacuna(r), fmt: (v) => P(v), inverso: true },
];

/* ---------- Mapas: Lima entera ocupa dos polígonos ---------- */
const aDep = (r) => (r.startsWith("LIMA") ? "LIMA" : r);
class MapaDep extends Obs.Mapa {
  estilar(capa) {
    const u = this.ultimo, real = capa.feature.properties.region;
    const lima = u.elegida === "LIMA PROVINCIAS" && aDep(real) === "LIMA";
    super.estilar(capa);
    if (lima) { capa.setStyle({ color: Obs.tema().navy, weight: 3 }); capa.bringToFront(); }
  }
  // Solo se reencuadra la primera vez o cuando cambió el tamaño del mapa (Obs.Mapa.pintar lo hace siempre)
  pintar(o) {
    const el = document.getElementById(this.id), tam = `${el.clientWidth}x${el.clientHeight}`;
    const quieto = this._tam === tam && el.clientWidth > 0;
    this._tam = tam;
    if (quieto) { this.principal.fitBounds = () => this.principal; this.lima.fitBounds = () => this.lima; }
    try { super.pintar(o); } finally { delete this.principal.fitBounds; delete this.lima.fitBounds; }
    this._elegidaPintada = o.elegida ?? null;
  }
  // Cambia solo los colores y los textos (para recorrer las semanas sin rehacer el mapa)
  repintar({ valores, color, texto, elegida = null }) {
    this.ultimo = { valores, color, elegida };
    for (const [mapa, conEtiqueta] of [[this.principal, true], [this.lima, false]]) {
      mapa.capaRegiones.eachLayer((capa) => {
        const r = capa.feature.properties.region;
        this.estilar(capa);
        const v = valores.has(r) ? texto(valores.get(r)) : "sin datos";
        capa.setTooltipContent(conEtiqueta && r === elegida ? `${this.nombre(r)}<b>${v}</b>` : `<strong>${this.nombre(r)}</strong><br>${v}`);
      });
    }
  }
}
const mapa = (id) => (mapas[id] ??= new MapaDep(id, GEO, { alClic: (r) => elegir(aDep(r)), nombre: (r) => NOMBRE.get(aDep(r)) }));
const enPoligonos = (f) => {
  const m = new Map();
  for (const r of REG) { const v = f(r); if (v != null) for (const k of r === "LIMA" ? ["LIMA METROPOLITANA", "LIMA PROVINCIAS"] : [r]) m.set(k, v); }
  return m;
};
const elegidaMapa = () => (esNac(estado.region) ? null : estado.region === "LIMA" ? "LIMA PROVINCIAS" : estado.region);
function pintarMapa(id, ley, f, fmt, escala) {
  const valores = enPoligonos(f), rango = Obs.rango(valores.values());
  mapa(id).pintar({ valores, color: (v) => Obs.colorContinuo(v, rango, escala), texto: fmt, elegida: elegidaMapa() });
  Obs.leyendaContinua(ley, rango, escala, fmt, mapas[id]);
}
const ranking = (id, f, fmt, nombre, color) => Obs.ranking(id, REG.map((r) => ({ clave: r, etiqueta: NOMBRE.get(r), valor: f(r) })), { formato: fmt, nombre, color, elegida: esNac(estado.region) ? null : estado.region, referencia: { valor: f(NACIONAL), etiqueta: "Perú" }, alClic: elegir });
// Con una región elegida, las demás barras se aclaran; el número queda legible
const claro = (h) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * 0.3 + 255 * 0.7).toString(16).padStart(2, "0")).join("");
const marcar = (filas, color) => { const s = seleccion(); return s ? filas.map((f) => ({ ...f, color: s.has(f.clave) ? color : claro(color) })) : filas; };
const seleccion = () => (esNac(estado.region) ? null : new Set([estado.region]));

/* ---------- Líneas por semana ----------
   series: [{ nombre, valores, color, fuerte, pos }]; parcial: la última semana de la serie fuerte va punteada;
   rotular: cada serie lleva su nombre en su pico (pos: dónde va el rótulo).
   Con replaceMerge y un id por serie, al cambiar de región las líneas se transforman en vez de redibujarse. */
function semanas(id, series, { desde = 1, parcial = false, cero = true, rotular = false } = {}) {
  const t = Obs.tema(), el = document.getElementById(id), g = Obs.grafico(id);
  const largo = Math.max(...series.map((s) => s.valores.length));
  const largoFuerte = series.find((s) => s.fuerte).valores.length;
  const eje = Array.from({ length: largo }, (_, i) => i + desde);
  const txt = { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave };
  const lista = [];
  for (const s of series) {
    const corta = s.fuerte && parcial, n = s.valores.length;
    const pico = Math.max(...s.valores);
    const marca = rotular && pico > 0 ? { animation: false, silent: true, symbol: "circle", symbolSize: s.fuerte ? 9 : 7, itemStyle: { color: s.color, borderColor: "#fff", borderWidth: 1.5 },
      label: { show: true, position: s.pos ?? "top", distance: 6, formatter: s.nombre, fontFamily: t.fuente, fontSize: 14, fontWeight: 700, color: t.texto, textBorderColor: "#fff", textBorderWidth: 4 },
      data: [{ coord: [s.valores.indexOf(pico), pico] }] } : undefined;
    const base = { type: "line", symbol: "circle", symbolSize: s.fuerte ? 6 : 5, showSymbol: false, itemStyle: { color: s.color }, z: s.fuerte ? 5 : 2, emphasis: { focus: "series" } };
    lista.push({ ...base, id: `s-${s.nombre}`, name: s.nombre, data: corta ? s.valores.slice(0, n - 1) : s.valores, lineStyle: { width: s.fuerte ? 3.5 : 1.5, color: s.color }, markPoint: marca });
    if (corta) lista.push({ ...base, id: `s-${s.nombre}-inc`, name: `${s.nombre} (incompleta)`, data: s.valores.map((v, i) => (i >= n - 2 ? v : null)), lineStyle: { width: 2.5, color: s.color, type: [3, 4] } });
  }
  g.resize();
  g.setOption({
    textStyle: { fontFamily: t.fuente }, animationDurationUpdate: 450,
    legend: { show: series.length > 1, top: 0, left: 0, data: series.map((s) => s.nombre), icon: "rect", itemWidth: 16, itemHeight: 4, itemGap: 18, textStyle: txt },
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", formatter: (ps) => `<strong>Semana ${ps[0].name}</strong>` + ps
      .filter((p) => p.value != null && !(p.seriesName.endsWith("(incompleta)") && p.dataIndex < largoFuerte - 1))
      .map((p) => `<br>${p.marker}${p.seriesName}: <strong>${N(p.value)}</strong>`).join("") },
    grid: { left: 62, right: rotular ? 28 : 16, top: series.length > 1 ? (el.clientWidth < 560 ? 64 : 44) : 24, bottom: 52 },
    xAxis: { type: "category", data: eje, boundaryGap: false, name: "Semana epidemiológica", nameLocation: "middle", nameGap: 32, nameTextStyle: txt, axisTick: { show: false }, axisLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, hideOverlap: true, interval: (i) => largo < 25 || eje[i] === 1 || eje[i] % (el.clientWidth < 560 ? 8 : 4) === 0 } },
    yAxis: { type: "value", scale: !cero, minInterval: 1, splitLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, formatter: (v) => N(v) } },
    series: lista,
  }, { replaceMerge: ["series"] });
}

/* ---------- Gráfico pequeño de columnas por año (con el color del tema) ---------- */
function columnasAnio(id, anios, valores, color, nombre) {
  const t = Obs.tema(), g = Obs.grafico(id), maximo = Math.max(...valores);
  g.setOption({
    textStyle: { fontFamily: t.fuente },
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(4,35,85,.05)" } }, formatter: (ps) => `<strong>${ps[0].name}</strong><br>${nombre}: <strong>${N(ps[0].value)}</strong>` },
    grid: { left: 66, right: 12, top: 28, bottom: 30 },
    xAxis: { type: "category", data: anios, axisTick: { show: false }, axisLine: { lineStyle: { color: t.linea } }, axisLabel: { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave, hideOverlap: true } },
    yAxis: { type: "value", splitLine: { lineStyle: { color: t.linea } }, axisLabel: { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave, formatter: (v) => N(v) } },
    series: [{ type: "bar", barCategoryGap: "22%", data: valores.map((v) => ({ value: v, itemStyle: { color, borderRadius: [2, 2, 0, 0] },
      label: { show: valores.length <= 12 || v === maximo, position: "top", formatter: (p) => N(p.value), fontFamily: t.fuente, fontSize: 14, fontWeight: 700, color: t.texto } })) }],
  }, true);
}

/* ---------- Minigráficos SVG de las fichas ---------- */
const mini = (inner) => `<svg class="mini" viewBox="0 0 240 48" preserveAspectRatio="none" aria-hidden="true" focusable="false">${inner}</svg>`;
function spark(valores, color) {
  const n = valores.length, mx = Math.max(...valores, 1);
  const pts = valores.map((v, i) => [(i / Math.max(1, n - 1)) * 240, 44 - (v / mx) * 40]);
  const linea = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  return mini(`<polygon points="0,48 ${linea} 240,48" fill="${color}" opacity="0.16"/><polyline points="${linea}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`);
}
const barraSimple = (frac, color) => mini(`<rect x="0" y="18" width="240" height="14" fill="${color}" opacity="0.16"/><rect x="0" y="18" width="${Math.max(0, Math.min(1, frac)) * 240}" height="14" fill="${color}"/>`);
function barrasMes(valores, color) {
  const mx = Math.max(...valores, 1), w = 240 / valores.length;
  return mini(valores.map((v, i) => `<rect x="${(i * w + 2).toFixed(1)}" y="${(46 - (v / mx) * 42).toFixed(1)}" width="${(w - 4).toFixed(1)}" height="${((v / mx) * 42).toFixed(1)}" fill="${color}" opacity="${i === valores.length - 1 ? 0.45 : 1}"/>`).join(""));
}

/* ---------- La ola de dengue (portada del panorama) ---------- */
const ola = { sem: 0, timer: null, rango: null, ligado: false };
const NUM = ["", "", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce"];

// Titular y frase de apoyo, calculados de los datos de la región elegida
function olaTexto(r) {
  const s = serie(D.dengue.casos, r), c = s.slice(0, SC), total = suma(s), l = lugar(r), en = esNac(r) ? "" : ` en ${l}`;
  if (!total) return { t: `${mayus(l)} no registra casos de dengue en 2026`, a: "El mapa sigue mostrando todo el país para comparar. Elige otra región o «Ver todo el Perú» para ver la ola." };
  if (total < 30) return { t: `${mayus(l)} registra muy pocos casos de dengue en 2026`, a: `En todo el año suma ${casos(total, "caso", "casos")} hasta la semana ${D.dengue.semana}. Con tan pocos casos, la curva sube y baja sin que eso diga mucho.` };
  const fin = c[SC - 1], pico = Math.max(...c), sp = c.indexOf(pico) + 1;
  let t = null;
  for (let k = 3; k <= 12 && !t; k++) {
    const antes = c[SC - 1 - k];
    if (antes >= 10 && fin / antes >= 2) {
      const x = fin / antes;
      const verbo = x < 3 ? "se duplicaron" : x < 4 ? "se triplicaron" : x < 5 ? "se cuadruplicaron" : `se multiplicaron por ${Math.floor(x)}`;
      t = `En ${NUM[k]} semanas, los casos de dengue${en} ${verbo}`;
    }
  }
  if (!t) {
    const d = dengue(r), v = d.antes >= 20 ? d.ult / d.antes - 1 : null;
    if (v != null && v >= 0.1) t = `En las últimas cuatro semanas, los casos de dengue${en} subieron ${N(v * 100)} %`;
    else if (v != null && v <= -0.1) t = `En las últimas cuatro semanas, los casos de dengue${en} bajaron ${N(-v * 100)} %`;
    else t = `Los casos de dengue${en} se mantienen en un nivel parecido al de hace cuatro semanas`;
  }
  const a = (sp === SC ? `La semana ${SC} es la más alta de 2026, con ${casos(pico, "caso", "casos")}.` : `La semana ${sp} fue la más alta de 2026, con ${casos(pico, "caso", "casos")}; la ${SC} tuvo ${N(fin)}.`) +
    ` La semana ${D.dengue.semana}, punteada, está incompleta y todavía puede subir.`;
  return { t, a };
}

const olaCasos = (w) => serie(D.dengue.casos, estado.region)[w - 1] ?? 0;
function olaMarca() {
  const w = ola.sem, v = olaCasos(w);
  return {
    markLine: { animation: false, silent: true, symbol: "none", label: { show: false }, lineStyle: { color: Obs.tema().navy, width: 2, type: "solid" }, data: [{ xAxis: w - 1 }] },
    markPoint: { animation: false, silent: true, symbol: "circle", symbolSize: 16, itemStyle: { color: COLOR.dengue, borderColor: "#fff", borderWidth: 3 }, label: { show: false }, data: [{ coord: [w - 1, v] }] },
  };
}
function olaGrafico() {
  const t = Obs.tema(), g = Obs.grafico("g-ola"), r = estado.region, s = serie(D.dengue.casos, r), el = $("#g-ola");
  const txt = { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave };
  el.setAttribute("aria-label", "Casos de dengue por semana en 2026, con la semana elegida marcada");
  const degradado = new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: "rgba(226,40,77,0.55)" }, { offset: 1, color: "rgba(226,40,77,0.04)" }]);
  const sinCasos = !suma(s);
  const series = [
    { id: "ola-2026", type: "line", data: s.slice(0, SC), symbol: "none", z: 3, lineStyle: { width: 3.5, color: COLOR.dengue }, itemStyle: { color: COLOR.dengue }, areaStyle: { color: degradado }, ...olaMarca() },
    { id: "ola-2026-inc", type: "line", data: s.map((v, i) => (i >= SC - 1 ? v : null)), symbol: "none", z: 3, silent: true, lineStyle: { width: 3, color: COLOR.dengue, type: [3, 4] } },
  ];
  if (sinCasos) series.push({ id: "ola-ref", type: "line", data: [4], symbol: "none", silent: true, lineStyle: { opacity: 0 } });
  g.resize();
  g.setOption({
    textStyle: { fontFamily: t.fuente }, animationDurationUpdate: 450, tooltip: { show: false }, legend: { show: false },
    grid: { left: 58, right: 18, top: 22, bottom: 52 },
    xAxis: { type: "category", data: Array.from({ length: s.length }, (_, i) => i + 1), boundaryGap: false, name: "Semana epidemiológica", nameLocation: "middle", nameGap: 32, nameTextStyle: txt, axisTick: { show: false }, axisLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, hideOverlap: true, interval: (i) => (i + 1) === 1 || (i + 1) % (el.clientWidth < 560 ? 8 : 4) === 0 } },
    yAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, formatter: (v) => N(v) } },
    graphic: [{ id: "ola-vacio", type: "text", left: "center", top: "middle", invisible: !sinCasos, style: { text: "Sin casos notificados en 2026", fill: t.textoSuave, font: `600 15px ${t.fuente}` } }],
    series,
  }, { replaceMerge: ["series"] });
  if (!ola.ligado) {
    ola.ligado = true;
    const zr = g.getZr();
    const desde = (e) => {
      const p = [e.offsetX, e.offsetY];
      if (!g.containPixel({ gridIndex: 0 }, p)) return null;
      return Math.max(1, Math.min(SC, Math.round(g.convertFromPixel({ gridIndex: 0 }, p)[0]) + 1));
    };
    zr.on("mousemove", (e) => { const w = desde(e); if (w && w !== ola.sem) { olaPausar(); olaIr(w); } });
    zr.on("click", (e) => { const w = desde(e); if (w) { olaPausar(); olaIr(w); } });
    el.style.cursor = "pointer";
  }
}
function olaMapa(forzar = false) {
  const w = ola.sem, m = mapa("mapa-ola");
  const valores = enPoligonos((x) => (D.dengue.casos[x][w - 1] / val(D.poblacion, x)) * 1e5);
  const o = { valores, color: (v) => Obs.colorContinuo(v, ola.rango, ESCALA.dengue), texto: (v) => `${N(v, 1)} casos por 100 mil`, elegida: elegidaMapa() };
  if (!forzar && m._elegidaPintada === o.elegida) m.repintar(o); else m.pintar(o);
}
// Pasa a la semana w: solo repinta colores y mueve la marca
function olaIr(w, { mapaTambien = true } = {}) {
  ola.sem = w;
  const v = olaCasos(w), rg = $("#ola-rango");
  $("#ola-sem").textContent = w;
  $("#ola-casos").textContent = N(v);
  rg.value = w;
  rg.style.setProperty("--p", `${((w - 1) / (SC - 1)) * 100}%`);
  rg.setAttribute("aria-valuetext", `Semana ${w}, ${casos(v, "caso", "casos")}`);
  if (mapaTambien) olaMapa();
  Obs.grafico("g-ola").setOption({ series: [{ id: "ola-2026", ...olaMarca() }] });
}
function olaPausar() {
  if (ola.timer) { clearInterval(ola.timer); ola.timer = null; }
  const b = $("#ola-play");
  if (!b) return;
  b.setAttribute("aria-pressed", "false");
  b.classList.remove("activo");
  $("#ola-play-t").textContent = "Reproducir";
}
function olaJugar() {
  if (ola.timer) return olaPausar();
  if (ola.sem >= SC) olaIr(1);
  const b = $("#ola-play");
  b.setAttribute("aria-pressed", "true");
  b.classList.add("activo");
  $("#ola-play-t").textContent = "Pausar";
  ola.timer = setInterval(() => { if (ola.sem >= SC) olaPausar(); else olaIr(ola.sem + 1); }, 380);
}

/* ---------- Fichas de los seis temas ---------- */
function fichas(r, d, l, e, v) {
  const cam = val(D.camas.dengue.total, r), uci = val(D.camas.dengue.uci, r);
  const mTot = suma(D.dengue.muertes), mTop = D.dengue.muertes.indexOf(Math.max(...D.dengue.muertes));
  const lsem = esNac(r) ? D.lepto.nacional[2026] : D.lepto.semanal[r];
  const fichaMuertes = esNac(r)
    ? { pie: `${NOMBRE.get(REG[mTop])} concentra ${N(D.dengue.muertes[mTop])}.`, graf: barraSimple(D.dengue.muertes[mTop] / mTot, COLOR.dengue) }
    : { pie: `${N(d.muertes)} de ${N(mTot)} en todo el país.`, graf: barraSimple(d.muertes / mTot, COLOR.dengue) };
  const lista = [
    { modulo: "dengue", c: COLOR.dengue, et: "Casos de dengue", valor: N(d.total), nota: `A la semana ${SC}, ${cambio(d.alaSE, d.previo)}.`, graf: spark(d.s.slice(0, SC), COLOR.dengue) },
    { modulo: "dengue", c: COLOR.dengue, et: "Muertes por dengue", valor: N(d.muertes), nota: "Solo confirmadas.", pie: fichaMuertes.pie, graf: fichaMuertes.graf },
    { modulo: "hospitales", c: COLOR.azul, et: "Camas ocupadas por dengue", valor: N(cam), nota: `${fecha(D.camas.corte)}; ${N(uci)} en UCI.`,
      pie: esNac(r) ? "Máximo de cada mes de 2026." : `${N(uci)} de ${N(cam)} son UCI.`, graf: esNac(r) ? barrasMes(D.camas.picos, COLOR.azul) : barraSimple(cam ? uci / cam : 0, COLOR.azul) },
    { modulo: "lepto", c: COLOR.lepto, et: "Leptospirosis", valor: N(l.total), nota: `A la semana ${D.lepto.semana}: ${cambio(l.total, l.previo)}.`, graf: spark(lsem, COLOR.lepto) },
    { modulo: "eda", c: COLOR.eda, et: "Episodios de diarrea", valor: N(e.total), nota: `A la semana ${D.eda.semana}: ${cambio(e.total, e.previo)}.`, graf: spark(e.s, COLOR.eda) },
    { modulo: "hospitales", c: COLOR.azul, et: "Vacuna contra el dengue, 1.ª dosis", valor: v == null ? "Sin meta" : P(v), nota: v == null ? "El Minsa no fijó meta en esta región." : `${N(val(D.vacunas.dosis1, r))} de ${N(val(D.vacunas.meta, r))}, al ${fecha(D.vacunas.corte)}.`, graf: v == null ? "" : barraSimple(v, COLOR.azul) },
  ];
  $("#fichas").innerHTML = lista.map((f) => `<button type="button" class="ficha" data-modulo="${f.modulo}" style="--tema:${f.c}" aria-label="${f.et}: ${f.valor}. Ver el detalle">
    <span class="ficha-et">${f.et}</span><span class="ficha-valor">${f.valor}</span><span class="ficha-nota">${f.nota}</span>
    <span class="ficha-graf">${f.graf}</span><span class="ficha-pie">${f.pie ?? ""}</span><span class="ficha-ver">Ver detalle</span></button>`).join("");
}

const dirInicial = (id) => (id === "region" || IND.find((i) => i.id === id)?.inverso ? "asc" : "desc");

/* ---------- Tablas que se ordenan ----------
   Cada encabezado es un botón: el primer clic ordena (números de mayor a menor, textos de la A a la Z) y el segundo invierte.
   data-v en la celda: el valor con que se ordena, si no es el texto que se ve. El orden se conserva al cambiar de región. */
const ORDEN = { "t-distritos": { col: 1, dir: "desc" }, "t-vacuna": { col: 2, dir: "asc" }, "t-fuentes": { col: -1, dir: "asc" } };
function ordenable(id) {
  const tabla = document.querySelector(`#${id} table`);
  if (!tabla) return;
  const ths = [...tabla.tHead.rows[0].cells], o = ORDEN[id];
  const aplicar = () => {
    ths.forEach((th, i) => th.setAttribute("aria-sort", i === o.col ? (o.dir === "asc" ? "ascending" : "descending") : "none"));
    if (o.col < 0) return;
    const clave = (tr) => { const c = tr.cells[o.col], v = c.dataset.v; return v === undefined ? c.textContent.trim() : +v; };
    const filas = [...tabla.tBodies[0].rows].map((tr) => [clave(tr), tr]), signo = o.dir === "asc" ? 1 : -1;
    filas.sort(([a], [b]) => signo * (typeof a === "number" ? a - b : a.localeCompare(b, "es", { numeric: true })));
    tabla.tBodies[0].append(...filas.map((f) => f[1]));
  };
  ths.forEach((th, i) => {
    th.scope = "col";
    th.innerHTML = `<button type="button">${th.innerHTML}</button>`;
    th.firstChild.onclick = () => {
      o.dir = o.col === i ? (o.dir === "asc" ? "desc" : "asc") : th.classList.contains("num") ? "desc" : "asc";
      o.col = i;
      aplicar();
      tabla.parentElement.scrollTop = 0;
    };
  });
  tabla.classList.add("con-orden");
  aplicar();
}

/* ---------- Pestañas ---------- */
function panorama() {
  const r = estado.region, d = dengue(r), l = lepto(r), e = eda(r), v = vacuna(r);
  const tx = olaTexto(r);
  $("#ola-titular").textContent = tx.t;
  $("#ola-apoyo").textContent = tx.a;
  const primera = !ola.sem;
  if (primera) {
    ola.sem = SC;
    const rg = $("#ola-rango");
    rg.max = SC;
    $("#ola-lim-fin").textContent = `Semana ${SC}`;
    // rango fijo para todas las semanas y todas las regiones
    const todos = REG.flatMap((x) => D.dengue.casos[x].slice(0, SC).map((c) => (c / val(D.poblacion, x)) * 1e5));
    ola.rango = Obs.rango([0, Math.max(...todos)], { log: true });
    rg.oninput = () => { olaPausar(); olaIr(+rg.value); };
    $("#ola-play").onclick = olaJugar;
  }
  olaGrafico();
  olaMapa(true);
  Obs.leyendaContinua("ley-ola", ola.rango, ESCALA.dengue, (x) => N(x, 1), mapas["mapa-ola"]);
  olaIr(ola.sem, { mapaTambien: false });
  fichas(r, d, l, e, v);

  // Primer clic en una columna: lo más grave arriba (o de la A a la Z); el segundo invierte el orden
  const ind = IND.find((i) => i.id === estado.ind), sube = (estado.dir || dirInicial(estado.ind)) === "asc", sentido = sube ? "ascending" : "descending";
  const rangos = IND.map((i) => Obs.rango(REG.map(i.f)));
  const orden = [...REG].sort((a, b) => {
    if (!ind) return NOMBRE.get(a).localeCompare(NOMBRE.get(b), "es") * (sube ? 1 : -1);
    const x = ind.f(a), y = ind.f(b);       // sin dato, siempre al final
    return x == null ? (y == null ? 0 : 1) : y == null ? -1 : sube ? x - y : y - x;
  });
  const celda = (i, k, x) => {
    const v2 = i.f(x);
    if (v2 == null) return `<td>—</td>`;
    const p = Obs.posicionRango(v2, rangos[k]);
    return `<td style="background:${rgba(i.color, ((i.inverso ? 1 - p : p) * 0.5).toFixed(2))}">${i.fmt(v2)}</td>`;
  };
  const enfoque = document.activeElement?.closest?.("#matriz") ? document.activeElement.dataset.ind : null;
  $("#matriz").innerHTML = `<table class="matriz"><thead><tr><th scope="col" class="m-region" aria-sort="${ind ? "none" : sentido}"><button type="button" data-ind="region" style="--tema:${COLOR.azul}" class="${ind ? "" : "orden"}">Región</button></th>${IND.map((i) => `<th scope="col" aria-sort="${i === ind ? sentido : "none"}"><button type="button" data-ind="${i.id}" style="--tema:${i.color}" class="${i === ind ? "orden" : ""}">${i.corto}</button></th>`).join("")}</tr></thead>
    <tbody>${orden.map((x) => `<tr data-region="${x}" class="${x === r ? "elegida" : ""}"><th scope="row"><button type="button" data-region="${x}">${NOMBRE.get(x)}</button></th>${IND.map((i, k) => celda(i, k, x)).join("")}</tr>`).join("")}</tbody>
    <tfoot><tr><th scope="row">Perú</th>${IND.map((i) => `<td>${i.fmt(i.f(NACIONAL))}</td>`).join("")}</tr></tfoot></table>`;
  if (enfoque) $(`#matriz [data-ind="${enfoque}"]`)?.focus();
}

function tabDengue() {
  const r = estado.region, d = dengue(r), t = Obs.tema(), q = D.dengue, pico = Math.max(...d.s.slice(0, SC)), se = d.s.indexOf(pico) + 1;
  const acum = (a) => hasta(serie(q.curvas[a], r), SC);
  $("#r-dengue").innerHTML = `A la semana ${SC}, ${lugar(r)} acumula <strong>${casos(d.alaSE, "caso", "casos")}</strong> de dengue en 2026: ${cambio(d.alaSE, d.previo)}. En 2024 eran ${N(acum(2024))} y en 2023, ${N(acum(2023))}, a la misma semana. ` +
    (esNac(r) ? `La diferencia es el momento: esos años el pico llegó en el primer semestre, y ahora la semana con más casos es la <strong>${se}</strong>, con ${N(pico)}.` : pico ? `La semana con más casos de 2026 es la <strong>${se}</strong>, con ${N(pico)}.` : "");
  const nota = d.invest ? `<span class="kpi-nota">El Minsa investiga ${N(d.invest)} ${d.invest === 1 ? "muerte más, que no se cuenta" : "muertes más, que no se cuentan"} aquí.</span>` : "";
  kpis("#k-dengue", [
    ["Casos en 2026", N(d.total), `${d.total ? P(val(q.confirmados, r) / d.total) : "—"} confirmados`],
    ["Casos por 100 mil habitantes", N(tasa(d.total, r, 1e5), 1), `Al ${fecha(q.corte)}`],
    [`Casos en las semanas ${SC - 3} a ${SC}`, N(d.ult), `${N(d.antes)} en las cuatro anteriores`],
    ["Muertes confirmadas", N(d.muertes), `Solo confirmadas, al ${fecha(q.corte)}.${nota}`],
  ]);

  // Mapa de distritos y su tabla
  DIST = q.distritos.filter((x) => esNac(r) || REG[x[1]] === r).sort((a, b) => b[4] - a[4]);
  if (!mapaDist && window.MapaDistritos) {
    mapaDist = new MapaDistritos("mapa-distritos", { geo: GEO, regiones: D.regiones, distritos: q.distritos,
      alElegirRegion: (c) => cambiar({ region: c || NACIONAL }),
      alElegirDistrito: (u) => { distSel = u || null; marcarFila(true); } });
  }
  tablaDistritos(r);
  if (mapaDist) {
    Promise.resolve(mapaDist.mostrar(esNac(r) ? null : r)).then(() => mapaDist.enfocar(distSel));
    requestAnimationFrame(() => mapaDist.redimensionar());
  }

  semanas("g-dengue-semana", [
    { nombre: "2026", valores: d.s, color: COLOR.dengue, fuerte: true, pos: "left" },
    ...[2017, 2023, 2024, 2025].map((a) => ({ nombre: String(a), valores: serie(q.curvas[a], r), color: ANIO[a], pos: { 2023: "right", 2024: "left" }[a] ?? "top" })),
  ], { parcial: true, rotular: true });
  $("#a-dengue").textContent = `La semana ${q.semana} está incompleta (línea punteada) y la ${SC} todavía puede subir por notificaciones atrasadas: la baja final no indica que la ola esté cediendo.`;

  // Muertes confirmadas por región y por etapa de vida
  Obs.barras("g-dengue-muertes", marcar(REG.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: val(q.muertes, x) })), COLOR.dengue), { color: COLOR.dengue, alClic: elegir, nombre: "Muertes confirmadas" });
  // Las edades por región salen de la sala semanal; las muertes confirmadas por edad solo existen para el Perú
  const er = q.edades_region, regional = !esNac(r), casosEdad = (x, i) => (regional ? er.regiones[r][i] : x[1]);
  const hayEdad = q.edades.some((x, i) => casosEdad(x, i) > 0);
  $("#s-dengue-edad").textContent = !regional ? "Casos en el Perú" : hayEdad ? `Casos en ${NOMBRE.get(r)}, a la semana ${er.semana}` : `${NOMBRE.get(r)} no tiene casos a la semana ${er.semana}`;
  $("#g-dengue-edad").hidden = !hayEdad;
  $("#s-dengue-edad-m").textContent = "Muertes confirmadas en el Perú";
  $("#p-dengue-edad").textContent = regional ? "Por edad, el Minsa publica las muertes confirmadas solo para todo el país." : "";
  if (hayEdad) Obs.barras("g-dengue-edad", q.edades.map((x, i) => ({ clave: x[0], etiqueta: x[0], valor: casosEdad(x, i) })), { ordenar: false, color: COLOR.dengue, nombre: "Casos", alto: 200 });
  Obs.barras("g-dengue-edad-m", q.edades.map((x) => ({ clave: x[0], etiqueta: x[0], valor: x[2] })), { ordenar: false, color: COLOR.dengue, nombre: "Muertes confirmadas", alto: 200 });
  $("#g-dengue-edad-m").setAttribute("aria-label", "Muertes confirmadas por etapa de vida");

  const anual = serie(q.anual, r);
  $("#p-dengue-anual").textContent = `2026 va hasta el ${fecha(q.corte)}.`;
  columnasAnio("g-dengue-anual", [...q.anios, 2026], [...anual, d.total], COLOR.dengue, "Casos");
}

/* Tabla de distritos: pasar el mouse o hacer clic en una fila ubica el distrito en el mapa */
function tablaDistritos(r) {
  const el = $("#t-distritos"), nac = esNac(r);
  el.innerHTML = DIST.length ? `<table class="tabla tabla-dist"><thead><tr><th>Distrito</th><th class="num">Casos</th><th class="num">Por 100 mil</th></tr></thead><tbody>` +
    DIST.map((x, i) => `<tr data-i="${i}"${x[0] ? ` data-ub="${x[0][2]}"` : ""}><td><button type="button" class="fila-dist">${Obs.escapar(x[3])}</button><span class="sub-dist">${Obs.escapar(nac ? `${x[2]}, ${NOMBRE.get(REG[x[1]])}` : x[2])}</span></td><td class="num" data-v="${x[4]}">${N(x[4])}</td><td class="num" data-v="${x[5]}">${N(x[5])}</td></tr>`).join("") + "</tbody></table>" : `<p class="pista">Sin casos notificados en 2026.</p>`;
  ordenable("t-distritos");
  const sin = DIST.filter((x) => !x[0]);
  $("#p-distritos").textContent = `${sin.length ? `${casos(sin.length, "distrito", "distritos")} con ${casos(suma(sin.map((x) => x[4])), "caso", "casos")} no ${sin.length === 1 ? "aparece" : "aparecen"} en el mapa porque no se ${sin.length === 1 ? "pudo" : "pudieron"} ubicar.` : ""}`;
  marcarFila(false);
}
function marcarFila(desplazar) {
  document.querySelectorAll("#t-distritos tr.elegida").forEach((x) => x.classList.remove("elegida"));
  if (!distSel) return;
  const tr = document.querySelector(`#t-distritos tr[data-ub="${distSel}"]`);
  if (!tr) return;
  tr.classList.add("elegida");
  if (desplazar) tr.scrollIntoView({ block: "nearest" });
}
function clicDistrito(tr) {
  const x = DIST[+tr.dataset.i], ub = x[0]?.[2] ?? null;
  if (esNac(estado.region)) { distSel = ub; cambiar({ region: REG[x[1]] }, true); return; }
  distSel = distSel === ub ? null : ub;
  marcarFila(false);
  mapaDist?.enfocar(distSel);
}

function tabLepto() {
  const r = estado.region, l = lepto(r), t = Obs.tema(), q = D.lepto, top = [...REG].sort((a, b) => lepto(b).total - lepto(a).total);
  const alza = [...REG].sort((a, b) => lepto(b).total - lepto(b).previo - lepto(a).total + lepto(a).previo)[0];
  $("#r-lepto").innerHTML = `A la semana ${q.semana}, ${lugar(r)} suma <strong>${casos(l.total, "caso", "casos")}</strong> de leptospirosis: ${cambio(l.total, l.previo)}. ` +
    (esNac(r) ? `${NOMBRE.get(top[0])} es la región con más casos (${N(lepto(top[0]).total)}), y la que más aumentó es <strong>${NOMBRE.get(alza)}</strong>: de ${N(lepto(alza).previo)} a ${N(lepto(alza).total)}. La mayoría son casos probables, aún sin confirmar. Las muertes confirmadas suman <strong>${N(q.muertes.muertes)}</strong> a la semana ${q.muertes.semana}, frente a ${N(q.muertes.muertes_previo)} en 2025.` : `La mayoría son casos probables, aún sin confirmar.`);
  kpis("#k-lepto", [
    ["Casos en 2026", N(l.total), `${N(l.previo)} en 2025, a la misma semana`],
    ["Casos confirmados", l.total ? P(l.conf / l.total) : "—", `${N(l.conf)} confirmados; el resto, probables`],
    ...(esNac(r) ? [["Muertes confirmadas", N(q.muertes.muertes), `A la semana ${q.muertes.semana}; ${N(q.muertes.muertes_previo)} en 2025. Solo casos confirmados.`]]
      : [["Parte de los casos del país", P(l.total / q.nac.casos), `${N(l.total)} de ${N(q.nac.casos)} casos de 2026`]]),
    ["Casos por 100 mil habitantes", N(l.tasa, 1), esNac(r) ? `A la semana ${q.semana}` : `Perú: ${N(q.nac.incidencia, 1)}`],
  ]);
  $("#p-lepto-semana").textContent = esNac(r) ? "Confirmados y probables. La última semana, punteada, todavía puede subir por notificaciones atrasadas." : `Por región solo hay datos semanales desde la semana ${q.desde} de 2026. La última, punteada, todavía puede subir.`;
  if (esNac(r)) semanas("g-lepto-semana", [{ nombre: "2026", valores: q.nacional[2026], color: COLOR.lepto, fuerte: true, pos: "left" },
    ...[[2023, "bottom"], [2024, "bottom"], [2025, "top"]].map(([a, pos]) => ({ nombre: String(a), valores: q.nacional[a], color: { 2023: ANIO[2023], 2024: ANIO[2017], 2025: ANIO[2025] }[a], pos }))], { parcial: true, rotular: true });
  else semanas("g-lepto-semana", [{ nombre: "2026", valores: q.semanal[r], color: COLOR.lepto, fuerte: true }], { desde: q.desde, parcial: true });
  pintarMapa("mapa-lepto", "ley-lepto", (x) => lepto(x).tasa, (v) => N(v, 1), ESCALA.lepto);
  ranking("rk-lepto", (x) => lepto(x).tasa, (v) => N(v, 1), "Casos de leptospirosis por 100 mil habitantes", COLOR.lepto);
  const diez = top.slice(0, 10);
  if (!esNac(r) && !diez.includes(r)) diez.push(r);
  Obs.barras("g-lepto-comp", marcar(diez.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: lepto(x).total, comp: lepto(x).previo })), COLOR.lepto), { nombre: "2026", comparacion: "2025", color: COLOR.lepto, alClic: elegir });
}

function tabEda() {
  const r = estado.region, e = eda(r), t = Obs.tema(), q = D.eda, n = q.nac;
  const c = REG.map((x) => ({ r: x, v: eda(x).total / eda(x).previo - 1 })).sort((a, b) => b.v - a.v);
  const porMil = (x) => tasa(eda(x).total, x, 1e3);
  const puesto = [...REG].sort((a, b) => porMil(b) - porMil(a)).indexOf(r) + 1;
  $("#r-eda").innerHTML = `A la semana ${q.semana}, ${lugar(r)} registra <strong>${casos(e.total, "episodio", "episodios")}</strong> de diarrea aguda: ${cambio(e.total, e.previo)}. ` +
    (esNac(r) ? `El mayor aumento está en <strong>${NOMBRE.get(c[0].r)}</strong>, con ${cambio(eda(c[0].r).total, eda(c[0].r).previo)}.` : "");
  kpis("#k-eda", [
    ["Episodios en 2026", N(e.total), `${N(e.previo)} en 2025, a la misma semana`],
    [`Episodios en las semanas ${q.semana - 3} a ${q.semana}`, N(e.ult), `${N(ult4(e.p, q.semana))} en las mismas semanas de 2025`],
    ...(esNac(r) ? [["Hospitalizaciones", N(n.hosp), `${N(n.hosp_previo)} en 2025, a la misma semana`]] : [["Puesto entre las regiones", `${puesto} de ${REG.length}`, "En episodios por mil habitantes, de mayor a menor"]]),
    ["Episodios por mil habitantes", N(porMil(r), 1), esNac(r) ? `A la semana ${q.semana}` : `Perú: ${N(porMil(NACIONAL), 1)}`],
  ]);
  semanas("g-eda-semana", [{ nombre: "2026", valores: e.s, color: COLOR.eda, fuerte: true, pos: "left" },
    ...(esNac(r) ? [[2023, "right", ANIO[2023]], [2024, "top", ANIO[2024]]].map(([a, pos, color]) => ({ nombre: String(a), valores: q.nacional[a], color, pos })) : []),
    { nombre: "2025", valores: e.p, color: ANIO[2025], pos: "bottom" }], { cero: false, rotular: true });
  // Barras a ambos lados del cero: aumentos en verde del tema, bajas en gris azulado
  const el = $("#g-eda-cambio"); el.style.height = `${c.length * 25 + 20}px`;
  const g = Obs.grafico("g-eda-cambio"), txt = { fontFamily: t.fuente, fontSize: 14, color: t.texto }; g.resize();
  const signo = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${P(Math.abs(v))}`;
  g.setOption({
    textStyle: { fontFamily: t.fuente },
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(4,35,85,.05)" } }, formatter: (p) => { const x = eda(c[p[0].dataIndex].r); return `<strong>${p[0].name}</strong>: ${signo(p[0].value)}<br>2026: ${N(x.total)}<br>2025: ${N(x.previo)}`; } },
    grid: { left: 126, right: 70, top: 4, bottom: 4 }, xAxis: { type: "value", show: false, min: (v) => Math.min(v.min * 1.2, -v.max * 0.2) },
    yAxis: { type: "category", inverse: true, data: c.map((x) => NOMBRE.get(x.r)), axisTick: { show: false }, axisLine: { show: false, onZero: false }, axisLabel: { ...txt, interval: 0 } },
    series: [{ type: "bar", barMaxWidth: 14, cursor: "pointer", data: c.map((x) => ({ value: x.v, itemStyle: { color: ((c) => (esNac(r) || x.r === r ? c : claro(c)))(x.v > 0 ? COLOR.eda : ANIO[2025]) }, label: { show: true, position: x.v >= 0 ? "right" : "left", formatter: (p) => signo(p.value), ...txt, fontWeight: 700 } })) }],
  }, true);
  g.off("click"); g.on("click", (p) => elegir(c[p.dataIndex].r));
  pintarMapa("mapa-eda", "ley-eda", porMil, (v) => N(v, 1), ESCALA.eda);
  ranking("rk-eda", porMil, (v) => N(v, 1), "Episodios de diarrea por mil habitantes", COLOR.eda);
}

function tabHospitales() {
  const r = estado.region, k = D.camas, cd = k.dengue, v = vacuna(r), t = Obs.tema(), tot = val(cd.total, r);
  const lh = libres("hosp", r), lu = libres("uci", r);
  $("#r-hospitales").innerHTML = `El ${fecha(k.corte)} había <strong>${casos(tot, "cama ocupada", "camas ocupadas")}</strong> por dengue en ${lugar(r)}. Para todas las enfermedades${k.corte_libres === k.corte ? "" : `, el ${fecha(k.corte_libres)}`}, quedaban libres <strong>${N(val(k.hosp_libres, r))} de ${N(val(k.hosp, r))}</strong> camas de hospitalización` + (lu == null ? "." : ` y <strong>${N(val(k.uci_libres, r))} de ${N(val(k.uci, r))}</strong> camas UCI.`) +
    (esNac(r) ? ` El máximo de camas con dengue en 2026 es ${N(k.picos_anio[2026])}; en 2025 fue ${N(k.picos_anio[2025])} y en 2024, ${N(k.picos_anio[2024])}.` : "");
  kpis("#k-hospitales", [
    ["Camas ocupadas por dengue", N(tot), `${N(val(cd.uci, r))} en UCI`],
    ["Camas de hospitalización libres", P(lh), `${N(val(k.hosp_libres, r))} de ${N(val(k.hosp, r))}`],
    ["Camas UCI libres", P(lu), `${N(val(k.uci_libres, r))} de ${N(val(k.uci, r))}`],
    ["Vacuna contra el dengue, 2.ª dosis", v == null ? "Sin meta" : P(vacuna(r, "dosis2")), v == null ? "El Minsa no fijó meta en esta región" : `1.ª dosis: ${P(v)}`],
  ]);
  $("#p-camas").textContent = `${esNac(r) ? "Perú" : NOMBRE.get(r)}, ${fecha(k.corte)}.`;
  const tipos = { hospitalizacion: "Hospitalización", hosp: "Hospitalización", uci: "UCI", ucin: "Cuidados intermedios (UCIN)", emergencia: "Emergencia", emerg: "Emergencia", uviclin: "Unidad de vigilancia clínica (UVICLIN)", internamiento: "Internamiento" };
  Obs.barras("g-camas-tipo", Object.keys(cd).filter((x) => tipos[x]).map((x) => ({ clave: x, etiqueta: tipos[x], valor: val(cd[x], r) })));
  Obs.columnas("g-camas-mes", k.picos.map((_, i) => MESES[i].slice(0, 3)), k.picos, { nombre: "Máximo de camas" });
  document.querySelectorAll("[data-cama]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cama === estado.cama));
  const cl = REG.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: libres(estado.cama, x) })).filter((x) => x.valor != null).sort((a, b) => a.valor - b.valor)
    .map((x) => ({ ...x, valor: Math.max(x.valor, 1e-6) }));   // Obs.barras omite los ceros, y aquí son los más graves
  Obs.barras("g-camas-libres", marcar(cl, COLOR.azul), { ordenar: false, compacto: true, formato: (x) => P(x), alClic: elegir, detalle: (x) => `${N(val(k[`${estado.cama}_libres`], x.clave))} de ${N(val(k[estado.cama], x.clave))} camas` });
  Obs.lineas("g-egresos", D.egresos.A97.map((_, i) => MESES[i].slice(0, 3)), [{ titulo: "", series: [{ nombre: "Dengue (A97)", valores: D.egresos.A97, color: t.categorias[0] }, { nombre: "Sin especificar (A99)", valores: D.egresos.A99, color: t.categorias[1] }] }]);
  Obs.grafico("g-egresos").setOption({ series: [{ endLabel: { show: false } }, { endLabel: { show: false } }], grid: [{ right: 24 }] });
  Obs.barras("g-vacuna", REG.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: vacuna(x) })).map((f) => (v == null ? f : marcar([f], COLOR.azul)[0])), { formato: (x) => P(x), alClic: elegir, detalle: (x) => `${N(val(D.vacunas.dosis1, x.clave))} de ${N(val(D.vacunas.meta, x.clave))}` });
  const vd = D.vacunas.distritos.filter((x) => esNac(r) || v == null || REG[x[0]] === r).sort((a, b) => a[3] / a[2] - b[3] / b[2]);
  $("#t-vacuna").innerHTML = `<table class="tabla"><thead><tr><th>Distrito</th><th class="num">Meta</th><th class="num">1.ª dosis</th><th class="num">2.ª dosis</th></tr></thead><tbody>${vd.map((x) => `<tr><td>${Obs.escapar(x[1])}, ${NOMBRE.get(REG[x[0]])}</td><td class="num" data-v="${x[2]}">${N(x[2])}</td><td class="num" data-v="${x[3] / x[2]}">${P(x[3] / x[2])}</td><td class="num" data-v="${x[4] / x[2]}">${P(x[4] / x[2])}</td></tr>`).join("")}</tbody></table>`;
  ordenable("t-vacuna");
}

function tabFuentes() {
  const R = "https://www.minsa.gob.pe/reunis/", C = "https://app7.dge.gob.pe/maps2/";
  const filas = [
    ["Sala diaria de dengue", `${C}sala_diaria_dengue.html`, "Casos por semana, región, distrito y edad; muertes confirmadas por región y etapa de vida", fecha(D.dengue.corte), "De lunes a viernes", "Descarga automática"],
    ["Vigilancia del dengue 2000-2025", "https://www.datosabiertos.gob.pe/", "Casos de años anteriores, por semana y distrito", "2025", "Anual", "Archivo descargado"],
    ["Sala de metaxénicas", `${C}shiny_metaxenicas_web/`, "Casos de dengue por etapa de vida en cada región", `semana ${D.dengue.edades_region.semana}`, "Semanal", "Descarga automática"],
    ["Sala semanal de leptospirosis", `https://www.dge.gob.pe/portal/docs/vigilancia/sala/2026/SE${D.lepto.semana}/leptospirosis.pdf`, "Leptospirosis: casos", `semana ${D.lepto.semana}`, "Semanal", "Lectura del PDF"],
    ["Sala de zoonosis", `${C}shiny_zoonosis_web/`, "Muertes por leptospirosis confirmadas", `semana ${D.lepto.muertes.semana}`, "Semanal", "Lectura en pantalla"],
    ["Sala de EDA", `${C}shiny_eda_web/`, "Episodios de diarrea y hospitalizaciones", `semana ${D.eda.semana}`, "Semanal", "Descarga automática"],
    ["Camas ocupadas por dengue", "https://app.powerbi.com/view?r=eyJrIjoiODhjODhjN2ItMTFlYy00M2VjLWE2ZDAtNjAzODc1MzMwMmE1IiwidCI6Ijc5MDVjMWZjLTkzM2MtNDUyYS04YjgzLWIyZTU2NDU1ZDE2YSIsImMiOjR9", "Camas con pacientes de dengue, por tipo y región", fecha(D.camas.corte), "Diaria", "Lectura en pantalla"],
    ["Disponibilidad de camas", `${R}?op=3&niv=3&tbl=1`, "Camas totales y libres, vista «Lluvias»", fecha(D.camas.corte_libres), "Diaria", "Lectura en pantalla"],
    ["Egresos hospitalarios", `${R}?op=3&niv=3&tbl=4`, "Altas por diagnóstico", fecha(D.egresos.corte), "Mensual", "Lectura en pantalla"],
    ["Vacunación contra el dengue", `${R}?op=2&niv=9&tbl=6`, "Meta y dosis aplicadas por distrito", fecha(D.vacunas.corte), "Diaria", "Lectura en pantalla"],
  ];
  // Para ordenar: el corte como fecha (la semana 47 terminó el 28 de noviembre) y la frecuencia, de diaria a anual
  const FREC = ["Diaria", "De lunes a viernes", "Semanal", "Mensual", "Anual"];
  const dia = (x) => {
    const se = /^semana (\d+)/.exec(x), f = /^(?:(\d+) de )?([a-z]+)$/.exec(x);
    if (se) return Date.UTC(2026, 10, 28 - 7 * (47 - se[1])) / 864e5;
    if (f) return (f[1] ? Date.UTC(2026, MESES.indexOf(f[2]), +f[1]) : Date.UTC(2026, MESES.indexOf(f[2]) + 1, 0)) / 864e5;
    return Date.UTC(+x, 11, 31) / 864e5;
  };
  $("#t-fuentes").innerHTML = `<table class="tabla"><thead><tr><th>Tablero del Minsa</th><th>Qué aporta</th><th>Corte usado</th><th>Se actualiza</th><th>Cómo llega aquí</th></tr></thead><tbody>${filas.map((f) => `<tr><td><a href="${Obs.escapar(f[1])}" target="_blank" rel="noopener">${f[0]}</a></td>${f.slice(2).map((x, i) => `<td${i === 1 ? ` data-v="${dia(x)}"` : i === 2 ? ` data-v="${FREC.indexOf(x)}"` : ""}>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>
    <p class="pista">Las muertes por dengue y por leptospirosis son solo las confirmadas. Las de diarreas (EDA) no se muestran porque el Minsa las tiene en investigación. Límites distritales: INEI 2025.</p>`;
  ordenable("t-fuentes");
}

/* ---------- Estado y dibujo ---------- */
const VISTAS = { panorama, dengue: tabDengue, lepto: tabLepto, eda: tabEda, hospitales: tabHospitales, fuentes: tabFuentes };
// conservar: no borra el distrito resaltado (se elige un distrito desde la vista nacional)
function cambiar(parche, conservar = false) {
  if (parche.region !== undefined && parche.region !== estado.region && !conservar) distSel = null;
  Object.assign(estado, parche);
  render();
}
// Elegir la misma región otra vez vuelve al total nacional
function elegir(r) { cambiar({ region: r === estado.region ? NACIONAL : r }); }

let previa = null;
function render() {
  $("#f-region").value = estado.region;
  $("#b-todo").hidden = esNac(estado.region);
  for (const m of MODULOS) {
    $(`#m-${m}`).hidden = m !== estado.modulo;
    $(`#tab-${m}`).setAttribute("aria-selected", m === estado.modulo);
    $(`#tab-${m}`).tabIndex = m === estado.modulo ? 0 : -1;
  }
  if (estado.modulo !== "panorama") olaPausar();
  const sec = $(`#m-${estado.modulo}`);
  if (previa !== estado.modulo) { sec.classList.remove("entra"); void sec.offsetWidth; sec.classList.add("entra"); }
  previa = estado.modulo;
  VISTAS[estado.modulo]();
  Obs.escribirURL({ modulo: estado.modulo === "panorama" ? "" : estado.modulo, region: esNac(estado.region) ? "" : estado.region, ind: estado.ind === "dengue" ? "" : estado.ind, orden: estado.dir && estado.dir !== dirInicial(estado.ind) ? estado.dir : "", cama: estado.cama === "hosp" ? "" : estado.cama });
}

Obs.iniciar("fenomeno-el-nino", async () => {
  [D, GEO] = await Promise.all([Obs.cargarJSON("datos.json"), Obs.cargarGeo("../../mapas/peru_regiones.geojson")]);
  REG = D.regiones.map((r) => r.region);
  NOMBRE = new Map(D.regiones.map((r) => [r.region, r.nombre]));
  SC = D.dengue.semana - 1;
  IND = armarIndicadores();
  $("#actualizado").textContent = `${fecha(D.actualizado)} de ${D.actualizado.slice(0, 4)}`;
  const p = Obs.parametros();
  if (MODULOS.includes(p.get("modulo"))) estado.modulo = p.get("modulo");
  if (REG.includes(p.get("region"))) estado.region = p.get("region");
  if (p.get("ind") === "region" || IND.some((i) => i.id === p.get("ind"))) estado.ind = p.get("ind");
  if (["asc", "desc"].includes(p.get("orden"))) estado.dir = p.get("orden");
  if (p.get("cama") === "uci") estado.cama = "uci";
  // Filtro de región: «Todo el Perú» primero y un botón para volver
  const orden = [...D.regiones].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  $("#f-region").innerHTML = `<option value="${NACIONAL}">Todo el Perú</option>` + orden.map((r) => `<option value="${Obs.escapar(r.region)}">${Obs.escapar(r.nombre)}</option>`).join("");
  $("#f-region").onchange = (e) => cambiar({ region: e.target.value });
  $("#b-todo").onclick = () => { cambiar({ region: NACIONAL }); $("#f-region").focus(); };
  const pestanas = $(".modulos");
  pestanas.onclick = (e) => { const b = e.target.closest("[data-modulo]"); if (b) cambiar({ modulo: b.dataset.modulo }); };
  pestanas.onkeydown = (e) => {
    const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!paso) return;
    cambiar({ modulo: MODULOS[(MODULOS.indexOf(estado.modulo) + paso + MODULOS.length) % MODULOS.length] });
    $(`#tab-${estado.modulo}`).focus();
  };
  $("#fichas").onclick = (e) => { const b = e.target.closest("[data-modulo]"); if (b) { cambiar({ modulo: b.dataset.modulo }); scrollTo({ top: 0 }); } };
  $("#matriz").onclick = (e) => {
    const b = e.target.closest("button[data-ind]");
    if (b) {
      const id = b.dataset.ind, ya = estado.dir || dirInicial(id);
      return cambiar({ ind: id, dir: id === estado.ind ? (ya === "asc" ? "desc" : "asc") : "" });
    }
    const tr = e.target.closest("tr[data-region]");
    if (tr) elegir(tr.dataset.region);
  };
  $("#c-cama").onclick = (e) => { if (e.target.dataset.cama) cambiar({ cama: e.target.dataset.cama }); };
  // Tabla de distritos: el mouse o el foco ubican el distrito en el mapa; el clic lo fija
  const td = $("#t-distritos");
  const ubicar = (e) => { const tr = e.target.closest("tr[data-ub]"); if (tr) mapaDist?.enfocar(tr.dataset.ub); };
  td.onmouseover = ubicar;
  td.onfocusin = ubicar;
  td.onmouseleave = () => mapaDist?.enfocar(distSel);
  td.onfocusout = (e) => { if (!td.contains(e.relatedTarget)) mapaDist?.enfocar(distSel); };
  td.onclick = (e) => { const tr = e.target.closest("tr[data-i]"); if (tr) clicDistrito(tr); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) olaPausar(); });
  let espera, ancho = innerWidth;
  addEventListener("resize", () => { if (innerWidth === ancho) return; ancho = innerWidth; clearTimeout(espera); espera = setTimeout(() => { Obs.redimensionar(); render(); }, 150); });
  render();
});
