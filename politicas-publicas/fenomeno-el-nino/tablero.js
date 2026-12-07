/* =========================================================
   Fenómeno El Niño: sala de salud — Observatorio para la Democracia y Gobernabilidad (EGPP-PUCP)

   Datos: datos.json, que arma procesos/fenomeno-el-nino/procesar.py. Los arreglos por región
   siguen el orden de D.regiones (25 departamentos; Lima va entera).
   Patrón: un objeto `estado`, funciones para leer los datos y una sola render().
   Parámetros de URL: ?modulo=dengue &region=PIURA &ind=lepto &cama=uci &embed=1
   ========================================================= */
const MODULOS = ["panorama", "dengue", "lepto", "eda", "hospitales", "fuentes"];
const NACIONAL = "NACIONAL";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
const estado = { modulo: "panorama", ambito: "nacional", region: NACIONAL, ind: "dengue", cama: "hosp" };

let D, GEO, REG, NOMBRE, controles, IND, SC;   // SC: última semana completa de dengue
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
const fecha = (s) => { const [, m, d] = s.split("-"); return d ? `${+d} de ${MESES[m - 1]}` : MESES[m - 1]; };
const casos = (n, s, p) => `${N(n)} ${n === 1 ? s : p}`;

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
  const s = serie(D.dengue.casos, r), m = serie(D.dengue.muertes, r);
  return { s, m, total: suma(s), muertes: suma(m), alaSE: hasta(s, SC), previo: hasta(serie(D.dengue.curvas[2025], r), SC), ult: ult4(s, SC), antes: ult4(s, SC - 4) };
};
const eda = (r) => {
  const s = esNac(r) ? D.eda.nacional[2026] : D.eda.s2026[r], p = esNac(r) ? D.eda.nacional[2025] : D.eda.s2025[r];
  return { s, p, total: suma(s), previo: hasta(p, D.eda.semana), ult: ult4(s, D.eda.semana) };
};
const lepto = (r) => ({ total: val(D.lepto.casos, r), previo: val(D.lepto.previo, r), conf: val(D.lepto.confirmados, r), muertes: val(D.lepto.muertes, r), tasa: esNac(r) ? D.lepto.nac.incidencia : D.lepto.incidencia[REG.indexOf(r)] });
const libres = (tipo, r) => (val(D.camas[tipo], r) ? val(D.camas[`${tipo}_libres`], r) / val(D.camas[tipo], r) : null);
const vacuna = (r, d = "dosis1") => (val(D.vacunas.meta, r) ? val(D.vacunas[d], r) / val(D.vacunas.meta, r) : null);

/* ---------- Indicadores del mapa y la matriz (inverso: menos es más grave) ---------- */
const armarIndicadores = () => [
  { id: "dengue", corto: "Dengue, 4 semanas, por 100 mil", largo: `Casos de dengue por 100 mil habitantes, semanas ${SC - 3} a ${SC}`, f: (r) => tasa(dengue(r).ult, r, 1e5), fmt: (v) => N(v, 1) },
  { id: "muertes", corto: "Muertes por dengue, 2026", largo: "Muertes por dengue en 2026, incluidas las que están en investigación", f: (r) => dengue(r).muertes, fmt: (v) => N(v) },
  { id: "lepto", corto: "Leptospi­rosis, 2026, por 100 mil", largo: `Casos de leptospirosis por 100 mil habitantes, 2026 a la semana ${D.lepto.semana}`, f: (r) => lepto(r).tasa, fmt: (v) => N(v, 1) },
  { id: "eda", corto: "Diarreas, 4 semanas, por mil", largo: `Episodios de diarrea por mil habitantes, semanas ${D.eda.semana - 3} a ${D.eda.semana}`, f: (r) => tasa(eda(r).ult, r, 1e3), fmt: (v) => N(v, 1) },
  { id: "hosp", corto: "Camas de hospital libres", largo: `Camas de hospitalización libres, ${fecha(D.camas.corte_libres)}`, f: (r) => libres("hosp", r), fmt: (v) => P(v), inverso: true },
  { id: "uci", corto: "Camas UCI libres", largo: `Camas UCI libres, ${fecha(D.camas.corte_libres)}`, f: (r) => libres("uci", r), fmt: (v) => P(v), inverso: true },
  { id: "vacuna", corto: "Vacuna dengue, 1.ª dosis", largo: `Primera dosis contra el dengue, avance de la meta al ${fecha(D.vacunas.corte)}`, f: (r) => vacuna(r), fmt: (v) => P(v), inverso: true },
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
}
const mapa = (id) => (mapas[id] ??= new MapaDep(id, GEO, { alClic: (r) => elegir(aDep(r)), nombre: (r) => NOMBRE.get(aDep(r)) }));
const enPoligonos = (f) => {
  const m = new Map();
  for (const r of REG) { const v = f(r); if (v != null) for (const k of r === "LIMA" ? ["LIMA METROPOLITANA", "LIMA PROVINCIAS"] : [r]) m.set(k, v); }
  return m;
};
const elegidaMapa = () => (esNac(estado.region) ? null : estado.region === "LIMA" ? "LIMA PROVINCIAS" : estado.region);
function pintarMapa(id, ley, f, fmt, inverso = false) {
  const valores = enPoligonos(f), rango = Obs.rango(valores.values());
  const escala = inverso ? [...Obs.tema().escala].reverse() : Obs.tema().escala;
  mapa(id).pintar({ valores, color: (v) => Obs.colorContinuo(v, rango, escala), texto: fmt, elegida: elegidaMapa() });
  Obs.leyendaContinua(ley, rango, escala, fmt, mapas[id]);
}
const ranking = (id, f, fmt, nombre) => Obs.ranking(id, REG.map((r) => ({ clave: r, etiqueta: NOMBRE.get(r), valor: f(r) })), { formato: fmt, nombre, elegida: esNac(estado.region) ? null : estado.region, referencia: { valor: f(NACIONAL), etiqueta: "Perú" }, alClic: elegir });
const seleccion = () => (esNac(estado.region) ? null : new Set([estado.region]));

/* ---------- Líneas por semana ----------
   series: [{ nombre, valores, color, fuerte }]; parcial: la última semana de la serie fuerte va punteada */
function semanas(id, series, { desde = 1, parcial = false, cero = true } = {}) {
  const t = Obs.tema(), el = document.getElementById(id), g = Obs.grafico(id);
  const largo = Math.max(...series.map((s) => s.valores.length));
  const eje = Array.from({ length: largo }, (_, i) => i + desde);
  const txt = { fontFamily: t.fuente, fontSize: 14, color: t.textoSuave };
  const lista = [];
  for (const s of series) {
    const corta = s.fuerte && parcial, n = s.valores.length;
    const base = { type: "line", name: s.nombre, symbol: "circle", symbolSize: s.fuerte ? 6 : 5, showSymbol: false, itemStyle: { color: s.color }, z: s.fuerte ? 5 : 2, emphasis: { focus: "series" } };
    lista.push({ ...base, data: corta ? s.valores.slice(0, n - 1) : s.valores, lineStyle: { width: s.fuerte ? 3.5 : 2, color: s.color } });
    if (corta) lista.push({ ...base, name: `${s.nombre} (incompleta)`, data: s.valores.map((v, i) => (i >= n - 2 ? v : null)), lineStyle: { width: 2.5, color: s.color, type: [3, 4] } });
  }
  g.resize();
  g.setOption({
    textStyle: { fontFamily: t.fuente }, animationDurationUpdate: 400,
    legend: series.length > 1 ? { top: 0, left: 0, data: series.map((s) => s.nombre), icon: "rect", itemWidth: 16, itemHeight: 4, itemGap: 18, textStyle: txt } : undefined,
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", formatter: (ps) => `<strong>Semana ${ps[0].name}</strong>` + ps
      .filter((p) => p.value != null && !(p.seriesName.endsWith("(incompleta)") && p.dataIndex < largoFuerte - 1))
      .map((p) => `<br>${p.marker}${p.seriesName}: <strong>${N(p.value)}</strong>`).join("") },
    grid: { left: 62, right: 16, top: series.length > 1 ? (el.clientWidth < 560 ? 64 : 44) : 16, bottom: 52 },
    xAxis: { type: "category", data: eje, boundaryGap: false, name: "Semana epidemiológica", nameLocation: "middle", nameGap: 32, nameTextStyle: txt, axisTick: { show: false }, axisLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, hideOverlap: true, interval: (i) => largo < 25 || eje[i] === 1 || eje[i] % (el.clientWidth < 560 ? 8 : 4) === 0 } },
    yAxis: { type: "value", scale: !cero, minInterval: 1, splitLine: { lineStyle: { color: t.linea } }, axisLabel: { ...txt, formatter: (v) => N(v) } },
    series: lista,
  }, true);
  const largoFuerte = series.find((s) => s.fuerte).valores.length;
}

/* ---------- Pestañas ---------- */
function panorama() {
  const r = estado.region, d = dengue(r), l = lepto(r), e = eda(r), cam = val(D.camas.dengue.total, r), v = vacuna(r);
  const peores = [...REG].sort((a, b) => dengue(b).ult - dengue(a).ult);
  $("#r-panorama").innerHTML = `En 2026 se han notificado <strong>${casos(d.total, "caso", "casos")}</strong> de dengue y <strong>${casos(d.muertes, "muerte", "muertes")}</strong> en ${lugar(r)}. En las semanas ${SC - 3} a ${SC} hubo <strong>${casos(d.ult, "caso", "casos")}</strong>, frente a ${N(d.antes)} en las cuatro anteriores. ` +
    (esNac(r) ? `${NOMBRE.get(peores[0])}, ${NOMBRE.get(peores[1])}, ${NOMBRE.get(peores[2])} y ${NOMBRE.get(peores[3])} reúnen el <strong>${P(suma(peores.slice(0, 4).map((x) => dengue(x).ult)) / d.ult)}</strong> de esos casos recientes.` : `La leptospirosis suma <strong>${casos(l.total, "caso", "casos")}</strong> y las diarreas, <strong>${casos(e.total, "episodio", "episodios")}</strong>.`);
  kpis("#k-panorama", [
    ["Casos de dengue", N(d.total), `Al ${fecha(D.dengue.corte)}; comparación a la semana ${SC}`, cambioKpi(d.alaSE, d.previo)],
    ["Muertes por dengue", N(d.muertes), `Al ${fecha(D.dengue.corte)}; ${N(val(D.dengue.investigacion, r))} en investigación`],
    ["Camas ocupadas por dengue", N(cam), `${fecha(D.camas.corte)}; ${N(val(D.camas.dengue.uci, r))} en UCI`],
    ["Casos de leptospirosis", N(l.total), `A la semana ${D.lepto.semana}; ${casos(l.muertes, "muerte", "muertes")}`, cambioKpi(l.total, l.previo)],
    ["Episodios de diarrea", N(e.total), `A la semana ${D.eda.semana}`, cambioKpi(e.total, e.previo)],
    ["Vacuna contra el dengue, 1.ª dosis", v == null ? "Sin meta" : P(v), v == null ? "El Minsa no fijó meta en esta región" : `${N(val(D.vacunas.dosis1, r))} de ${N(val(D.vacunas.meta, r))}, al ${fecha(D.vacunas.corte)}`],
  ]);
  const ind = IND.find((i) => i.id === estado.ind);
  $("#t-panorama").textContent = ind.largo;
  pintarMapa("mapa-panorama", "ley-panorama", ind.f, ind.fmt, ind.inverso);
  const rangos = IND.map((i) => Obs.rango(REG.map(i.f)));
  const orden = [...REG].sort((a, b) => { const x = ind.f(a), y = ind.f(b); return x == null ? (y == null ? 0 : 1) : y == null ? -1 : ind.inverso ? x - y : y - x; });
  const celda = (i, k, x) => {
    const v2 = i.f(x);
    if (v2 == null) return `<td>—</td>`;
    const p = Obs.posicionRango(v2, rangos[k]);
    return `<td style="background:rgba(40,65,221,${((i.inverso ? 1 - p : p) * 0.42).toFixed(2)})">${i.fmt(v2)}</td>`;
  };
  $("#matriz").innerHTML = `<table class="matriz"><thead><tr><th></th>${IND.map((i) => `<th scope="col"><button type="button" data-ind="${i.id}" aria-pressed="${i.id === ind.id}">${i.corto}</button></th>`).join("")}</tr></thead>
    <tbody>${orden.map((x) => `<tr class="${x === r ? "elegida" : ""}"><th scope="row"><button type="button" data-region="${x}">${NOMBRE.get(x)}</button></th>${IND.map((i, k) => celda(i, k, x)).join("")}</tr>`).join("")}</tbody>
    <tfoot><tr><th scope="row">Perú</th>${IND.map((i) => `<td>${i.fmt(i.f(NACIONAL))}</td>`).join("")}</tr></tfoot></table>`;
}

function tabDengue() {
  const r = estado.region, d = dengue(r), t = Obs.tema(), q = D.dengue, pico = Math.max(...d.s.slice(0, SC)), se = d.s.indexOf(pico) + 1;
  const acum = (a) => hasta(serie(q.curvas[a], r), SC);
  $("#r-dengue").innerHTML = `A la semana ${SC}, ${lugar(r)} acumula <strong>${casos(d.alaSE, "caso", "casos")}</strong> de dengue en 2026: ${cambio(d.alaSE, d.previo)}. En 2024 eran ${N(acum(2024))} y en 2023, ${N(acum(2023))}, a la misma semana. ` +
    (esNac(r) ? `La diferencia es el momento: esos años el pico llegó en el primer semestre, y ahora la semana con más casos es la <strong>${se}</strong>, con ${N(pico)}.` : pico ? `La semana con más casos de 2026 es la <strong>${se}</strong>, con ${N(pico)}.` : "");
  kpis("#k-dengue", [
    ["Casos en 2026", N(d.total), `${d.total ? P(val(q.confirmados, r) / d.total) : "—"} confirmados`],
    ["Casos por 100 mil habitantes", N(tasa(d.total, r, 1e5), 1), `Al ${fecha(q.corte)}`],
    ["Muertes", N(d.muertes), `${N(val(q.investigacion, r))} en investigación`],
    [`Casos en las semanas ${SC - 3} a ${SC}`, N(d.ult), `${N(d.antes)} en las cuatro anteriores`],
  ]);
  semanas("g-dengue-semana", [
    { nombre: "2026", valores: d.s, color: t.categorias[0], fuerte: true },
    ...[[2017, t.categorias[1]], [2023, t.categorias[2]], [2024, t.categorias[3]], [2025, t.otros]].map(([a, color]) => ({ nombre: String(a), valores: serie(q.curvas[a], r), color })),
  ], { parcial: true });
  $("#a-dengue").textContent = `La semana ${q.semana} está incompleta (línea punteada) y la ${SC} todavía puede subir por notificaciones atrasadas: la baja final no indica que la ola esté cediendo.`;
  if (d.muertes) {
    Obs.columnas("g-dengue-muertes", d.m.map((_, i) => i + 1), d.m, { nombre: "Muertes" });
    Obs.grafico("g-dengue-muertes").setOption({
      tooltip: { formatter: (p) => `<strong>Semana ${p[0].name}</strong><br>Muertes: <strong>${N(p[0].value)}</strong>` },
      yAxis: { minInterval: 1 },
      series: [{ data: d.m.map((v, i) => ({ value: v, itemStyle: { color: t.unica, borderRadius: [2, 2, 0, 0], opacity: i === d.m.length - 1 ? 0.4 : 1 }, label: { show: v > 0 && v === Math.max(...d.m), position: "top", fontFamily: t.fuente, fontSize: 14, fontWeight: 700, color: t.texto } })) }],
    });
  } else Obs.vacio("g-dengue-muertes", "Sin muertes notificadas en 2026");
  const anual = serie(q.anual, r);
  $("#p-dengue-anual").textContent = `2026 va hasta el ${fecha(q.corte)}.`;
  Obs.columnas("g-dengue-anual", [...q.anios, 2026], [...anual, d.total], { nombre: "Casos" });
  Obs.grafico("g-dengue-anual").setOption({ grid: { left: 66 } });

  const ds = q.distritos.filter((x) => esNac(r) || REG[x[1]] === r).sort((a, b) => b[4] - a[4]);
  const m = mapa("mapa-distritos"), tope = Math.max(...q.distritos.map((x) => x[4]));
  m.pintar({ valores: enPoligonos((x) => dengue(x).total), color: () => "#f7f9fc", texto: (v) => casos(v, "caso", "casos"), elegida: elegidaMapa() });
  m.principal.capaRegiones.eachLayer((c) => { if (c.feature.properties.region !== elegidaMapa()) c.setStyle({ color: "#b9c4d6" }); });
  if (!esNac(r)) {
    m.principal.capaRegiones.eachLayer((c) => c.closeTooltip());
    const cajas = [];
    m.principal.capaRegiones.eachLayer((c) => { if (aDep(c.feature.properties.region) === r) cajas.push(c.getBounds()); });
    m.principal.fitBounds(cajas.reduce((a, b) => a.extend(b), L.latLngBounds(cajas[0])), { padding: [20, 20], animate: false });
  }
  m.burbujas(ds.filter((x) => x[0]).map((x) => ({ lat: x[0][0], lon: x[0][1], radio: 3 + 24 * Math.sqrt(x[4] / tope), color: t.unica, alClic: () => elegir(REG[x[1]]),
    texto: `<strong>${Obs.escapar(x[3])}</strong>, ${Obs.escapar(x[2])}<br>${casos(x[4], "caso", "casos")}, ${casos(x[6], "muerte", "muertes")}` })));
  $("#t-distritos").innerHTML = ds.length ? `<table class="tabla"><thead><tr><th>Distrito</th><th class="num">Casos</th><th class="num">Por 100 mil</th><th class="num">Muertes</th></tr></thead><tbody>` +
    ds.slice(0, 20).map((x) => `<tr><td>${Obs.escapar(x[3])}${esNac(r) ? `, ${NOMBRE.get(REG[x[1]])}` : ""}</td><td class="num">${N(x[4])}</td><td class="num">${N(x[5])}</td><td class="num">${N(x[6])}</td></tr>`).join("") + "</tbody></table>" : `<p class="pista">Sin casos notificados en 2026.</p>`;
  const sin = ds.filter((x) => !x[0]);
  $("#p-distritos").textContent = `${ds.length > 20 ? `La tabla muestra los 20 distritos con más casos de ${N(ds.length)}. ` : ""}${sin.length ? `${casos(sin.length, "distrito", "distritos")} con ${casos(suma(sin.map((x) => x[4])), "caso", "casos")} no ${sin.length === 1 ? "aparece" : "aparecen"} en el mapa porque no se ${sin.length === 1 ? "pudo" : "pudieron"} ubicar.` : ""}`;
  Obs.barras("g-dengue-edad", q.edades.map((x) => ({ clave: x[0], etiqueta: x[0], valor: x[1], m: x[2] })), { ordenar: false, detalle: (x) => `Muertes: ${N(x.m)}` });
}

function tabLepto() {
  const r = estado.region, l = lepto(r), t = Obs.tema(), q = D.lepto, top = [...REG].sort((a, b) => lepto(b).total - lepto(a).total);
  const alza = [...REG].sort((a, b) => lepto(b).total - lepto(b).previo - lepto(a).total + lepto(a).previo)[0];
  $("#r-lepto").innerHTML = `A la semana ${q.semana}, ${lugar(r)} suma <strong>${casos(l.total, "caso", "casos")}</strong> de leptospirosis: ${cambio(l.total, l.previo)}. ` +
    (esNac(r) ? `${NOMBRE.get(top[0])} es la región con más casos (${N(lepto(top[0]).total)}), y la que más aumentó es <strong>${NOMBRE.get(alza)}</strong>: de ${N(lepto(alza).previo)} a ${N(lepto(alza).total)}. La mayoría son casos probables, aún sin confirmar.` : `Hubo <strong>${casos(l.muertes, "muerte", "muertes")}</strong>.`);
  kpis("#k-lepto", [
    ["Casos en 2026", N(l.total), `${N(l.previo)} en 2025, a la misma semana`],
    ["Casos confirmados", l.total ? P(l.conf / l.total) : "—", `${N(l.conf)} confirmados; el resto, probables`],
    ["Muertes", N(l.muertes), esNac(r) ? `${N(q.nac.muertes_previo)} en 2025, a la misma semana` : `A la semana ${q.semana}`],
    ["Casos por 100 mil habitantes", N(l.tasa, 1), esNac(r) ? `A la semana ${q.semana}` : `Perú: ${N(q.nac.incidencia, 1)}`],
  ]);
  $("#p-lepto-semana").textContent = esNac(r) ? "Confirmados y probables. La última semana, punteada, todavía puede subir por notificaciones atrasadas." : `Por región solo hay datos semanales desde la semana ${q.desde} de 2026. La última, punteada, todavía puede subir.`;
  if (esNac(r)) semanas("g-lepto-semana", [{ nombre: "2026", valores: q.nacional[2026], color: t.categorias[0], fuerte: true },
    ...[[2023, t.categorias[2]], [2024, t.categorias[3]], [2025, t.otros]].map(([a, color]) => ({ nombre: String(a), valores: q.nacional[a], color }))], { parcial: true });
  else semanas("g-lepto-semana", [{ nombre: "2026", valores: q.semanal[r], color: t.categorias[0], fuerte: true }], { desde: q.desde, parcial: true });
  pintarMapa("mapa-lepto", "ley-lepto", (x) => lepto(x).tasa, (v) => N(v, 1));
  ranking("rk-lepto", (x) => lepto(x).tasa, (v) => N(v, 1), "Casos de leptospirosis por 100 mil habitantes");
  const diez = top.slice(0, 10);
  if (!esNac(r) && !diez.includes(r)) diez.push(r);
  Obs.barras("g-lepto-comp", diez.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: lepto(x).total, comp: lepto(x).previo })), { nombre: "2026", comparacion: "2025", seleccion: seleccion(), alClic: elegir });
  Obs.barras("g-lepto-muertes", REG.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: lepto(x).muertes })).filter((x) => x.valor >= 3 || x.clave === r), { seleccion: l.muertes ? seleccion() : null, alClic: elegir });
}

function tabEda() {
  const r = estado.region, e = eda(r), t = Obs.tema(), q = D.eda, n = q.nac;
  const c = REG.map((x) => ({ r: x, v: eda(x).total / eda(x).previo - 1 })).sort((a, b) => b.v - a.v);
  $("#r-eda").innerHTML = `A la semana ${q.semana}, ${lugar(r)} registra <strong>${casos(e.total, "episodio", "episodios")}</strong> de diarrea aguda: ${cambio(e.total, e.previo)}. ` +
    (esNac(r) ? `El mayor aumento está en <strong>${NOMBRE.get(c[0].r)}</strong>, con ${cambio(eda(c[0].r).total, eda(c[0].r).previo)}.` : "");
  kpis("#k-eda", [
    ["Episodios en 2026", N(e.total), `${N(e.previo)} en 2025, a la misma semana`],
    [`Episodios en las semanas ${q.semana - 3} a ${q.semana}`, N(e.ult), `${N(ult4(e.p, q.semana))} en las mismas semanas de 2025`],
    ...(esNac(r) ? [["Hospitalizaciones", N(n.hosp), `${N(n.hosp_previo)} en 2025, a la misma semana`], ["Muertes", N(n.muertes), `${N(n.muertes_previo)} en 2025; en investigación`]]
      : [["Episodios por mil habitantes", N(tasa(e.total, r, 1e3), 1), `Perú: ${N(tasa(eda(NACIONAL).total, NACIONAL, 1e3), 1)}`], ["Muertes", N(val(q.muertes, r)), `A la semana ${q.semana_muertes}; en investigación`]]),
  ]);
  semanas("g-eda-semana", [{ nombre: "2026", valores: e.s, color: t.categorias[0], fuerte: true },
    ...(esNac(r) ? [[2023, t.categorias[2]], [2024, t.categorias[3]]].map(([a, color]) => ({ nombre: String(a), valores: q.nacional[a], color })) : []),
    { nombre: "2025", valores: e.p, color: t.otros }], { cero: false });
  // Barras a ambos lados del cero: aumentos en rojo, bajas en azul
  const el = $("#g-eda-cambio"); el.style.height = `${c.length * 25 + 20}px`;
  const g = Obs.grafico("g-eda-cambio"), txt = { fontFamily: t.fuente, fontSize: 14, color: t.texto }; g.resize();
  const signo = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${P(Math.abs(v))}`;
  g.setOption({
    textStyle: { fontFamily: t.fuente },
    tooltip: { ...Obs.tooltipBase(), trigger: "axis", axisPointer: { type: "shadow", shadowStyle: { color: "rgba(4,35,85,.05)" } }, formatter: (p) => { const x = eda(c[p[0].dataIndex].r); return `<strong>${p[0].name}</strong>: ${signo(p[0].value)}<br>2026: ${N(x.total)}<br>2025: ${N(x.previo)}`; } },
    grid: { left: 126, right: 70, top: 4, bottom: 4 }, xAxis: { type: "value", show: false, min: (v) => Math.min(v.min * 1.2, -v.max * 0.2) },
    yAxis: { type: "category", inverse: true, data: c.map((x) => NOMBRE.get(x.r)), axisTick: { show: false }, axisLine: { show: false, onZero: false }, axisLabel: { ...txt, interval: 0 } },
    series: [{ type: "bar", barMaxWidth: 14, cursor: "pointer", data: c.map((x) => ({ value: x.v, itemStyle: { color: x.v > 0 ? t.categorias[1] : t.categorias[0], opacity: esNac(r) || x.r === r ? 1 : 0.3 }, label: { show: true, position: x.v >= 0 ? "right" : "left", formatter: (p) => signo(p.value), ...txt, fontWeight: 700 } })) }],
  }, true);
  g.off("click"); g.on("click", (p) => elegir(c[p.dataIndex].r));
  const f = (x) => tasa(eda(x).total, x, 1e3);
  pintarMapa("mapa-eda", "ley-eda", f, (v) => N(v, 1));
  ranking("rk-eda", f, (v) => N(v, 1), "Episodios de diarrea por mil habitantes");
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
  Obs.barras("g-camas-libres", cl, { ordenar: false, compacto: true, formato: (x) => P(x), seleccion: seleccion(), alClic: elegir, detalle: (x) => `${N(val(k[`${estado.cama}_libres`], x.clave))} de ${N(val(k[estado.cama], x.clave))} camas` });
  Obs.lineas("g-egresos", D.egresos.A97.map((_, i) => MESES[i].slice(0, 3)), [{ titulo: "", series: [{ nombre: "Dengue (A97)", valores: D.egresos.A97, color: t.categorias[0] }, { nombre: "Sin especificar (A99)", valores: D.egresos.A99, color: t.categorias[1] }] }]);
  Obs.grafico("g-egresos").setOption({ series: [{ endLabel: { show: false } }, { endLabel: { show: false } }], grid: [{ right: 24 }] });
  Obs.barras("g-vacuna", REG.map((x) => ({ clave: x, etiqueta: NOMBRE.get(x), valor: vacuna(x) })), { formato: (x) => P(x), seleccion: v == null ? null : seleccion(), alClic: elegir, detalle: (x) => `${N(val(D.vacunas.dosis1, x.clave))} de ${N(val(D.vacunas.meta, x.clave))}` });
  const vd = D.vacunas.distritos.filter((x) => esNac(r) || v == null || REG[x[0]] === r).sort((a, b) => a[3] / a[2] - b[3] / b[2]);
  $("#t-vacuna").innerHTML = `<table class="tabla"><thead><tr><th>Distrito</th><th class="num">Meta</th><th class="num">1.ª dosis</th><th class="num">2.ª dosis</th></tr></thead><tbody>${vd.map((x) => `<tr><td>${Obs.escapar(x[1])}, ${NOMBRE.get(REG[x[0]])}</td><td class="num">${N(x[2])}</td><td class="num">${P(x[3] / x[2])}</td><td class="num">${P(x[4] / x[2])}</td></tr>`).join("")}</tbody></table>`;
}

function tabFuentes() {
  const R = "https://www.minsa.gob.pe/reunis/", C = "https://app7.dge.gob.pe/maps2/";
  const filas = [
    ["Sala diaria de dengue", `${C}sala_diaria_dengue.html`, "Casos y muertes por semana, región, distrito y edad", fecha(D.dengue.corte), "De lunes a viernes", "Descarga automática"],
    ["Vigilancia del dengue 2000-2025", "https://www.datosabiertos.gob.pe/", "Casos de años anteriores, por semana y distrito", "2025", "Anual", "Archivo descargado"],
    ["Sala de metaxénicas", `${C}shiny_metaxenicas_web/`, "Dengue de años anteriores a la misma semana; se usó para comprobar las cifras", "semana 47", "Semanal", "Consulta en pantalla"],
    ["Sala semanal de leptospirosis", `https://www.dge.gob.pe/portal/docs/vigilancia/sala/2026/SE${D.lepto.semana}/leptospirosis.pdf`, "Leptospirosis: casos y muertes", `semana ${D.lepto.semana}`, "Semanal", "Lectura del PDF"],
    ["Sala de EDA", `${C}shiny_eda_web/`, "Episodios de diarrea, hospitalizaciones y muertes", `semana ${D.eda.semana}`, "Semanal", "Descarga automática"],
    ["Camas ocupadas por dengue", "https://app.powerbi.com/view?r=eyJrIjoiODhjODhjN2ItMTFlYy00M2VjLWE2ZDAtNjAzODc1MzMwMmE1IiwidCI6Ijc5MDVjMWZjLTkzM2MtNDUyYS04YjgzLWIyZTU2NDU1ZDE2YSIsImMiOjR9", "Camas con pacientes de dengue, por tipo y región", fecha(D.camas.corte), "Diaria", "Lectura en pantalla"],
    ["Disponibilidad de camas", `${R}?op=3&niv=3&tbl=1`, "Camas totales y libres, vista «Lluvias»", fecha(D.camas.corte_libres), "Diaria", "Lectura en pantalla"],
    ["Egresos hospitalarios", `${R}?op=3&niv=3&tbl=4`, "Altas por diagnóstico", fecha(D.egresos.corte), "Mensual", "Lectura en pantalla"],
    ["Vacunación contra el dengue", `${R}?op=2&niv=9&tbl=6`, "Meta y dosis aplicadas por distrito", fecha(D.vacunas.corte), "Diaria", "Lectura en pantalla"],
  ];
  $("#t-fuentes").innerHTML = `<table class="tabla"><thead><tr><th>Tablero del Minsa</th><th>Qué aporta</th><th>Corte usado</th><th>Se actualiza</th><th>Cómo llega aquí</th></tr></thead><tbody>${filas.map((f) => `<tr><td><a href="${Obs.escapar(f[1])}" target="_blank" rel="noopener">${f[0]}</a></td>${f.slice(2).map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

/* ---------- Estado y dibujo ---------- */
const VISTAS = { panorama, dengue: tabDengue, lepto: tabLepto, eda: tabEda, hospitales: tabHospitales, fuentes: tabFuentes };
const cambiar = (parche) => { Object.assign(estado, parche); if (estado.ambito === "nacional") estado.region = NACIONAL; render(); };
// Elegir la misma región otra vez vuelve al total nacional
function elegir(r) { cambiar(r === estado.region ? { ambito: "nacional" } : { ambito: "regional", region: r }); }

function render() {
  controles.sincronizar(estado);
  for (const m of MODULOS) {
    $(`#m-${m}`).hidden = m !== estado.modulo;
    $(`#tab-${m}`).setAttribute("aria-selected", m === estado.modulo);
    $(`#tab-${m}`).tabIndex = m === estado.modulo ? 0 : -1;
  }
  VISTAS[estado.modulo]();
  Obs.escribirURL({ modulo: estado.modulo === "panorama" ? "" : estado.modulo, region: esNac(estado.region) ? "" : estado.region, ind: estado.ind === "dengue" ? "" : estado.ind, cama: estado.cama === "hosp" ? "" : estado.cama });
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
  if (REG.includes(p.get("region"))) Object.assign(estado, { ambito: "regional", region: p.get("region") });
  if (IND.some((i) => i.id === p.get("ind"))) estado.ind = p.get("ind");
  if (p.get("cama") === "uci") estado.cama = "uci";
  controles = Obs.controlesComunes($("#filtros"), { regiones: D.regiones, anios: [2026, 2026], comparar: false, periodo: false, alCambiar: cambiar });
  const pestanas = $(".modulos");
  pestanas.onclick = (e) => { const b = e.target.closest("[data-modulo]"); if (b) cambiar({ modulo: b.dataset.modulo }); };
  pestanas.onkeydown = (e) => {
    const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!paso) return;
    cambiar({ modulo: MODULOS[(MODULOS.indexOf(estado.modulo) + paso + MODULOS.length) % MODULOS.length] });
    $(`#tab-${estado.modulo}`).focus();
  };
  $("#matriz").onclick = (e) => { const b = e.target.closest("button"); if (b) b.dataset.ind ? cambiar({ ind: b.dataset.ind }) : elegir(b.dataset.region); };
  $("#c-cama").onclick = (e) => { if (e.target.dataset.cama) cambiar({ cama: e.target.dataset.cama }); };
  let espera, ancho = innerWidth;
  addEventListener("resize", () => { if (innerWidth === ancho) return; ancho = innerWidth; clearTimeout(espera); espera = setTimeout(render, 150); });
  render();
});
