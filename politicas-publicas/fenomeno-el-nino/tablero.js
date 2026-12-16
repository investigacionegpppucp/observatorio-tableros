/* =========================================================
   Fenómeno El Niño: sala de salud — Observatorio para la Democracia y Gobernabilidad (EGPP-PUCP)

   Datos: datos.json, que arma procesos/fenomeno-el-nino/procesar.py. Los arreglos por región
   siguen el orden de D.regiones (25 departamentos; Lima va entera).
   Patrón: un objeto `estado`, funciones para leer los datos y una sola render().
   Parámetros de URL: ?modulo=dengue &region=PIURA &ind=lepto &cama=uci &curva=corrido|acumulada &edad=cantidad &embed=1
   Las muertes son solo confirmadas (dengue y leptospirosis); las de EDA no se cuentan.
   ========================================================= */
const MODULOS = ["panorama", "dengue", "lepto", "eda", "hospitales", "fuentes"];
const NACIONAL = "NACIONAL";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
const estado = { modulo: "panorama", region: NACIONAL, ind: "dengue", dir: "", cama: "hosp", curva: "comparar", edad: "porcentaje" };
// Colores por tema (de claro a oscuro) y escalas de los mapas
const COLOR = { dengue: "#e2284d", lepto: "#7f32c8", eda: "#008768", azul: "#2841dd" };
const ESCALA = {
  dengue: ["#f2a0b0", "#ea6480", "#d3214a", "#9c1638", "#5c0a22"],
  lepto: ["#c9a6ea", "#a673dc", "#7f32c8", "#571f8f", "#2f0f52"],
  eda: ["#78c4b1", "#3fa58d", "#008768", "#005e49", "#00382c"],
};
// Colores de los años de comparación (finos y rotulados en su pico)
const CORRIDO = 2021;      // primer año de la vista de corrido
const ANIO = { 2017: "#008768", 2023: "#0a7bc2", 2024: "#7f32c8", 2025: "#99b3b3" };

let D, GEO, REG, NOMBRE, IND, SC, SP, SL;   // SC: última semana completa de dengue; SP: última que ya terminó, aunque su conteo esté incompleto (solo en Panorama); SL: la de leptospirosis, hasta la que se compara con 2025
let mapaDist = null, distSel = null, DIST = [];
const mapas = {};
const $ = (s) => document.querySelector(s);
const N = Obs.fmtN, P = Obs.fmtPct;

/* ---------- Esqueletos de carga ----------
   <body class="cargando"> (en el HTML) pinta los bloques grises; terminarCarga() los quita, con datos o con error.
   Si datos.json no responde en LIMITE_CARGA ms, se avisa en vez de dejar el esqueleto pulsando para siempre. */
const LIMITE_CARGA = 30000;
let tardo = false;
function terminarCarga(ok) {
  clearTimeout(terminarCarga.espera);
  document.body.classList.remove("cargando");
  document.querySelector("main")?.removeAttribute("aria-busy");
  const aviso = document.getElementById("estado-carga");
  if (aviso) aviso.textContent = ok ? "Datos del tablero cargados." : "";
  if (ok) document.querySelectorAll("#ola-play, #ola-rango").forEach((e) => { e.disabled = false; });
  if (ok && tardo) document.getElementById("error-carga")?.remove();
}
{
  const mostrarError = Obs.mostrarError;      // un error de carga también apaga el esqueleto (el mensaje queda visible)
  Obs.mostrarError = (mensaje) => { terminarCarga(false); mostrarError(mensaje); };
  terminarCarga.espera = setTimeout(() => { tardo = true; Obs.mostrarError("la carga tarda más de lo normal. Recarga la página en un momento."); }, LIMITE_CARGA);
}

// datos.json se pide ya, en paralelo con las fuentes que Obs.iniciar espera antes de llamar a arrancar (mismo fetch y errores que Obs.cargarJSON)
const datosPronto = Obs.cargarJSON("datos.json");
datosPronto.catch(() => {});      // el error se maneja al esperarla en arrancar()

/* ---------- Lectura de los datos ---------- */
const suma = (a) => a.reduce((s, x) => s + x, 0);
const esNac = (r) => r === NACIONAL;
const val = (arr, r) => (esNac(r) ? suma(arr) : arr[REG.indexOf(r)]);                  // arreglo por región
const serie = (obj, r) => (esNac(r) ? obj[REG[0]].map((_, i) => suma(REG.map((x) => obj[x][i] ?? 0))) : obj[r]);  // { región: [semanas] }
const hasta = (a, n) => suma(a.slice(0, n));
const ult4 = (a, n) => suma(a.slice(n - 4, n));
const pob = (r, a = 2026) => val(D.poblacion[a], r);                                   // población estimada del Minsa (REUNIS) de ese año
const tasa = (n, r, por, a = 2026) => (n / pob(r, a)) * por;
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
  return { s, total: suma(s), muertes: val(D.dengue.muertes, r), invest: val(D.dengue.investigacion, r), alaSE: hasta(s, SC), previo: hasta(serie(D.dengue.curvas[2025], r), SC), ult: ult4(s, SC), antes: ult4(s, SC - 4),
    alaSP: hasta(s, SP), previoSP: hasta(serie(D.dengue.curvas[2025], r), SP), ultSP: ult4(s, SP) };
};
const eda = (r) => {
  const s = esNac(r) ? D.eda.nacional[2026] : D.eda.s2026[r], p = esNac(r) ? D.eda.nacional[2025] : D.eda.s2025[r];
  return { s, p, total: suma(s), previo: hasta(p, D.eda.semana), ult: ult4(s, D.eda.semana) };
};
// total: al corte (con la última semana, incompleta). alaSE y previo: 2026 y 2025 hasta la misma semana (SL), para comparar.
const lepto = (r) => {
  const s = esNac(r) ? D.lepto.nacional[2026] : D.lepto.semanal[r];
  return { s, total: val(D.lepto.casos, r), alaSE: hasta(s, SL), previo: val(D.lepto.previo, r), conf: val(D.lepto.confirmados, r), muertes: val(D.lepto.muertes, r),
    tasa: esNac(r) ? D.lepto.nac.incidencia : D.lepto.incidencia[REG.indexOf(r)] };
};
const libres = (tipo, r) => (val(D.camas[tipo], r) ? val(D.camas[`${tipo}_libres`], r) / val(D.camas[tipo], r) : null);
// Regiones que no figuran en el reporte de camas de ese día (lista: "sin_dengue" o "sin_libres"): falta el dato, no son cero camas
const sinCamas = (lista, r) => D.camas[lista].includes(r);
const enumerar = (f) => (f.length > 1 ? `${f.slice(0, -1).join(", ")} y ${f.at(-1)}` : f.join(""));
const faltanCamas = (lista) => enumerar(D.camas[lista].map((x) => NOMBRE.get(x)));
// Regiones que reportaron menos de la mitad de sus camas habituales ese día: { región: [camas de ese día, camas habituales] }
const parcial = (r) => (D.camas.parciales || {})[r];
const avisoParcial = () => { const p = Object.keys(D.camas.parciales || {}); return p.length ? `El reporte de camas del ${fecha(D.camas.corte_libres)} parece incompleto en ${enumerar(p.map(lugar))}: figura menos de la mitad de las camas habituales.` : ""; };
const vacuna = (r, d = "dosis1") => (val(D.vacunas.meta, r) ? val(D.vacunas[d], r) / val(D.vacunas.meta, r) : null);

/* ---------- Indicadores de la matriz (inverso: menos es más grave) ---------- */
const armarIndicadores = () => [
  { id: "dengue", corto: "Casos de dengue, 4 semanas, por 100 mil", color: COLOR.dengue, f: (r) => tasa(dengue(r).ultSP, r, 1e5), fmt: (v) => N(v, 1) },
  { id: "muertes", corto: "Muertes por dengue confirmadas", color: COLOR.dengue, f: (r) => dengue(r).muertes, fmt: (v) => N(v) },
  { id: "lepto", corto: "Leptospi­rosis, 2026, por 100 mil", color: COLOR.lepto, f: (r) => lepto(r).tasa, fmt: (v) => N(v, 1) },
  { id: "eda", corto: "EDA, 4 semanas, por mil", color: COLOR.eda, f: (r) => tasa(eda(r).ult, r, 1e3), fmt: (v) => N(v, 1) },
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
   series: [{ nombre, valores, color, fuerte, pos }]; completa: hasta qué semana es completa la serie fuerte; las siguientes van punteadas;
   rotular: cada serie lleva su nombre en su pico (pos: dónde va el rótulo).
   acumulado: las series solo suben; el nombre va al final de cada una y los que se encimarían se separan.
   Con replaceMerge y un id por serie, al cambiar de región las líneas se transforman en vez de redibujarse. */
function semanas(id, series, { desde = 1, completa = null, cero = true, rotular = false, acumulado = false } = {}) {
  const t = Obs.tema(), el = document.getElementById(id), g = Obs.grafico(id);
  const largo = Math.max(...series.map((s) => s.valores.length));
  const eje = Array.from({ length: largo }, (_, i) => i + desde);
  const txt = { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave };
  const lista = [], fmt = (v) => N(v, acumulado ? 1 : 0), corrido = new Map();
  if (acumulado) {
    const tope = Math.max(...series.map((s) => s.valores.at(-1))) || 1, alto = el.clientHeight - 130;
    let y = Infinity;
    for (const s of series.filter((s) => !s.fuerte).sort((a, b) => b.valores.at(-1) - a.valores.at(-1))) {
      const real = (s.valores.at(-1) / tope) * alto;
      y = Math.min(real, y - 17);
      corrido.set(s, real - y);
    }
    // si los últimos quedaron bajo el eje, se sube todo el grupo que se apiló
    let piso = -4;
    for (const s of [...corrido.keys()].reverse()) {
      const real = (s.valores.at(-1) / tope) * alto, final = Math.max(real - corrido.get(s), piso);
      corrido.set(s, real - final);
      piso = final + 17;
    }
  }
  for (const s of series) {
    const corta = s.fuerte && completa != null && completa < s.valores.length, n = s.valores.length;
    const vc = s.fuerte && completa != null ? s.valores.slice(0, completa) : s.valores, pico = Math.max(...vc);
    const marca = rotular && pico > 0 ? { animation: false, silent: true, symbol: "circle", symbolSize: s.fuerte ? 9 : 7, itemStyle: { color: s.color, borderColor: "#fff", borderWidth: 1.5 },
      label: { show: true, position: s.pos ?? "top", distance: 6, formatter: s.nombre, fontFamily: t.fuente, fontSize: 14, fontWeight: 700, color: t.texto, textBorderColor: "#fff", textBorderWidth: 4, offset: [0, corrido.get(s) ?? 0] },
      data: [{ coord: [acumulado ? n - 1 : vc.indexOf(pico), pico] }] } : undefined;
    const base = { type: "line", symbol: "circle", symbolSize: s.fuerte ? 6 : 5, showSymbol: false, itemStyle: { color: s.color }, z: s.fuerte ? 5 : 2, emphasis: { focus: "series" } };
    lista.push({ ...base, id: `s-${s.nombre}`, name: s.nombre, data: corta ? s.valores.slice(0, completa) : s.valores, lineStyle: { width: s.fuerte ? 3.5 : 1.5, color: s.color }, markPoint: marca });
    if (corta) lista.push({ ...base, id: `s-${s.nombre}-inc`, name: `${s.nombre} (incompleta)`, data: s.valores.map((v, i) => (i >= completa - 1 ? v : null)), lineStyle: { width: 2.5, color: s.color, type: [3, 4] } });
  }
  g.resize();
  g.setOption({
    textStyle: { fontFamily: t.fuente }, animationDurationUpdate: 450,
    legend: { show: series.length > 1, top: 0, left: 0, data: series.map((s) => s.nombre), icon: "rect", itemWidth: 16, itemHeight: 4, itemGap: 18, textStyle: txt },
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", formatter: (ps) => `<strong>Semana ${ps[0].name}</strong>` + ps
      .filter((p) => p.value != null && !(p.seriesName.endsWith("(incompleta)") && p.dataIndex < completa))
      .map((p) => `<br>${p.marker}${p.seriesName}: <strong>${fmt(p.value)}</strong>`).join("") },
    grid: { left: 62, right: acumulado ? 54 : rotular ? 28 : 16, top: series.length > 1 ? (el.clientWidth < 560 ? 64 : 44) : 24, bottom: 52 },
    xAxis: { type: "category", data: eje, boundaryGap: false, name: "Semana epidemiológica", nameLocation: "middle", nameGap: 32, nameTextStyle: txt, axisTick: { show: false }, axisLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, hideOverlap: true, interval: (i) => largo < 25 || eje[i] === 1 || eje[i] % (el.clientWidth < 560 ? 8 : 4) === 0 } },
    yAxis: { type: "value", scale: !cero, minInterval: acumulado ? 0 : 1, splitLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, formatter: (v) => N(v, acumulado && v % 1 ? 1 : 0) } },
    series: lista,
  }, { replaceMerge: ["series"] });
  // Rótulos de pico que chocan (a menos de ~30 px en vertical y ~48 en horizontal): se quita el del año menos reciente, que la leyenda ya identifica
  if (rotular && !acumulado && el.clientWidth) {
    const ctx = medidor(); ctx.font = `700 14px ${t.fuente}`;
    const puestos = [], quitar = [];
    for (const s of [...series].filter((x) => Math.max(...x.valores) > 0).sort((a, b) => +b.nombre - +a.nombre)) {
      const vc = s.fuerte && completa != null ? s.valores.slice(0, completa) : s.valores, i = vc.indexOf(Math.max(...vc)), [px, py] = g.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [i, Math.max(...vc)]), w = ctx.measureText(s.nombre).width;
      const pos = s.pos ?? "top", c = { top: [px, py - 20], bottom: [px, py + 20], left: [px - 6 - w / 2, py], right: [px + 6 + w / 2, py] }[pos] ?? [px, py - 20];
      if (puestos.some((q) => Math.abs(q[0] - c[0]) < 48 && Math.abs(q[1] - c[1]) < 30)) quitar.push(s); else puestos.push(c);
    }
    if (quitar.length) g.setOption({ series: quitar.map((s) => ({ id: `s-${s.nombre}`, markPoint: { data: [{ symbolSize: 0, label: { show: false } }] } })) });
  }
}

/* ---------- De corrido: una barra por semana ----------
   puntos: [{ a: año, sem: semana, v: valor }] en orden; o.completa: las barras de 2026 posteriores a esa semana van en un tono más claro.
   Con un solo año (leptospirosis por región) el eje muestra la semana; con varios, el año en su mitad y un separador entre años. */
const mezcla = (hex, p) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * p + 255 * (1 - p)).toString(16).padStart(2, "0")).join("");
function barrasSemana(id, puntos, o) {
  const t = Obs.tema(), el = document.getElementById(id), g = Obs.grafico(id), angosto = el.clientWidth < 560;
  const txt = { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave };
  const n = puntos.length, tope = Math.max(...puntos.map((p) => p.v)), unAnio = puntos.every((p) => p.a === puntos[0].a);
  const inc = (i) => o.completa != null && puntos[i].a === 2026 && puntos[i].sem > o.completa;      // barra de una semana incompleta
  // Se rotula el pico de los años con olas visibles; en celular, solo el mayor y el de 2026
  const anios = [...new Set(puntos.map((p) => p.a))];
  const maxLocal = (i) => puntos.slice(Math.max(0, i - 8), i + 9).every((p) => p.v <= puntos[i].v);   // máximo en ±8 semanas de toda la serie
  const picos = new Set(anios.map((a) => puntos.reduce((m, p, i) => (p.a === a && !inc(i) && (m < 0 || p.v > puntos[m].v) ? i : m), -1))
    .filter((i) => i >= 0 && puntos[i].v > 0 && maxLocal(i) && (puntos[i].v === tope || puntos[i].a === 2026 || (!angosto && !unAnio && puntos[i].v > tope * 0.12))));
  const datos = puntos.map((p, i) => {
    if (picos.has(i)) return { value: p.v, label: { show: true, position: "top", distance: 4, offset: [i > n - 12 && !unAnio ? -12 : 0, 0], formatter: N(p.v), fontFamily: t.fuente, fontSize: 14, fontWeight: 700, color: t.texto, textBorderColor: "#fff", textBorderWidth: 4 } };
    if (inc(i)) return { value: p.v, itemStyle: { color: mezcla(o.color, 0.5) } };
    return p.v;
  });
  g.resize();
  g.setOption({
    textStyle: { fontFamily: t.fuente }, animationDurationUpdate: 450,
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(4,35,85,.10)" } },
      formatter: (ps) => { const i = ps[0].dataIndex, p = puntos[i]; return `<strong>Semana ${p.sem} de ${p.a}</strong><br>${casos(p.v, ...o.un)}${inc(i) ? " (incompleta)" : ""}`; } },
    grid: { left: 62, right: 28, top: 34, bottom: unAnio ? 52 : 40 },
    xAxis: { type: "category", data: puntos.map((p) => `${p.a}-${p.sem}`), boundaryGap: true, axisLine: { lineStyle: { color: t.linea } }, axisTick: { show: false },
      name: unAnio ? `Semana epidemiológica de ${puntos[0].a}` : "", nameLocation: "middle", nameGap: 32, nameTextStyle: txt,
      splitLine: { show: !unAnio, interval: (i) => i > 0 && puntos[i].sem === 1, lineStyle: { color: t.linea } },
      axisLabel: { ...txt, hideOverlap: true, interval: (i) => (unAnio ? puntos[i].sem % (angosto ? 4 : 2) === 0 : puntos[i].sem === 26), formatter: (v) => (unAnio ? v.split("-")[1] : v.slice(0, 4)) } },
    yAxis: { type: "value", minInterval: 1, max: tope ? null : 4, splitLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, formatter: (v) => N(v) } },
    series: [{ id: "barras", type: "bar", barCategoryGap: unAnio ? "30%" : "8%", itemStyle: { color: o.color }, emphasis: { itemStyle: { color: o.oscuro } }, data: datos }],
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
function spark(valores, color, completa = valores.length) {      // después de «completa», línea punteada
  const n = valores.length, mx = Math.max(...valores, 1);
  const pts = valores.map((v, i) => [(i / Math.max(1, n - 1)) * 240, 44 - (v / mx) * 40]);
  const puntos = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`), linea = puntos.join(" ");
  const trazo = (a, b, extra) => `<polyline points="${puntos.slice(a, b).join(" ")}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"${extra}/>`;
  return mini(`<polygon points="0,48 ${linea} 240,48" fill="${color}" opacity="0.16"/>${trazo(0, completa, "")}${completa < n ? trazo(completa - 1, n, ' stroke-dasharray="3 3"') : ""}`);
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
    // Si ya cayó a menos de la mitad del pico, sumar cuatro semanas diría «subieron» cuando la curva baja
    if (fin < pico / 2 && sp >= SC - 6) t = `Los casos de dengue${en} bajan desde la semana ${sp}`;
    else if (v != null && v >= 0.1) t = `En las últimas cuatro semanas, los casos de dengue${en} subieron ${N(v * 100)} %`;
    else if (v != null && v <= -0.1) t = `En las últimas cuatro semanas, los casos de dengue${en} bajaron ${N(-v * 100)} %`;
    else t = `Los casos de dengue${en} se mantienen en un nivel parecido al de hace cuatro semanas`;
  }
  const a = olaApoyo(s, pico, sp, fin);
  return { t, a };
}
// La última semana terminada (SP) puede tener el conteo incompleto: se muestra, pero el titular compara hasta la última completa (SC)
function olaApoyo(s, pico, sp, fin) {
  const ult = s[SP - 1], mas = SP > SC && ult > pico;
  const alta = mas ? `La semana ${SP} ya es la más alta de 2026, con ${casos(ult, "caso", "casos")}, y su conteo está incompleto: todavía puede subir.`
    : (sp === SC ? `La semana ${SC} es la más alta de 2026, con ${casos(pico, "caso", "casos")}.` : `La semana ${sp} fue la más alta de 2026, con ${casos(pico, "caso", "casos")}; la ${SC} tuvo ${N(fin)}.`);
  if (SP === SC) return `${alta} La ${SC} todavía puede subir por notificaciones atrasadas.`;
  return `${alta}${mas ? "" : ` La ${SP} lleva ${casos(ult, "caso", "casos")}, pero su conteo está incompleto (línea punteada) y todavía puede subir.`} Por eso, la comparación llega hasta la ${SC}.`;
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
  const t = Obs.tema(), g = Obs.grafico("g-ola"), r = estado.region, s = serie(D.dengue.casos, r).slice(0, SP), el = $("#g-ola");
  const txt = { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave };
  el.setAttribute("aria-label", "Casos de dengue por semana en 2026, con la semana elegida marcada");
  const degradado = new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: "rgba(226,40,77,0.55)" }, { offset: 1, color: "rgba(226,40,77,0.04)" }]);
  const sinCasos = !suma(s);
  const series = [
    { id: "ola-2026", type: "line", data: s.slice(0, SC), symbol: "none", z: 3, lineStyle: { width: 3.5, color: COLOR.dengue }, itemStyle: { color: COLOR.dengue }, areaStyle: { color: degradado }, ...olaMarca() },
    { id: "ola-2026-inc", type: "line", data: s.map((v, i) => (i >= SC - 1 && SP > SC ? v : null)), symbol: "none", z: 3, silent: true, lineStyle: { width: 3, color: COLOR.dengue, type: [3, 4] } },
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
      return Math.max(1, Math.min(SP, Math.round(g.convertFromPixel({ gridIndex: 0 }, p)[0]) + 1));
    };
    zr.on("mousemove", (e) => { const w = desde(e); if (w && w !== ola.sem) { olaPausar(); olaIr(w); } });
    zr.on("click", (e) => { const w = desde(e); if (w) { olaPausar(); olaIr(w); } });
    el.style.cursor = "pointer";
  }
}
function olaMapa(forzar = false) {
  const w = ola.sem, m = mapa("mapa-ola");
  const valores = enPoligonos((x) => (D.dengue.casos[x][w - 1] / pob(x)) * 1e5);
  const o = { valores, color: (v) => Obs.colorContinuo(v, ola.rango, ESCALA.dengue), texto: (v) => `${N(v, 1)} casos por 100 mil`, elegida: elegidaMapa() };
  if (!forzar && m._elegidaPintada === o.elegida) m.repintar(o); else m.pintar(o);
}
// Pasa a la semana w: solo repinta colores y mueve la marca
function olaIr(w, { mapaTambien = true } = {}) {
  ola.sem = w;
  const v = olaCasos(w), rg = $("#ola-rango");
  $("#ola-sem").textContent = w;
  $("#ola-casos").textContent = N(v);
  $("#ola-casos-et").textContent = w > SC ? "Casos hasta ahora, incompleto" : "Casos en esa semana";
  rg.value = w;
  rg.style.setProperty("--p", `${((w - 1) / (SP - 1)) * 100}%`);
  rg.setAttribute("aria-valuetext", `Semana ${w}, ${casos(v, "caso", "casos")}${w > SC ? ", conteo incompleto" : ""}`);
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
  if (ola.sem >= SP) olaIr(1);
  const b = $("#ola-play");
  b.setAttribute("aria-pressed", "true");
  b.classList.add("activo");
  $("#ola-play-t").textContent = "Pausar";
  ola.timer = setInterval(() => { if (ola.sem >= SP) olaPausar(); else olaIr(ola.sem + 1); }, 380);
}

/* ---------- Fichas de los seis temas ---------- */
function fichas(r, d, l, e, v) {
  const cam = val(D.camas.dengue.total, r), uci = val(D.camas.dengue.uci, r);
  const mTot = suma(D.dengue.muertes), mTop = D.dengue.muertes.indexOf(Math.max(...D.dengue.muertes));
  const fichaMuertes = esNac(r)
    ? { pie: `${NOMBRE.get(REG[mTop])} concentra ${N(D.dengue.muertes[mTop])}.`, graf: barraSimple(D.dengue.muertes[mTop] / mTot, COLOR.dengue) }
    : { pie: `${N(d.muertes)} de ${N(mTot)} en todo el país.`, graf: barraSimple(d.muertes / mTot, COLOR.dengue) };
  const lista = [
    { modulo: "dengue", c: COLOR.dengue, et: "Casos de dengue", valor: N(d.total), nota: `A la semana ${SP}${SP > SC ? " (incompleta)" : ""}, ${cambio(d.alaSP, d.previoSP)}.`, graf: spark(d.s.slice(0, SP), COLOR.dengue, SC) },
    { modulo: "dengue", c: COLOR.dengue, et: "Muertes por dengue", valor: N(d.muertes), nota: "Solo confirmadas.", pie: fichaMuertes.pie, graf: fichaMuertes.graf },
    sinCamas("sin_dengue", r) ? { modulo: "hospitales", c: COLOR.azul, et: "Camas ocupadas por dengue", valor: "Sin dato", nota: `La región no figura en el reporte del ${fecha(D.camas.corte)}.`, graf: "" } :
    { modulo: "hospitales", c: COLOR.azul, et: "Camas ocupadas por dengue", valor: N(cam), nota: `${fecha(D.camas.corte)}; ${N(uci)} en UCI.${esNac(r) && D.camas.sin_dengue.length ? ` Sin datos de ${faltanCamas("sin_dengue")}.` : ""}`,
      pie: esNac(r) ? "Máximo de cada mes de 2026." : `${N(uci)} de ${N(cam)} son UCI.`, graf: esNac(r) ? barrasMes(D.camas.picos, COLOR.azul) : barraSimple(cam ? uci / cam : 0, COLOR.azul) },
    { modulo: "lepto", c: COLOR.lepto, et: "Leptospirosis", valor: N(l.total), nota: `A la semana ${SL}, ${cambio(l.alaSE, l.previo)}.`, graf: spark(l.s.slice(0, D.lepto.terminada), COLOR.lepto, D.lepto.completa) },
    { modulo: "eda", c: COLOR.eda, et: "Casos de EDA", valor: N(e.total), nota: `A la semana ${D.eda.semana}: ${cambio(e.total, e.previo)}.`, graf: spark(e.s, COLOR.eda) },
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
    ola.sem = SP;
    const rg = $("#ola-rango");
    rg.max = SP;
    $("#ola-lim-fin").textContent = `Semana ${SP}`;
    // rango fijo para todas las semanas y todas las regiones
    const todos = REG.flatMap((x) => D.dengue.casos[x].slice(0, SP).map((c) => (c / pob(x)) * 1e5));
    ola.rango = Obs.rango([0, Math.max(...todos)], { log: true });
    rg.oninput = () => { olaPausar(); olaIr(+rg.value); };
    $("#ola-play").onclick = olaJugar;
  }
  $("#p-matriz").textContent = `Las cuatro semanas de dengue son de la ${SP - 3} a la ${SP}${SP > SC ? ", con la última incompleta" : ""}; las de EDA, de la ${D.eda.semana - 3} a la ${D.eda.semana}. ${avisoParcial()}`;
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
      alElegirDistrito: (u) => { distSel = u || null; marcarFila(true); },
      // La tabla de distritos espera con el mapa mientras baja el archivo de la región (solo si tarda)
      alCargar: (cargando) => { const g = $(".dist-grid"); g.classList.toggle("cargando-dist", cargando); g.setAttribute("aria-busy", cargando); } });
  }
  tablaDistritos(r);
  if (mapaDist) {
    Promise.resolve(mapaDist.mostrar(esNac(r) ? null : r)).then(() => mapaDist.enfocar(distSel));
    requestAnimationFrame(() => mapaDist.redimensionar());
  }

  curva("dengue");

  // Muertes confirmadas por región
  etapas("dengue", etapasDengue(r));
  // En escritorio, las filas se reparten para igualar la altura de la tarjeta vecina (en celular, nada cambia)
  const tj = $("#t-edad-dengue"), gr = tj.parentElement, gm = $("#g-dengue-muertes"), tm = gm.closest(".tarjeta");
  let alto = null;
  if (innerWidth > 900) {
    gr.style.alignItems = "start";
    alto = tj.offsetHeight - (gm.getBoundingClientRect().top - tm.getBoundingClientRect().top) - 17;
    gr.style.alignItems = "";
  }
  Obs.barras("g-dengue-muertes", marcar(REG.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: val(q.muertes, x) })), COLOR.dengue), { color: COLOR.dengue, alClic: elegir, nombre: "Muertes confirmadas", alto: alto > 300 ? alto : null });

  const anual = serie(q.anual, r);
  $("#p-dengue-anual").textContent = `2026 va hasta el ${fecha(q.corte)}.`;
  columnasAnio("g-dengue-anual", [...q.anios, 2026], [...anual, d.total], COLOR.dengue, "Casos");
}

/* ---------- Casos por semana: un solo componente para dengue, leptospirosis y EDA ----------
   Tres vistas que comparten las tres pestañas (estado.curva): un año sobre otro, de corrido (una barra por semana) y tasa acumulada.
   Cada tema declara: color, unidad, primer año de la vista de corrido, si la última semana es incompleta y de dónde salen sus datos.
   datos(r) devuelve { actual, anio(a), comparar: [{ a, color, pos }], corrido: [años], ultima, soloActual }. */
const edaAnio = (a, r) => (a === 2026 ? (esNac(r) ? D.eda.nacional[2026] : D.eda.s2026[r])
  : a === 2025 ? (esNac(r) ? D.eda.nacional[2025] : D.eda.s2025[r])
  : (esNac(r) && D.eda.nacional[a]) || (D.eda.curvas?.[a] ? serie(D.eda.curvas[a], r) : null));
// Aviso de semanas incompletas: una o varias, hasta la última con datos. forma: cómo se ve la parte incompleta; cola: lo que se añade sobre la última completa
// cola: null = no menciona la última completa; "" o un texto tras los dos puntos = sí
const incompletas = (d, forma, cola = "") => {
  const a = d.completa + 1, b = d.ultima;
  if (a > b) return cola == null ? "" : `La semana ${d.completa} todavía puede subir por notificaciones atrasadas${cola}.`;
  const lista = a === b ? `La semana ${a} está incompleta` : b === a + 1 ? `Las semanas ${a} y ${b} están incompletas` : `Las semanas ${a} a ${b} están incompletas`;
  return `${lista} (${forma}) y todavía ${a === b ? "puede" : "pueden"} subir.` + (cola != null ? ` La ${d.completa}, la última completa, también puede subir por notificaciones atrasadas${cola}.` : "");
};
const AVISO_POB = "Cada año usa la población estimada por el Minsa (REUNIS) para ese año.";
const CURVA = {
  dengue: {
    id: "g-dengue-semana", color: COLOR.dengue, escala: ESCALA.dengue, un: ["caso", "casos"], por: 1e5, ceroComparar: true,
    datos: (r) => ({ actual: serie(D.dengue.casos, r), anio: (a) => serie(D.dengue.curvas[a], r), ultima: D.dengue.semana, completa: D.dengue.completa,
      comparar: [2017, 2023, 2024, 2025].map((a) => ({ a, color: ANIO[a], pos: { 2023: "right", 2024: "left" }[a] ?? "top" })),
      corrido: Object.keys(D.dengue.curvas).map(Number).filter((a) => a >= CORRIDO) }),
    textos: (d, r) => ({
      comparar: ["Casos de dengue por semana", "2026 frente a 2017 (Niño costero) y los tres últimos años. Semanas epidemiológicas.",
        incompletas(d, "línea punteada", ": la baja final no indica que la ola esté cediendo")],
      corrido: [`Casos de dengue por semana desde ${CORRIDO}`, "Todas las semanas seguidas, una después de otra. Los números marcan el pico de los años con más casos.",
        incompletas(d, "barra clara", "")],
      acumulada: ["Tasa acumulada de dengue", "Casos por 100 mil habitantes, sumados desde la semana 1 de cada año.",
        `${incompletas(d, "línea punteada", null)} ${AVISO_POB}`],
    }),
  },
  lepto: {
    id: "g-lepto-semana", color: COLOR.lepto, escala: ESCALA.lepto, un: ["caso", "casos"], por: 1e5, ceroComparar: true,
    datos: (r) => {
      const q = D.lepto, nac = esNac(r);
      return { actual: nac ? q.nacional[2026] : q.semanal[r], anio: (a) => q.nacional[a], ultima: q.semana, completa: q.completa, soloActual: !nac,
        comparar: [[2023, "bottom", ANIO[2023]], [2024, "bottom", ANIO[2017]], [2025, "top", ANIO[2025]]].map(([a, pos, color]) => ({ a, color, pos })),
        corrido: Object.keys(q.nacional).map(Number).filter((a) => a >= 2022 && a < 2026) };
    },
    textos: (d, r) => ({
      region: [`Casos de leptospirosis por semana en ${lugar(r)}, 2026`, "Confirmados y probables. Por región, el Minsa publica los casos por semana solo de 2026.",
        incompletas(d, "barra clara", "")],
      comparar: ["Casos de leptospirosis por semana", "2026 frente a 2023, 2024 y 2025. Confirmados y probables. Semanas epidemiológicas.",
        incompletas(d, "línea punteada", "")],
      corrido: ["Casos de leptospirosis por semana desde 2022", "Todas las semanas seguidas, una después de otra. Confirmados y probables. Los números marcan el pico de los años con más casos.",
        incompletas(d, "barra clara", "")],
      acumulada: ["Tasa acumulada de leptospirosis", "Casos por 100 mil habitantes, sumados desde la semana 1 de cada año.",
        `${incompletas(d, "línea punteada", null)} ${AVISO_POB}`],
    }),
  },
  eda: {
    id: "g-eda-semana", color: COLOR.eda, escala: ESCALA.eda, un: ["caso de EDA", "casos de EDA"], por: 1e3, ceroComparar: false,
    datos: (r) => {
      const anios = [2021, 2022, 2023, 2024, 2025, 2026].filter((a) => edaAnio(a, r));
      return { actual: edaAnio(2026, r), anio: (a) => edaAnio(a, r), ultima: D.eda.semana,
        comparar: [[2023, "right", ANIO[2023]], [2024, "top", ANIO[2024]], [2025, "bottom", ANIO[2025]]].filter(([a]) => edaAnio(a, r)).map(([a, pos, color]) => ({ a, color, pos })),
        corrido: anios.filter((a) => a < 2026) };
    },
    textos: (d) => ({
      comparar: ["Casos de EDA por semana", "2026 frente a 2023, 2024 y 2025. Una persona puede tener más de un caso. El eje no empieza en cero.", `La semana ${d.ultima} todavía puede subir por notificaciones atrasadas.`],
      corrido: [`Casos de EDA por semana desde ${CORRIDO}`, "Todas las semanas seguidas, una después de otra. Una persona puede tener más de un caso. Los números marcan el pico de los años con más casos.", `La semana ${d.ultima} todavía puede subir por notificaciones atrasadas.`],
      acumulada: ["Tasa acumulada de EDA", "Casos de EDA por mil habitantes, sumados desde la semana 1 de cada año.", AVISO_POB],
    }),
  },
};
const curvaPrevia = {};
function curva(tema) {
  const c = CURVA[tema], r = estado.region, d = c.datos(r), el = $(`#${c.id}`);
  const v = d.soloActual ? "region" : estado.curva;
  document.querySelectorAll(`#c-curva-${tema} [data-curva]`).forEach((b) => b.setAttribute("aria-pressed", b.dataset.curva === estado.curva));
  if (tema === "lepto") $("#ctl-curva-lepto").hidden = !!d.soloActual;      // por región solo hay 2026: no hay vistas que elegir
  const [titulo, sub, aviso] = c.textos(d, r)[v];
  $(`#t-curva-${tema}`).textContent = titulo;
  $(`#sub-curva-${tema}`).textContent = sub;
  $(`#a-${tema}`).textContent = aviso;
  $(`#a-${tema}`).hidden = !aviso;
  el.setAttribute("aria-label", `${titulo}. ${v === "acumulada" ? "Líneas por año." : v === "comparar" ? "Una línea por año." : "Una barra por semana."}`);
  if (curvaPrevia[tema] !== v) {                         // cada vista tiene su propio eje: se limpia y entra con un fundido
    Obs.grafico(c.id).clear();
    if (curvaPrevia[tema]) { el.classList.remove("cambia"); void el.offsetWidth; el.classList.add("cambia"); }
  }
  curvaPrevia[tema] = v;
  const color = { color: c.color, oscuro: c.escala[3], un: c.un, completa: d.completa };
  if (v === "region") return barrasSemana(c.id, d.actual.map((x, i) => ({ a: 2026, sem: i + 1, v: x })), color);
  if (v === "corrido") {
    const puntos = [...d.corrido, 2026].flatMap((a) => (a === 2026 ? d.actual : d.anio(a)).map((x, i) => ({ a, sem: i + 1, v: x })));
    return barrasSemana(c.id, puntos, color);
  }
  const acumular = (s, a) => { let t = 0; return s.map((x) => tasa((t += x), r, c.por, a)); };      // cada año con su población
  const f = v === "acumulada" ? acumular : (s) => s;
  semanas(c.id, [
    { nombre: "2026", valores: f(d.actual, 2026), color: c.color, fuerte: true, pos: v === "acumulada" ? "top" : "left" },
    ...d.comparar.map((x) => ({ nombre: String(x.a), valores: f(d.anio(x.a), x.a), color: x.color, pos: v === "acumulada" ? "right" : x.pos })),
  ], { completa: d.completa, rotular: true, acumulado: v === "acumulada", cero: v === "acumulada" || c.ceroComparar });
}

/* ---------- Etapa de vida: el mismo componente para dengue, leptospirosis y EDA ----------
   Dos formas (estado.edad): «Porcentaje» (barras apiladas al 100 %, una fila por población, más un segundo gráfico que responde
   qué etapa pesa más) y «Cantidad» (barras con los números). Cada pestaña arma sus datos (etapasDengue, etapasLepto, etapasEda)
   y etapas() los dibuja. c = { etapas, colores, filas, lectura, vacio, pocos, subP, subC, nota, segundo, cantidad }. */
const ETAPA_FRASE = ["los niños", "los adolescentes", "las personas de 18 a 29 años", "las personas de 30 a 59 años", "las personas de 60 años a más"];
const NAVY = "#042354";
const luminancia = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
const contraste = (a, b) => { const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// Tinta del número dentro de un segmento: navy sobre los tonos claros, blanca sobre los oscuros (la de mayor contraste)
const tintaSobre = (h) => (contraste(h, NAVY) >= contraste(h, "#ffffff") ? NAVY : "#ffffff");
// Tonos de las etapas: la escala del tema (en leptospirosis, el segundo tono se aclara un poco para que el número navy llegue a 4,5 de contraste)
const tonosEdad = (tema, n) => (n === 2 ? [ESCALA[tema][0], ESCALA[tema][3]] : tema === "lepto" ? ESCALA.lepto.map((h, i) => (i === 1 ? "#aa7ede" : h)) : ESCALA[tema]);
const medidor = () => (Obs.__medidor ??= document.createElement("canvas").getContext("2d"));
const sumaCol = (obj, k) => suma(REG.map((x) => obj[x][k]));
const pct = (v, total) => (total ? (v / total) * 100 : 0);

function apiladas(id, c, resumen) {
  const t = Obs.tema(), el = document.getElementById(id), g = Obs.grafico(id), ancho = el.clientWidth;
  if (!ancho) return;
  // En celular el nombre de cada fila va encima de su barra y la barra usa todo el ancho
  const arriba = ancho < 480, izq = arriba ? 0 : Math.min(200, Math.round(ancho * 0.34)), der = 6, trazo = ancho - izq - der, ctx = medidor(), banda = arriba ? 74 : 58;
  el.style.height = `${c.filas.length * banda + 12}px`;
  g.resize();
  ctx.font = `700 14px ${t.fuente}`;
  // Se rotula con un decimal; si no cabe, con el entero; si tampoco, sin rótulo
  const rotulo = (p) => [`${N(p, 1)} %`, `${N(p, 0)} %`].find((x) => p > 0 && (p / 100) * trazo >= ctx.measureText(x).width + 8) ?? null;
  const series = c.etapas.map((nombre, i) => ({
    id: `e-${i}`, name: nombre, type: "bar", stack: "total", barWidth: arriba ? 30 : 34, itemStyle: { color: c.colores[i], borderColor: "#fff", borderWidth: 2 },
    emphasis: { focus: "none", itemStyle: { borderColor: "#fff", borderWidth: 2, shadowBlur: 8, shadowColor: "rgba(4,35,85,.45)" } },
    label: { show: true, position: "inside", fontFamily: t.fuente, fontSize: 14, fontWeight: 700, color: tintaSobre(c.colores[i]) },
    data: c.filas.map((f) => { const p = pct(f.v[i], suma(f.v)), r = rotulo(p); return { value: p, label: { show: r != null, formatter: r ?? "" } }; }),
  }));
  const nombres = arriba ? c.filas.map((f, k) => ({ id: `n-${k}`, type: "text", left: 0, top: 4 + k * banda + 2, style: { text: f.nombre, font: `600 14px ${t.fuente}`, fill: t.texto, textVerticalAlign: "top" } })) : [];
  g.setOption({
    textStyle: { fontFamily: t.fuente }, animationDurationUpdate: 450,
    tooltip: { ...Obs.tooltipBase(), trigger: "item", formatter: (p) => { const f = c.filas[p.dataIndex], n = f.v[p.seriesIndex];
      return `<strong>${Obs.escapar(f.nombre)}</strong><br>${p.marker}${Obs.escapar(c.etapas[p.seriesIndex])}: <strong>${N(p.value, 1)} %</strong><br>${N(n)} ${c.unidad}`; } },
    grid: { left: izq, right: der, top: 4, bottom: 4 },
    xAxis: { type: "value", min: 0, max: 100, show: false },
    yAxis: { type: "category", inverse: true, data: c.filas.map((f) => f.nombre), axisTick: { show: false }, axisLine: { show: false },
      axisLabel: { show: !arriba, fontFamily: t.fuente, fontSize: 14, fontWeight: 600, color: t.texto, width: izq - 12, overflow: "break", lineHeight: 18, interval: 0 } },
    graphic: { elements: nombres },
    series,
  }, { replaceMerge: ["series", "graphic"] });
  el.setAttribute("aria-label", resumen);
}

function etapas(p, c) {
  const modo = c.pocos ? "cantidad" : estado.edad;           // con muy pocos casos no se comparan porcentajes
  const con = { pct: modo === "porcentaje" && !c.vacio, can: modo === "cantidad" && !c.vacio };
  const dos = !!(con.pct && c.segundo);
  document.querySelectorAll(`#c-edad-${p} [data-edad]`).forEach((b) => {
    b.setAttribute("aria-pressed", b.dataset.edad === modo);
    if (b.dataset.edad === "porcentaje") { b.disabled = !!c.pocos; b.title = c.pocos ? "Con tan pocos casos, los porcentajes no son comparables" : ""; }
  });
  $(`#sub-${p}-edad`).textContent = modo === "porcentaje" ? c.subP : c.subC;
  $(`#lec-${p}-edad`).innerHTML = c.lectura;
  card(p).querySelector(".controles").hidden = !!c.vacio;
  $(`#p-${p}-edad`).textContent = c.nota ?? "";
  const bloques = [[`#b-pct-${p}`, con.pct], [`#b-can-${p}`, con.can], [`#b-2-${p}`, dos]];
  const previo = card(p).dataset.modo;
  for (const [sel, ver] of bloques) { const b = $(sel); if (b.hidden === ver) { b.hidden = !ver; if (ver && previo) { b.classList.remove("cambia"); void b.offsetWidth; b.classList.add("cambia"); } } }
  card(p).dataset.modo = modo;
  card(p).classList.toggle("con-dos", dos);
  if (con.pct) {
    $(`#ley-${p}-edad`).innerHTML = c.etapas.map((e, i) => `<span><i style="background:${c.colores[i]}"></i>${Obs.escapar(e)}</span>`).join("");
    const resumen = `${c.titulo}, en porcentaje. ` + c.filas.map((f) => `${f.nombre}: ` + c.etapas.map((e, i) => `${e} ${N(pct(f.v[i], suma(f.v)), 1)} %`).join(", ")).join(". ") + ".";
    apiladas(`g-${p}-edad-p`, c, resumen);
  }
  if (dos) c.segundo();
  if (con.can) for (const k of c.cantidad) {
    const el = $(`#g-${p}-edad${k.sufijo}`), sub = $(`#s-${p}-edad${k.sufijo}`);
    sub.textContent = k.sub;
    el.hidden = sub.hidden = !k.items;
    if (k.items) { Obs.barras(el.id, k.items, { ordenar: false, color: c.color, nombre: k.nombre, alto: 200 }); el.setAttribute("aria-label", `${k.sub}, por etapa de vida`); }
  }
}
const card = (p) => $(`#t-edad-${p}`);

// Lectura: la etapa que más pesa en las muertes (nacional) o la que más se aparta del Perú (región), en puntos porcentuales
const lecNacional = (c, m, nombre) => {
  const tc = suma(c), tm = suma(m);
  if (!tm) return "";
  let k = 0, mejor = -Infinity;
  c.forEach((x, i) => { const d = pct(m[i], tm) - pct(x, tc); if (d > mejor) { mejor = d; k = i; } });
  return `${mayus(ETAPA_FRASE[k])} son el <strong>${N(pct(c[k], tc), 1)} %</strong> de los casos y el <strong>${N(pct(m[k], tm), 1)} %</strong> de las ${nombre}.`;
};
const lecRegion = (reg, peru, lug, que, frases = ETAPA_FRASE) => {
  const tr = suma(reg), tp = suma(peru);
  let k = 0, mejor = -1;
  reg.forEach((x, i) => { const d = Math.abs(pct(x, tr) - pct(peru[i], tp)); if (d > mejor) { mejor = d; k = i; } });
  return `En ${lug}, ${frases[k]} son el <strong>${N(pct(reg[k], tr), 1)} %</strong> de ${que}; en el Perú, el <strong>${N(pct(peru[k], tp), 1)} %</strong>.`;
};
const POCOS = 30;

// Segundo gráfico, región: % de la región en cada etapa (barra) frente al % del Perú (marca); cada fila dice ambos números
function frenteAlPeru(p, c, reg, peru, lug, color, unid) {
  $(`#s-${p}-edad-2`).textContent = `${c.grupo}, ${lug} frente al Perú`;
  $(`#ley-${p}-edad-2`).innerHTML = `<span><i style="background:${color}"></i>Barra: porcentaje de ${unid} de ${lug}</span><span><i class="marca" style="background:${NAVY}"></i>Marca: porcentaje en el Perú</span>`;
  const t = Obs.tema(), el = $(`#g-${p}-edad-2`), g = Obs.grafico(el.id), tr = suma(reg), tp = suma(peru), ancho = el.clientWidth;
  if (!ancho) return;
  const angosto = ancho < 480, izq = Math.min(ancho >= 700 ? 290 : 230, Math.round(ancho * (angosto ? 0.4 : 0.38)));
  const filas = c.etapas.map((e, i) => ({ e, v: pct(reg[i], tr), q: pct(peru[i], tp), color: c.colores[i] }));
  const ctx = medidor(); ctx.font = `700 14px ${t.fuente}`;
  const txt = (f) => [`${N(f.v, 1)} %`, angosto ? `(Perú ${N(f.q, 1)})` : `(Perú: ${N(f.q, 1)} %)`];
  const anchoRot = Math.max(...filas.map((f) => { const [a, b] = txt(f); return angosto ? Math.max(ctx.measureText(a).width, ctx.measureText(b).width) : ctx.measureText(`${a} ${b}`).width; })) + 14;
  const der = Math.round(anchoRot), tope = Math.max(...filas.flatMap((f) => [f.v, f.q])) * 1.02, trazo = Math.max(1, ancho - izq - der);
  el.style.height = `${Math.max(angosto ? 48 : 40, 0) * filas.length + 16}px`;
  g.resize();
  g.setOption({
    textStyle: { fontFamily: t.fuente }, animationDurationUpdate: 400,
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(4,35,85,.05)" } },
      formatter: (ps) => { const f = filas[ps[0].dataIndex]; return `<strong>${Obs.escapar(f.e)}</strong><br>${lug}: <strong>${N(f.v, 1)} %</strong><br>Perú: ${N(f.q, 1)} %`; } },
    grid: { left: izq, right: der, top: 4, bottom: 4 },
    xAxis: { type: "value", min: 0, max: tope, show: false },
    yAxis: { type: "category", data: filas.map((f) => f.e), inverse: true, axisTick: { show: false }, axisLine: { lineStyle: { color: t.linea } },
      axisLabel: { fontFamily: t.fuente, fontSize: 14, color: t.texto, width: izq - 10, overflow: "break", lineHeight: 18, interval: 0 } },
    series: [
      { type: "bar", barMaxWidth: 18, barCategoryGap: "36%",
        data: filas.map((f) => ({ value: f.v, itemStyle: { color: f.color, borderRadius: [0, 2, 2, 0] },
          // el rótulo va después de lo que llegue más lejos, la barra o la marca
          label: { offset: [Math.max(0, ((f.q - f.v) / tope) * trazo) + 4, 0] } })),
        label: { show: true, position: "right", distance: 6, align: "left", fontFamily: t.fuente, fontSize: 14, color: t.texto,
          formatter: (q) => { const [a, b] = txt(filas[q.dataIndex]); return `{b|${a}}${angosto ? "\n" : " "}{n|${b}}`; },
          rich: { b: { fontWeight: 700, fontSize: 14, color: t.texto, fontFamily: t.fuente, lineHeight: 18 }, n: { fontWeight: 400, fontSize: 14, color: t.texto, fontFamily: t.fuente, lineHeight: 18 } } } },
      { type: "scatter", symbol: "rect", symbolSize: [3, 22], z: 5, silent: true, itemStyle: { color: t.navy }, data: filas.map((f) => f.q) },
    ],
  }, true);
  el.setAttribute("aria-label", `${c.grupo}, ${lug} frente al Perú: porcentaje de ${unid} en cada etapa, con una marca en el porcentaje del Perú. ` + filas.map((f) => `${f.e}: ${N(f.v, 1)} %, Perú ${N(f.q, 1)} %`).join(". "));
}
// Segundo gráfico, nacional: muertes confirmadas por cada mil casos de cada etapa
function muertesPorMil(p, c, casosE, muertesE) {
  $(`#s-${p}-edad-2`).textContent = "Muertes confirmadas por cada mil casos";
  $(`#ley-${p}-edad-2`).innerHTML = `<span>Muertes confirmadas divididas entre los casos de cada etapa, por mil.</span>`;
  const el = $(`#g-${p}-edad-2`);
  Obs.barras(el.id, c.etapas.map((e, i) => ({ clave: e, etiqueta: e, valor: casosE[i] ? Math.max((muertesE[i] / casosE[i]) * 1e3, 1e-6) : null, color: c.colores[i] })),
    { ordenar: false, nombre: "Por cada mil casos", formato: (v) => N(v < 0.05 ? 0 : v, 1), detalle: (d) => { const i = c.etapas.indexOf(d.clave); return `${N(muertesE[i])} muertes confirmadas, ${N(casosE[i])} casos`; }, alto: 230 });
  el.setAttribute("aria-label", "Muertes confirmadas por cada mil casos, en cada etapa de vida");
}

function etapasDengue(r) {
  const q = D.dengue, er = q.edades_region, regional = !esNac(r), nombres = q.edades.map((x) => x[0]);
  const peru = regional ? nombres.map((_, i) => sumaCol(er.regiones, i)) : q.edades.map((x) => x[1]), reg = regional ? er.regiones[r] : peru, muertes = q.edades.map((x) => x[2]);
  const lug = NOMBRE.get(r), total = suma(reg), vacio = regional && !total;
  const c = { titulo: "Casos y muertes confirmadas por etapa de vida", grupo: "Cada etapa", etapas: nombres, colores: tonosEdad("dengue", 5), color: COLOR.dengue, unidad: "casos", vacio, pocos: regional && total > 0 && total < POCOS,
    filas: regional ? [{ nombre: `Casos en ${lug}`, v: reg }, { nombre: "Casos en el Perú", v: peru }, { nombre: "Muertes en el Perú", v: muertes }] : [{ nombre: "Casos", v: peru }, { nombre: "Muertes confirmadas", v: muertes }],
    subP: `Acumulado de 2026${regional ? `, casos a la semana ${er.semana}` : ""}. Cada fila suma 100 %.`, subC: "Acumulado de 2026. Cada gráfico tiene su propia escala.",
    nota: regional ? "Por edad, el Minsa publica las muertes confirmadas solo para todo el país." : "" };
  c.lectura = vacio ? `${lug} no tiene casos a la semana ${er.semana}.`
    : !regional ? lecNacional(peru, muertes, "muertes confirmadas")
    : c.pocos ? `${lug} tiene solo ${casos(total, "caso", "casos")} a la semana ${er.semana}: son pocos para comparar porcentajes, por eso se muestran las cantidades.`
    : lecRegion(reg, peru, lug, "los casos");
  c.segundo = !regional ? () => muertesPorMil("dengue", c, peru, muertes) : () => frenteAlPeru("dengue", c, reg, peru, lug, COLOR.dengue, "los casos");
  c.cantidad = [{ sufijo: "", sub: regional ? `Casos en ${lug}, a la semana ${er.semana}` : "Casos en el Perú", items: nombres.map((n, i) => ({ clave: n, etiqueta: n, valor: reg[i] })), nombre: "Casos" },
    { sufijo: "-m", sub: "Muertes confirmadas en el Perú", items: nombres.map((n, i) => ({ clave: n, etiqueta: n, valor: muertes[i] })), nombre: "Muertes confirmadas" }];
  return c;
}

function etapasLepto(r) {
  const ed = D.lepto.edades, nombres = ed.map((x) => x[0]), casosE = ed.map((x) => x[1]), muertes = ed.map((x) => x[2]), regional = !esNac(r), al = fecha(D.lepto.corte);
  const c = { titulo: "Casos y muertes confirmadas por etapa de vida", grupo: "Cada etapa", etapas: nombres, colores: tonosEdad("lepto", 5), color: COLOR.lepto, unidad: "casos", vacio: false, pocos: false,
    filas: [{ nombre: regional ? "Casos en el Perú" : "Casos", v: casosE }, { nombre: regional ? "Muertes en el Perú" : "Muertes confirmadas", v: muertes }],
    subP: `Perú, acumulado de 2026 al ${al}. Cada fila suma 100 %.`, subC: `Perú, acumulado de 2026 al ${al}. Cada gráfico tiene su propia escala.`,
    nota: regional ? `Por etapa de vida, el Minsa no publica la leptospirosis por región. Se muestran los datos de todo el Perú, no los de ${lugar(r)}.` : "Casos confirmados y probables; muertes solo confirmadas." };
  c.lectura = (regional ? `Por región no hay datos por etapa de vida; esto es el Perú. ` : "") + (lecNacional(casosE, muertes, "muertes confirmadas") || "Aún no hay muertes confirmadas por etapa de vida.");
  c.segundo = () => muertesPorMil("lepto", c, casosE, muertes);
  c.cantidad = [{ sufijo: "", sub: "Casos en el Perú", items: nombres.map((n, i) => ({ clave: n, etiqueta: n, valor: casosE[i] })), nombre: "Casos" },
    { sufijo: "-m", sub: "Muertes confirmadas en el Perú", items: nombres.map((n, i) => ({ clave: n, etiqueta: n, valor: muertes[i] })), nombre: "Muertes confirmadas" }];
  return c;
}

function etapasEda(r) {
  const ed = D.eda.edades, regional = !esNac(r), nombres = ed.grupos, peru = nombres.map((_, i) => sumaCol(ed.regiones, i)), reg = regional ? ed.regiones[r] : peru;
  const lug = NOMBRE.get(r), frases = ["los menores de 5 años", "las personas de 5 años a más"];
  const c = { titulo: "Casos de EDA por edad", grupo: "Cada grupo", etapas: nombres, colores: tonosEdad("eda", 2), color: COLOR.eda, unidad: "casos de EDA", vacio: !suma(reg), pocos: regional && suma(reg) > 0 && suma(reg) < POCOS,
    filas: regional ? [{ nombre: `Casos de EDA en ${lug}`, v: reg }, { nombre: "Casos de EDA en el Perú", v: peru }] : [{ nombre: "Casos de EDA", v: peru }],
    subP: `Casos de EDA acumulados de 2026 a la semana ${ed.semana}. Cada fila suma 100 %.`, subC: `Casos de EDA acumulados de 2026 a la semana ${ed.semana}.`, nota: "Una persona puede tener más de un caso." };
  c.lectura = c.vacio ? `${lug} no tiene casos de EDA a la semana ${ed.semana}.`
    : c.pocos ? `${lug} tiene solo ${casos(suma(reg), "caso de EDA", "casos de EDA")}: son pocos para comparar porcentajes, por eso se muestran las cantidades.`
    : !regional ? `${mayus(frases[0])} son el <strong>${N(pct(peru[0], suma(peru)), 1)} %</strong> de los casos de EDA.` : lecRegion(reg, peru, lug, "los casos de EDA", frases);
  c.segundo = regional ? () => frenteAlPeru("eda", c, reg, peru, lug, COLOR.eda, "los casos de EDA") : null;
  c.cantidad = [{ sufijo: "", sub: regional ? `Casos de EDA en ${lug}` : "Casos de EDA en el Perú", items: nombres.map((n, i) => ({ clave: n, etiqueta: n, valor: reg[i] })), nombre: "Casos de EDA" },
    { sufijo: "-m", sub: "", items: null }];
  return c;
}

// Estructura común de las tres tarjetas (se arma una vez)
function armarTarjetaEdad(p, titulo) {
  $(`#t-edad-${p}`).innerHTML = `<header><h3>${titulo}</h3><p id="sub-${p}-edad"></p></header>
    <div class="edad-cols">
      <div class="edad-izq">
        <p class="lectura" id="lec-${p}-edad" aria-live="polite"></p>
        <div class="controles"><div class="filtro-local"><span id="lbl-edad-${p}">Mostrar</span><div class="segmentado claro c-edad" role="group" aria-labelledby="lbl-edad-${p}" id="c-edad-${p}"><button type="button" data-edad="porcentaje" aria-pressed="true" aria-label="Mostrar el porcentaje de cada etapa">Porcentaje</button><button type="button" data-edad="cantidad" aria-pressed="false" aria-label="Mostrar la cantidad en cada etapa">Cantidad</button></div></div></div>
        <div id="b-pct-${p}"><p class="leyenda leyenda-edad" id="ley-${p}-edad"></p><div id="g-${p}-edad-p" class="grafico"></div></div>
        <div id="b-can-${p}" class="can" hidden><div><p class="sub-grafico" id="s-${p}-edad"></p><div id="g-${p}-edad" class="grafico"></div></div><div><p class="sub-grafico" id="s-${p}-edad-m"></p><div id="g-${p}-edad-m" class="grafico"></div></div></div>
      </div>
      <div class="edad-der" id="b-2-${p}" hidden><p class="sub-grafico" id="s-${p}-edad-2"></p><p class="leyenda leyenda-edad" id="ley-${p}-edad-2"></p><div id="g-${p}-edad-2" class="grafico"></div></div>
    </div>
    <p class="pista" id="p-${p}-edad"></p>`;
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
  const r = estado.region, l = lepto(r), t = Obs.tema(), q = D.lepto, al = fecha(q.corte), nac = esNac(r);
  const orden = (f) => [...REG].sort((a, b) => f(lepto(b)) - f(lepto(a)));
  const top = orden((x) => x.alaSE), alza = orden((x) => x.alaSE - x.previo)[0];
  const acum = (a) => hasta(q.nacional[a], SL);
  const parte = l.total / q.nac.casos, muertes = l.muertes ? `las muertes confirmadas ${nac ? "suman" : "son"} <strong>${N(l.muertes)}</strong>` : "no hay muertes confirmadas";
  const cierre = `Al ${al}, el total del año es ${N(l.total)}${nac ? "" : `, ${parte < 0.001 ? "menos del 0.1 %" : `el ${P(parte)}`} de los casos del país`} y ${muertes}` +
    (nac ? `; en 2025 fueron ${N(q.nac.muertes_previo)} hasta la semana ${SL}.` : ".");
  const mayoria = l.conf * 2 < l.total ? "La mayoría son casos probables, aún sin confirmar." : "La mayoría son casos confirmados.";
  $("#r-lepto").innerHTML = `A la semana ${SL}, ${lugar(r)} acumula <strong>${casos(l.alaSE, "caso", "casos")}</strong> de leptospirosis en 2026: ${cambio(l.alaSE, l.previo)}. ` +
    (nac ? `En 2024 eran ${N(acum(2024))} y en 2023, ${N(acum(2023))}, a la misma semana. ${NOMBRE.get(top[0])} es la región con más casos (${N(lepto(top[0]).alaSE)}), y la que más aumentó es <strong>${NOMBRE.get(alza)}</strong>: de ${N(lepto(alza).previo)} a ${N(lepto(alza).alaSE)}. ` : "") +
    `${mayoria} ${cierre}`;
  kpis("#k-lepto", [
    ["Casos en 2026", N(l.total), `Al ${al}. ${l.total ? P(l.conf / l.total) : "—"} confirmados; el resto, probables.`],
    [`Casos hasta la semana ${SL}`, N(l.alaSE), `${mayus(cambio(l.alaSE, l.previo))}; ${N(l.previo)} en 2025, a la misma semana.`],
    ["Muertes confirmadas", N(l.muertes), `Al ${al}. Solo casos confirmados.${nac ? ` En 2025 fueron ${N(q.nac.muertes_previo)} hasta la semana ${SL}.` : ""}`],
    ["Casos por 100 mil habitantes", N(l.tasa, 1), nac ? `Al ${al}` : `Al ${al}. Perú: ${N(q.nac.incidencia, 1)}`],
  ]);
  curva("lepto");
  etapas("lepto", etapasLepto(r));
  $("#sub-mapa-lepto").textContent = `Acumulado de 2026 al ${al}, confirmados y probables.`;
  pintarMapa("mapa-lepto", "ley-lepto", (x) => lepto(x).tasa, (v) => N(v, 1), ESCALA.lepto);
  ranking("rk-lepto", (x) => lepto(x).tasa, (v) => N(v, 1), "Casos de leptospirosis por 100 mil habitantes", COLOR.lepto);
  $("#sub-lepto-comp").textContent = `Barra: 2026 hasta la semana ${SL}. Línea vertical: 2025, a la misma semana. Diez regiones con más casos.`;
  const diez = top.slice(0, 10);
  if (!nac && !diez.includes(r)) diez.push(r);
  Obs.barras("g-lepto-comp", marcar(diez.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: lepto(x).alaSE, comp: lepto(x).previo })), COLOR.lepto), { nombre: "2026", comparacion: "2025", color: COLOR.lepto, alClic: elegir });
}

function tabEda() {
  const r = estado.region, e = eda(r), t = Obs.tema(), q = D.eda, n = q.nac;
  const c = REG.map((x) => ({ r: x, v: eda(x).total / eda(x).previo - 1 })).sort((a, b) => b.v - a.v);
  const porMil = (x) => tasa(eda(x).total, x, 1e3);
  const puesto = [...REG].sort((a, b) => porMil(b) - porMil(a)).indexOf(r) + 1;
  $("#r-eda").innerHTML = `A la semana ${q.semana}, ${lugar(r)} registra <strong>${casos(e.total, "caso de EDA", "casos de EDA")}</strong>: ${cambio(e.total, e.previo)}. ` +
    (esNac(r) ? `El mayor aumento está en <strong>${NOMBRE.get(c[0].r)}</strong>, con ${cambio(eda(c[0].r).total, eda(c[0].r).previo)}.` : "");
  kpis("#k-eda", [
    ["Casos de EDA en 2026", N(e.total), `${N(e.previo)} en 2025, a la misma semana`],
    [`Casos en las semanas ${q.semana - 3} a ${q.semana}`, N(e.ult), `${N(ult4(e.p, q.semana))} en las mismas semanas de 2025`],
    ...(esNac(r) ? [["Hospitalizaciones", N(n.hosp), `${N(n.hosp_previo)} en 2025, a la misma semana`]] : [["Puesto entre las regiones", `${puesto} de ${REG.length}`, "En casos de EDA por mil habitantes, de mayor a menor"]]),
    ["Casos de EDA por mil habitantes", N(porMil(r), 1), esNac(r) ? `A la semana ${q.semana}` : `Perú: ${N(porMil(NACIONAL), 1)}`],
  ]);
  curva("eda");
  etapas("eda", etapasEda(r));
  // Barras a ambos lados del cero: aumentos en verde del tema, bajas en gris azulado
  const el = $("#g-eda-cambio"); el.style.height = `${c.length * 25 + 20}px`;
  const g = Obs.grafico("g-eda-cambio"), txt = { fontFamily: t.fuente, fontSize: 14, color: t.texto }; g.resize();
  const signo = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${P(Math.abs(v))}`;
  g.setOption({
    textStyle: { fontFamily: t.fuente },
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(4,35,85,.05)" } }, formatter: (p) => { const x = eda(c[p[0].dataIndex].r); return `<strong>${p[0].name}</strong>: ${signo(p[0].value)}<br>2026: ${N(x.total)}<br>2025: ${N(x.previo)}`; } },
    grid: { left: 126, right: 70, top: 4, bottom: 4 }, xAxis: { type: "value", show: false, max: "dataMax",
      // deja 62 px a la izquierda de la barra más negativa, para que su número no tape el nombre
      min: (v) => { const f = Math.min(0.6, 62 / Math.max(1, el.clientWidth - 196)); return (Math.min(v.min, 0) - f * v.max) / (1 - f); } },
    yAxis: { type: "category", inverse: true, data: c.map((x) => NOMBRE.get(x.r)), axisTick: { show: false }, axisLine: { show: false, onZero: false }, axisLabel: { ...txt, interval: 0 } },
    series: [{ type: "bar", barMaxWidth: 14, cursor: "pointer", data: c.map((x) => ({ value: x.v, itemStyle: { color: ((c) => (esNac(r) || x.r === r ? c : claro(c)))(x.v > 0 ? COLOR.eda : ANIO[2025]) }, label: { show: true, position: x.v >= 0 ? "right" : "left", formatter: (p) => signo(p.value), ...txt, fontWeight: 700 } })) }],
  }, true);
  g.off("click"); g.on("click", (p) => elegir(c[p.dataIndex].r));
  pintarMapa("mapa-eda", "ley-eda", porMil, (v) => N(v, 1), ESCALA.eda);
  ranking("rk-eda", porMil, (v) => N(v, 1), "Casos de EDA por mil habitantes", COLOR.eda);
}

function tabHospitales() {
  const r = estado.region, k = D.camas, cd = k.dengue, v = vacuna(r), t = Obs.tema(), tot = val(cd.total, r);
  const lh = libres("hosp", r), lu = libres("uci", r);
  const sd = sinCamas("sin_dengue", r), sl = sinCamas("sin_libres", r), nd = faltanCamas("sin_dengue"), nl = faltanCamas("sin_libres"), noFigura = "No figura en el reporte del";
  const ocupadas = sd ? `${mayus(lugar(r))} no figura en el reporte de camas por dengue del ${fecha(k.corte)}.` : `El ${fecha(k.corte)} había <strong>${casos(tot, "cama ocupada", "camas ocupadas")}</strong> por dengue en ${lugar(r)}.`;
  const disponibles = sl ? ` ${sd ? "Tampoco" : "No"} hay datos de camas libres al ${fecha(k.corte_libres)}.` : ` Para todas las enfermedades${k.corte_libres === k.corte ? "" : `, el ${fecha(k.corte_libres)}`}, quedaban libres <strong>${N(val(k.hosp_libres, r))} de ${N(val(k.hosp, r))}</strong> camas de hospitalización` + (lu == null ? "." : ` y <strong>${N(val(k.uci_libres, r))} de ${N(val(k.uci, r))}</strong> camas UCI.`);
  const ausentes = !esNac(r) || !(nd || nl) ? "" : nd === nl ? ` Los totales no incluyen ${nd}, sin reporte ese día.` : (nd ? ` El total de camas por dengue no incluye ${nd}, sin reporte ese día.` : "") + (nl ? ` El de camas libres no incluye ${nl}, sin reporte ese día.` : "");
  const pr = parcial(r), incompleto = pr ? ` <strong>Ese reporte parece incompleto:</strong> suma ${N(pr[0])} camas de todo tipo, cuando lo habitual en ${lugar(r)} son unas ${N(Math.round(pr[1] / 10) * 10)}. Las camas libres pueden no reflejar toda la región.`
    : esNac(r) && avisoParcial() ? ` ${avisoParcial()} Por eso, los totales nacionales de camas de hospitalización y UCI pueden quedarse cortos.` : "";
  $("#r-hospitales").innerHTML = ocupadas + disponibles + ausentes + incompleto + (esNac(r) ? ` El máximo de camas con dengue en 2026 es ${N(k.picos_anio[2026])}; en 2025 fue ${N(k.picos_anio[2025])} y en 2024, ${N(k.picos_anio[2024])}.` : "");
  kpis("#k-hospitales", [
    sd ? ["Camas ocupadas por dengue", "Sin dato", `${noFigura} ${fecha(k.corte)}`] : ["Camas ocupadas por dengue", N(tot), `${N(val(cd.uci, r))} en UCI`],
    sl ? ["Camas de hospitalización libres", "Sin dato", `${noFigura} ${fecha(k.corte_libres)}`] : ["Camas de hospitalización libres", P(lh), `${N(val(k.hosp_libres, r))} de ${N(val(k.hosp, r))}${pr ? ". Reporte incompleto" : ""}`],
    sl ? ["Camas UCI libres", "Sin dato", `${noFigura} ${fecha(k.corte_libres)}`] : ["Camas UCI libres", P(lu), `${N(val(k.uci_libres, r))} de ${N(val(k.uci, r))}${pr ? ". Reporte incompleto" : ""}`],
    ["Vacuna contra el dengue, 2.ª dosis", v == null ? "Sin meta" : P(vacuna(r, "dosis2")), v == null ? "El Minsa no fijó meta en esta región" : `1.ª dosis: ${P(v)}`],
  ]);
  $("#p-camas").textContent = sd ? `${NOMBRE.get(r)} no figura en el reporte del ${fecha(k.corte)}.` : `${esNac(r) ? "Perú" : NOMBRE.get(r)}, ${fecha(k.corte)}.`;
  $("#g-camas-tipo").hidden = sd;
  $("#p-camas-libres").textContent = [nl ? `Sin datos de ${nl} al ${fecha(k.corte_libres)}.` : "", avisoParcial()].join(" ").trim();
  const tipos = { hospitalizacion: "Hospitalización", hosp: "Hospitalización", uci: "UCI", ucin: "Cuidados intermedios (UCIN)", emergencia: "Emergencia", emerg: "Emergencia", uviclin: "Unidad de vigilancia clínica (UVICLIN)", internamiento: "Internamiento" };
  if (!sd) Obs.barras("g-camas-tipo", Object.keys(cd).filter((x) => tipos[x]).map((x) => ({ clave: x, etiqueta: tipos[x], valor: val(cd[x], r) })));
  $("#p-camas-mes").textContent = `Dato nacional, 2026. ${mayus(MESES[k.picos.length - 1])} es parcial.`;
  Obs.columnas("g-camas-mes", k.picos.map((_, i) => MESES[i].slice(0, 3)), k.picos, { nombre: "Máximo de camas" });
  document.querySelectorAll("[data-cama]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cama === estado.cama));
  const cl = REG.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: libres(estado.cama, x) })).filter((x) => x.valor != null).sort((a, b) => a.valor - b.valor)
    .map((x) => ({ ...x, valor: Math.max(x.valor, 1e-6) }));   // Obs.barras omite los ceros, y aquí son los más graves
  Obs.barras("g-camas-libres", marcar(cl, COLOR.azul), { ordenar: false, compacto: true, formato: (x) => P(x), alClic: elegir, detalle: (x) => `${N(val(k[`${estado.cama}_libres`], x.clave))} de ${N(val(k[estado.cama], x.clave))} camas${parcial(x.clave) ? " (reporte incompleto)" : ""}` });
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
    ["Sala diaria de dengue", `${C}shiny_sala_diaria_web/?enf=dengue`, "Casos por semana, región, distrito y edad; muertes confirmadas por región y etapa de vida", fecha(D.dengue.corte), "De lunes a viernes", "Descarga automática"],
    ["Vigilancia del dengue 2000-2025", "https://www.datosabiertos.gob.pe/", "Casos de años anteriores, por semana y distrito", "2025", "Anual", "Archivo descargado"],
    ["Sala de metaxénicas", `${C}shiny_metaxenicas_web/`, "Casos de dengue por etapa de vida en cada región", `semana ${D.dengue.edades_region.semana}`, "Semanal", "Descarga automática"],
    ["Sala diaria de leptospirosis", `${C}shiny_sala_diaria_web/?enf=leptospirosis`, "Casos por semana y región, confirmados y probables; muertes confirmadas por región y etapa de vida", fecha(D.lepto.corte), "De lunes a viernes", "Descarga automática"],
    ["Sala de zoonosis", `${C}shiny_zoonosis_web/`, "Casos de 2025 y de años anteriores hasta la misma semana, por región; muertes confirmadas de 2025", `semana ${D.lepto.semana_previo}`, "Semanal", "Descarga automática"],
    ["Leptospirosis, casos por semana de 2022 a 2025", "https://www.dge.gob.pe/portal/docs/vigilancia/sala/2026/SE45/leptospirosis.pdf", "Casos por semana de los años anteriores, que la sala diaria no trae", "2025", "Anual", "Archivo descargado"],
    ["Sala de EDA", `${C}shiny_eda_web/`, "Casos de EDA por semana desde 2021, por región y por edad; hospitalizaciones", `semana ${D.eda.semana}`, "Semanal", "Descarga automática"],
    ["Camas ocupadas por dengue", "https://app.powerbi.com/view?r=eyJrIjoiODhjODhjN2ItMTFlYy00M2VjLWE2ZDAtNjAzODc1MzMwMmE1IiwidCI6Ijc5MDVjMWZjLTkzM2MtNDUyYS04YjgzLWIyZTU2NDU1ZDE2YSIsImMiOjR9", "Camas con pacientes de dengue, por tipo y región", fecha(D.camas.corte), "Diaria", "Lectura en pantalla"],
    ["Disponibilidad de camas", `${R}?op=3&niv=3&tbl=1`, "Camas totales y libres, vista «Lluvias»", fecha(D.camas.corte_libres), "Diaria", "Lectura en pantalla"],
    ["Población estimada", `${R}?op=1&niv=5&tbl=1`, "Población por departamento y año (tasas por 100 mil y por mil)", "2026", "Anual", "Lectura en pantalla"],
    ["Egresos hospitalarios", `${R}?op=3&niv=3&tbl=4`, "Altas por diagnóstico", fecha(D.egresos.corte), "Mensual", "Lectura en pantalla"],
    ["Vacunación contra el dengue", `${R}?op=2&niv=9&tbl=6`, "Meta y dosis aplicadas por distrito", fecha(D.vacunas.corte), "Diaria", "Lectura en pantalla"],
  ];
  // Para ordenar: el corte como fecha (la semana 1 de 2026 terminó el 10 de enero) y la frecuencia, de diaria a anual
  const FREC = ["Diaria", "De lunes a viernes", "Semanal", "Mensual", "Anual"];
  const dia = (x) => {
    const se = /^semana (\d+)/.exec(x), f = /^(?:(\d+) de )?([a-z]+)$/.exec(x);
    if (se) return Date.UTC(2026, 0, 10 + 7 * (se[1] - 1)) / 864e5;
    if (f) return (f[1] ? Date.UTC(2026, MESES.indexOf(f[2]), +f[1]) : Date.UTC(2026, MESES.indexOf(f[2]) + 1, 0)) / 864e5;
    return Date.UTC(+x, 11, 31) / 864e5;
  };
  $("#t-fuentes").innerHTML = `<table class="tabla"><thead><tr><th>Tablero del Minsa</th><th>Qué aporta</th><th>Corte usado</th><th>Se actualiza</th><th>Cómo llega aquí</th></tr></thead><tbody>${filas.map((f) => `<tr><td><a href="${Obs.escapar(f[1])}" target="_blank" rel="noopener">${f[0]}</a></td>${f.slice(2).map((x, i) => `<td${i === 1 ? ` data-v="${dia(x)}"` : i === 2 ? ` data-v="${FREC.indexOf(x)}"` : ""}>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>
    <p class="pista">Las muertes por dengue y por leptospirosis son solo las confirmadas. Las muertes por EDA no se muestran porque el Minsa las tiene en investigación. Límites distritales: INEI 2025.</p>`;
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

const escribirURL = () => Obs.escribirURL({ modulo: estado.modulo === "panorama" ? "" : estado.modulo, region: esNac(estado.region) ? "" : estado.region, ind: estado.ind === "dengue" ? "" : estado.ind, orden: estado.dir && estado.dir !== dirInicial(estado.ind) ? estado.dir : "", cama: estado.cama === "hosp" ? "" : estado.cama, curva: estado.curva === "comparar" ? "" : estado.curva, edad: estado.edad === "porcentaje" ? "" : estado.edad });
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
  escribirURL();
}

const arrancar = async () => {
  [D, GEO] = await Promise.all([datosPronto, Obs.cargarGeo("../../mapas/peru_regiones.geojson")]);
  REG = D.regiones.map((r) => r.region);
  NOMBRE = new Map(D.regiones.map((r) => [r.region, r.nombre]));
  SC = D.dengue.completa;
  SP = D.dengue.terminada;
  SL = D.lepto.semana_previo;
  IND = armarIndicadores();
  $("#actualizado").textContent = `${fecha(D.actualizado)} de ${D.actualizado.slice(0, 4)}`;
  const p = Obs.parametros();
  if (MODULOS.includes(p.get("modulo"))) estado.modulo = p.get("modulo");
  if (REG.includes(p.get("region"))) estado.region = p.get("region");
  if (p.get("ind") === "region" || IND.some((i) => i.id === p.get("ind"))) estado.ind = p.get("ind");
  if (["asc", "desc"].includes(p.get("orden"))) estado.dir = p.get("orden");
  if (p.get("cama") === "uci") estado.cama = "uci";
  if (["corrido", "acumulada"].includes(p.get("curva"))) estado.curva = p.get("curva");
  if (p.get("edad") === "cantidad") estado.edad = "cantidad";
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
  armarTarjetaEdad("dengue", "Casos y muertes confirmadas por etapa de vida");
  armarTarjetaEdad("lepto", "Casos y muertes confirmadas por etapa de vida");
  armarTarjetaEdad("eda", "Casos de EDA por edad");
  document.querySelectorAll(".c-curva").forEach((g) => { g.onclick = (e) => { const b = e.target.closest("[data-curva]"); if (b) { estado.curva = b.dataset.curva; curva(estado.modulo); escribirURL(); } }; });
  document.querySelectorAll(".c-edad").forEach((g) => { g.onclick = (e) => { const b = e.target.closest("[data-edad]"); if (b && !b.disabled) cambiar({ edad: b.dataset.edad }); }; });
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
};
Obs.iniciar("fenomeno-el-nino", async () => {
  try { await arrancar(); terminarCarga(true); } catch (e) { terminarCarga(false); throw e; }
});
