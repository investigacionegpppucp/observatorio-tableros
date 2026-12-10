/* =========================================================
   mapa-distritos.js — mapa de casos por distrito (Leaflet 1.9)
   Todo el Perú: departamentos claros y una burbuja roja por distrito con casos.
   Una región: vuelo suave, todos sus distritos (relleno por incidencia), provincias
   con borde grueso, rótulos sin choques y globo al pasar el mouse.
   Uso:
     const m = new MapaDistritos("mapa", { geo, regiones: D.regiones, distritos: D.dengue.distritos,
                                           alElegirRegion: (cod) => ..., alElegirDistrito: (ubigeo) => ... });
     await m.mostrar("PIURA");   // o null para todo el Perú
     m.enfocar("200101");        // o null para quitar el resalte
     m.redimensionar();
   Al cambiar de región, si el archivo de distritos tarda más de ESPERA_VELO ms, el mapa se cubre con un esqueleto
   (clase md-cargando) y se avisa con alCargar(true|false); con caché o respuesta rápida no se muestra nada.
   Depende de Leaflet, Obs.fmtN y Obs.escapar; no usa teselas.
   ========================================================= */
(() => {
  const Obs = window.Obs || {};
  const COLOR = "#e2284d";
  const OPACIDAD = 0.75;
  const ESPERA_VELO = 150;      // ms: antes de eso la respuesta se considera inmediata y no hay esqueleto
  const TONOS = ["#eef1fd", "#dbe1fb", "#c3cdf9", "#a9b7f5"];
  const LIMITES_PERU = [[-18.4, -81.4], [-0.03, -68.6]];
  const LIMITES_LIMA = [[-12.52, -77.2], [-11.58, -76.62]];
  const PAISES = [
    { texto: "Ecuador", lat: -1.9, lon: -78.6, clase: "md-pais" },
    { texto: "Colombia", lat: 0.9, lon: -72.4, clase: "md-pais" },
    { texto: "Brasil", lat: -6.6, lon: -68.4, clase: "md-pais" },
    { texto: "Bolivia", lat: -16.2, lon: -67.4, clase: "md-pais" },
    { texto: "Chile", lat: -19.4, lon: -69.3, clase: "md-pais" },
    { texto: "Océano<br>Pacífico", lat: -7.6, lon: -81.6, clase: "md-mar" },
  ];
  const fmtN = (n, d = 0) => (Obs.fmtN ? Obs.fmtN(n, d) : Number(n).toLocaleString("es-PE", { maximumFractionDigits: d, minimumFractionDigits: d }));
  const esc = (s) => (Obs.escapar ? Obs.escapar(s) : String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]));
  const aDep = (r) => (r.startsWith("LIMA") ? "LIMA" : r);
  const movimientoReducido = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const archivo = (r) => `mapas/${r.replace(/ /g, "-")}.json`;
  const casosTxt = (n) => `${fmtN(n)} ${n === 1 ? "caso" : "casos"}`;

  // Medidor de texto para los rótulos
  const ctx = document.createElement("canvas").getContext("2d");
  const ancho = (texto, peso) => { ctx.font = `${peso} 14px Montserrat, "Segoe UI", system-ui, sans-serif`; return ctx.measureText(texto).width; };

  // Valor redondo (1, 2 o 5 por una potencia de 10) igual o menor que v
  const redondo = (v) => {
    if (v < 1) return 1;
    const p = 10 ** Math.floor(Math.log10(v)), m = v / p;
    return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  };

  class MapaDistritos {
    constructor(id, { geo, regiones = [], distritos = [], alElegirRegion = () => {}, alElegirDistrito = () => {}, alCargar = () => {} } = {}) {
      this.el = document.getElementById(id);
      this.geo = geo;
      this.alElegirRegion = alElegirRegion;
      this.alElegirDistrito = alElegirDistrito;
      this.alCargar = alCargar;
      this.nombres = new Map(regiones.map((r) => [r.region, r.nombre]));
      this.codigos = regiones.map((r) => r.region);
      // Un registro por distrito
      this.filas = distritos.map((d) => ({
        lat: d[0]?.[0], lon: d[0]?.[1], u: d[0]?.[2] ?? null, region: this.codigos[d[1]],
        provincia: d[2], nombre: d[3], casos: d[4] || 0, inc: d[5] || 0,
      }));
      this.porUbigeo = new Map(this.filas.filter((f) => f.u).map((f) => [f.u, f]));
      this.cache = new Map();
      this.vista = undefined;      // undefined = nada dibujado; null = Perú; texto = región
      this.token = 0;
      this.conVelo = false;
      this.foco = null;
      this.bocetos = new Map();

      this.el.classList.add("mapa-distritos");
      this.el.innerHTML =
        `<div class="md-marco"><div class="md-lienzo mapa-geo" role="application" aria-label="Mapa de casos por distrito"></div>` +
        `<button type="button" class="md-volver" hidden>Ver todo el Perú</button>` +
        `<div class="recuadro-lima md-lima"><span class="md-lima-tit">Lima y Callao</span><div class="mapa-lima"></div></div></div>` +
        `<div class="md-leyenda"></div><span class="md-sr" role="status" aria-live="polite"></span>`;
      this.estado = this.el.querySelector(".md-sr");
      this.marco = this.el.querySelector(".md-marco");
      this.btnVolver = this.el.querySelector(".md-volver");
      this.recuadro = this.el.querySelector(".md-lima");
      L.DomEvent.disableClickPropagation(this.btnVolver);
      this.btnVolver.addEventListener("click", () => this.alElegirRegion(null));

      this.mapa = this.crearMapa(this.el.querySelector(".md-lienzo"), { minZoom: 3, maxZoom: 14, zoomSnap: 0.1, zoomDelta: 1 });
      this.mapa.zoomControl.setPosition("topright");
      this.mapa.setView([-9.2, -75], 5, { animate: false });   // sin vista inicial Leaflet no recalcula el tamaño
      this.inicioBase();
      this.mapa.on("zoomend", () => { if (this.vista) this.rotular(); });

      this.lima = this.crearMapa(this.el.querySelector(".mapa-lima"), { dragging: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomControl: false, minZoom: 3, maxZoom: 14, zoomSnap: 0.1 });
      this.lima.setView([-12.05, -77], 9, { animate: false });
      this.inicioLima();

      // Si el contenedor estaba oculto al crearse, se ajusta cuando adquiere tamaño
      if (window.ResizeObserver) {
        this.ro = new ResizeObserver(() => this.redimensionar());
        this.ro.observe(this.marco);
      }
    }

    crearMapa(el, opciones) {
      const m = L.map(el, { attributionControl: false, scrollWheelZoom: false, ...opciones });
      for (const [n, z] of [["md-paises", 310], ["md-regiones", 320], ["md-dist", 330], ["md-prov", 340], ["md-burbujas", 360], ["md-rotulos", 370]]) {
        m.createPane(n).style.zIndex = z;
      }
      return m;
    }

    /* ---------- Base: países, departamentos y etiquetas ---------- */
    inicioBase() {
      const m = this.mapa;
      const tipo = (t) => ({ ...this.geo, features: this.geo.features.filter((f) => f.properties.tipo === t) });
      L.geoJSON(tipo("pais"), { pane: "md-paises", interactive: false, style: { fillColor: "#dfe4eb", fillOpacity: 1, color: "#ffffff", weight: 1 } }).addTo(m);
      this.capaRegiones = L.geoJSON(tipo("region"), {
        pane: "md-regiones",
        onEachFeature: (f, capa) => {
          const cod = aDep(f.properties.region);
          capa.bindTooltip(esc(this.nombres.get(cod) || cod), { sticky: true, direction: "top", className: "tip-mapa", offset: [0, -8] });
          capa.on({
            click: () => this.alElegirRegion(cod),
            mouseover: () => { capa.setStyle({ color: this.navy(), weight: 2.5 }); capa.bringToFront(); },
            mouseout: () => this.estiloRegion(capa),
          });
        },
      }).addTo(m);
      this.etiquetasPais = L.layerGroup(PAISES.map((e) => L.marker([e.lat, e.lon], {
        interactive: false, keyboard: false, pane: "md-paises",
        icon: L.divIcon({ className: e.clase, html: e.texto, iconSize: [120, 34], iconAnchor: [60, 17] }),
      }))).addTo(m);
      this.capaBurbujas = L.layerGroup().addTo(m);
      this.capaDetalle = L.layerGroup().addTo(m);
      this.capaRotulos = L.layerGroup().addTo(m);
    }

    inicioLima() {
      const m = this.lima;
      const cods = ["LIMA METROPOLITANA", "LIMA PROVINCIAS", "CALLAO"];
      L.geoJSON({ ...this.geo, features: this.geo.features.filter((f) => cods.includes(f.properties.region)) }, {
        pane: "md-regiones",
        style: { fillColor: "#fbfcfe", fillOpacity: 1, color: "#8c99b0", weight: 1 },
        onEachFeature: (f, capa) => capa.on("click", () => this.alElegirRegion(aDep(f.properties.region))),
      }).addTo(m);
      this.limaDetalle = L.layerGroup().addTo(m);
      this.limaBurbujas = L.layerGroup().addTo(m);
    }

    navy() { return Obs.tema?.().navy || "#042354"; }

    estiloRegion(capa) {
      const cod = aDep(capa.feature.properties.region);
      if (this.vista && cod === this.vista) {
        capa.setStyle({ fillOpacity: 0, opacity: 0 });
        capa.getElement()?.classList.remove("leaflet-interactive");
        capa.closeTooltip();
        return;
      }
      capa.getElement()?.classList.add("leaflet-interactive");
      if (this.vista) capa.setStyle({ fillColor: "#f4f6fa", fillOpacity: 0.5, color: "#c3ccda", weight: 0.8, opacity: 1 });
      else capa.setStyle({ fillColor: "#fbfcfe", fillOpacity: 1, color: "#8c99b0", weight: 1, opacity: 1 });
    }

    /* ---------- Datos ---------- */
    radio(casos, max, rmax) { return Math.max(4, Math.sqrt(casos / max) * rmax); }

    textoGlobo(f) {
      if (!f) return "";
      return `<strong>${esc(f.nombre)}</strong><br>Provincia de ${esc(f.provincia)}<br>${casosTxt(f.casos)}<br>${fmtN(f.inc, 1)} por 100 mil hab.`;
    }

    // Una burbuja por fila con casos; las grandes primero (debajo), las chicas al final (encima)
    burbujas(grupo, filas, max, rmax, escala = 1) {
      grupo.clearLayers();
      const orden = filas.filter((f) => f.casos > 0 && f.lat != null).sort((a, b) => b.casos - a.casos);
      const regional = !!this.vista;
      for (const f of orden) {
        const c = L.circleMarker([f.lat, f.lon], {
          pane: "md-burbujas", radius: Math.max(3, this.radio(f.casos, max, rmax) * escala), fillColor: COLOR, fillOpacity: OPACIDAD,
          color: "#ffffff", weight: 1, bubblingMouseEvents: false,
        });
        c.bindTooltip(this.textoGlobo(f), { direction: "top", className: "tip-mapa", offset: [0, -4] });
        c.on("click", () => {
          if (regional) this.elegirDistrito(f);
          else this.alElegirRegion(f.region);
        });
        c.on("mouseover", () => c.setStyle({ color: this.navy(), weight: 2 }));
        c.on("mouseout", () => c.setStyle({ color: "#ffffff", weight: 1 }));
        c._fila = f;
        grupo.addLayer(c);
      }
    }

    elegirDistrito(f) {
      if (f.u) { this.enfocar(f.u); this.alElegirDistrito(f.u); }
    }

    cargar(region) {
      if (!this.cache.has(region)) {
        this.cache.set(region, fetch(archivo(region)).then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.json();
        }).catch((e) => { this.cache.delete(region); throw e; }));
      }
      return this.cache.get(region);
    }

    /* ---------- API ---------- */
    // Esqueleto sobre el mapa (y aviso a la tabla de afuera) mientras baja el archivo de la región
    velo(si, region) {
      clearTimeout(this.tVelo);
      if (this.conVelo === si) return;
      this.conVelo = si;
      this.el.classList.toggle("md-cargando", si);
      this.el.setAttribute("aria-busy", si);
      this.estado.textContent = si ? `Cargando los distritos de ${this.nombres.get(region) || region}` : "";
      this.alCargar(si);
    }

    async mostrar(region = null) {
      region = region || null;
      const tk = ++this.token;
      let datos = null;
      clearTimeout(this.tVelo);
      if (region) {
        this.tVelo = setTimeout(() => { if (tk === this.token) this.velo(true, region); }, ESPERA_VELO);
        try { datos = await this.cargar(region); } catch (e) { datos = null; }
        if (tk !== this.token) return;       // llegó otra llamada: gana la última (ella quita el velo)
      }
      this.velo(false);
      this.redimensionarMapas();
      const previa = this.vista;
      const tamano = this.mapa.getSize();
      if (!tamano.x || !tamano.y) {          // contenedor oculto: se completa al tener tamaño
        this.pendiente = true;
        this.vista = region;
        this.dibujar(region, datos, false);
        return;
      }
      this.pendiente = false;
      const volar = previa !== undefined;
      this.vista = region;
      this.dibujar(region, datos, volar);
    }

    dibujar(region, datos, volar) {
      const m = this.mapa;
      this.capaRegiones.eachLayer((c) => this.estiloRegion(c));
      this.capaDetalle.clearLayers();
      this.capaRotulos.clearLayers();
      this.limites = null;
      this.boceto = null;
      this.btnVolver.hidden = !region;
      const conLima = region === "LIMA" && !!datos;      // la capital se amplía en el recuadro
      this.recuadro.hidden = !!region && !conLima;
      this.recuadro.classList.toggle("md-lima-grande", conLima);
      this.recuadro.querySelector(".md-lima-tit").textContent = conLima ? "Lima Metropolitana" : "Lima y Callao";
      this.limaDetalle.clearLayers();
      this.limitesLima = LIMITES_LIMA;
      const k = this.mapa.getSize().x && this.mapa.getSize().x < 480 ? 0.6 : 1;      // celular: burbujas menores
      if (region) m.removeLayer(this.etiquetasPais); else this.etiquetasPais.addTo(m);

      let limites;
      if (!region) {
        const max = Math.max(1, ...this.filas.map((f) => f.casos));
        this.max = max; const rmax = 30 * k; this.rmax = rmax;
        this.burbujas(this.capaBurbujas, this.filas, max, rmax);
        this.burbujas(this.limaBurbujas, this.filas.filter((f) => f.lat != null && f.lat > LIMITES_LIMA[0][0] && f.lat < LIMITES_LIMA[1][0] && f.lon > LIMITES_LIMA[0][1] && f.lon < LIMITES_LIMA[1][1]), max, rmax, 0.8);
        this.lima.invalidateSize({ animate: false });
        this.lima.fitBounds(LIMITES_LIMA, { padding: [2, 2], animate: false });
        limites = LIMITES_PERU;
        this.leyenda(max, rmax, null);
      } else {
        this.limaBurbujas.clearLayers();
        const filas = this.filas.filter((f) => f.region === region);
        const max = Math.max(1, ...filas.map((f) => f.casos));
        const rmax = (conLima ? 18 : 34) * k;
        this.max = max; this.rmax = rmax;
        const cortes = this.cortes(filas);
        if (datos) this.dibujarDetalle(datos, cortes);
        this.burbujas(this.capaBurbujas, filas, max, rmax);
        if (conLima) this.ampliarLima(datos, filas, max, rmax);
        this.rotulosPendientes = { filas, datos };
        // Límites: los distritos; si falta el archivo, los polígonos toscos de la región
        let b = datos ? this.capaDetalle.getLayers()[0]?.getBounds?.() : null;
        if (!b || !b.isValid()) {
          b = null;
          this.capaRegiones.eachLayer((c) => { if (aDep(c.feature.properties.region) === region) b = b ? b.extend(c.getBounds()) : L.latLngBounds(c.getBounds().getSouthWest(), c.getBounds().getNorthEast()); });
        }
        limites = b;
        this.leyenda(max, rmax, cortes);
      }
      this.aplicarFoco();
      if (!limites) return;
      this.limites = limites;
      const op = this.margenes();
      const alTerminar = () => this.rotular();
      if (!m.getSize().x) return;
      if (volar && !movimientoReducido()) {
        m.once("moveend", alTerminar);
        m.flyToBounds(limites, { ...op, duration: 0.7 });
      } else {
        m.fitBounds(limites, { ...op, animate: false });
        alTerminar();
      }
    }

    // Deja libres el botón de volver (arriba) y, en Lima, el recuadro (izquierda)
    margenes() {
      if (!this.vista) return { padding: [20, 20] };
      const lima = this.vista === "LIMA" && !this.recuadro.hidden;
      return { paddingTopLeft: [lima ? Math.round(this.mapa.getSize().x * 0.34) : 20, 64], paddingBottomRight: [20, 20] };
    }

    ampliarLima(datos, filas, max, rmax) {
      const deLima = { ...datos.distritos, features: datos.distritos.features.filter((f) => f.properties.p === "Lima") };
      const capa = L.geoJSON(deLima, {
        pane: "md-dist", style: this.estiloBase,
        onEachFeature: (f, c) => {
          const d = this.porUbigeo.get(f.properties.u) || { nombre: f.properties.n, provincia: "Lima", casos: 0, inc: 0, u: f.properties.u };
          c.bindTooltip(this.textoGlobo(d), { sticky: true, direction: "top", className: "tip-mapa", offset: [0, -8] });
          c.on("click", () => this.elegirDistrito(d));
        },
      });
      this.limaDetalle.addLayer(capa);
      this.burbujas(this.limaBurbujas, filas.filter((f) => f.provincia === "Lima"), max, rmax);
      this.limitesLima = capa.getBounds();
      this.lima.invalidateSize({ animate: false });
      this.lima.fitBounds(this.limitesLima, { padding: [4, 4], animate: false });
    }

    // Cortes por cuantiles de la incidencia de los distritos con casos
    cortes(filas) {
      const v = filas.filter((f) => f.casos > 0).map((f) => f.inc).sort((a, b) => a - b);
      if (!v.length) return { cortes: [], min: 0, max: 0 };
      const q = (p) => v[Math.floor(p * (v.length - 1))];
      const cs = [q(0.25), q(0.5), q(0.75)];
      return { cortes: cs, min: v[0], max: v[v.length - 1] };
    }
    tono(inc, cortes) {
      const cs = cortes.cortes;
      return TONOS[cs.filter((c) => inc >= c && c > cortes.min).length] ?? TONOS[0];
    }

    dibujarDetalle(datos, cortes) {
      this.poligonos = new Map();
      const estiloBase = (f) => {
        const d = this.porUbigeo.get(f.properties.u);
        return { fillColor: d && d.casos > 0 ? this.tono(d.inc, cortes) : "#ffffff", fillOpacity: 1, color: "#8f9dbb", weight: 0.7, opacity: 0.9 };
      };
      this.estiloBase = estiloBase;
      const capaD = L.geoJSON(datos.distritos, {
        pane: "md-dist", style: estiloBase,
        onEachFeature: (f, capa) => {
          const u = f.properties.u;
          const d = this.porUbigeo.get(u) || { nombre: f.properties.n, provincia: f.properties.p, casos: 0, inc: 0, u };
          this.poligonos.set(u, capa);
          capa.bindTooltip(this.textoGlobo(d), { sticky: true, direction: "top", className: "tip-mapa", offset: [0, -8] });
          capa.on({
            click: () => this.elegirDistrito({ ...d, u }),
            mouseover: () => { if (u !== this.foco) capa.setStyle({ color: this.navy(), weight: 1.8 }); },
            mouseout: () => { if (u !== this.foco) capa.setStyle(estiloBase(f)); },
          });
        },
      });
      this.capaDetalle.addLayer(capaD);
      this.capaDetalle.addLayer(L.geoJSON(datos.provincias, {
        pane: "md-prov", interactive: false,
        style: { fill: false, color: this.navy(), weight: 2.4, opacity: 0.85, lineJoin: "round" },
      }));
    }

    /* ---------- Rótulos con detección simple de colisiones ---------- */
    rotular() {
      this.capaRotulos.clearLayers();
      const m = this.mapa;
      const dato = this.rotulosPendientes;
      if (!this.vista || !dato) return;
      const tam = m.getSize();
      if (!tam.x) return;
      const ocupados = [];
      const choca = (r) => ocupados.some((o) => r.x1 < o.x2 && r.x2 > o.x1 && r.y1 < o.y2 && r.y2 > o.y1);
      const dentro = (r) => r.x1 >= 4 && r.y1 >= 4 && r.x2 <= tam.x - 4 && r.y2 <= tam.y - 4;
      const poner = (texto, lat, lon, clase, peso, bajo) => {
        const p = m.latLngToContainerPoint([lat, lon]);
        const w = ancho(texto, peso) + 4, h = 18;
        const y1 = bajo ? p.y + bajo : p.y - h / 2;
        const r = { x1: p.x - w / 2, x2: p.x + w / 2, y1, y2: y1 + h };
        if (!dentro(r) || choca(r)) return false;
        ocupados.push(r);
        L.marker([lat, lon], {
          pane: "md-rotulos", interactive: false, keyboard: false,
          icon: L.divIcon({ className: `md-rotulo ${clase}`, html: `<span style="${bajo ? `margin-top:${bajo}px` : ""}">${esc(texto)}</span>`, iconSize: [0, 0] }),
        }).addTo(this.capaRotulos);
        return true;
      };
      // 1. Los tres distritos con más casos (se ponen debajo de la burbuja)
      const top = dato.filas.filter((f) => f.casos > 0 && f.lat != null && !(this.vista === "LIMA" && f.provincia === "Lima")).sort((a, b) => b.casos - a.casos).slice(0, 3);
      for (const f of top) poner(f.nombre, f.lat, f.lon, "md-rot-dist", 700, this.radio(f.casos, this.max, this.rmax) + 2);
      // 2. Provincias, de más a menos casos, solo si caben
      if (dato.datos) {
        const casosProv = new Map();
        for (const f of dato.filas) casosProv.set(f.provincia, (casosProv.get(f.provincia) || 0) + f.casos);
        const provs = [...dato.datos.provincias.features].map((f) => f.properties)
          .sort((a, b) => (casosProv.get(b.n) || 0) - (casosProv.get(a.n) || 0));
        for (const p of provs) poner(p.n, p.c[0], p.c[1], "md-rot-prov", 600, 0);
      }
    }

    enfocar(ubigeo) {
      this.foco = ubigeo || null;
      this.aplicarFoco();
    }

    aplicarFoco() {
      // Quita el resalte anterior
      if (this.polFoco) { const f = this.polFoco; this.polFoco = null; f.setStyle(this.estiloBase?.(f.feature) ?? {}); }
      this.bubFoco?.setStyle({ color: "#ffffff", weight: 1 });
      this.bubFoco = null;
      this.limaFoco?.setStyle({ color: "#ffffff", weight: 1 });
      this.limaFoco = null;
      if (this.globoFoco) { this.globoFoco.remove(); this.globoFoco = null; }
      const u = this.foco;
      if (!u) return;
      const d = this.porUbigeo.get(u);
      const pol = this.poligonos?.get(u);
      if (pol && this.vista) {
        pol.setStyle({ color: this.navy(), weight: 3, opacity: 1 });
        pol.bringToFront();
        this.polFoco = pol;
      }
      let punto = d?.lat != null ? L.latLng(d.lat, d.lon) : pol?.getBounds().getCenter();
      if (!punto) return;
      this.capaBurbujas.eachLayer((c) => { if (c._fila?.u === u) { this.bubFoco = c; c.setStyle({ color: this.navy(), weight: 3 }); c.bringToFront(); } });
      this.limaBurbujas.eachLayer((c) => { if (c._fila?.u === u) { this.limaFoco = c; c.setStyle({ color: this.navy(), weight: 3 }); c.bringToFront(); } });
      const f = d || (pol ? { nombre: pol.feature.properties.n, provincia: pol.feature.properties.p, casos: 0, inc: 0 } : null);
      if (!f) return;
      this.globoFoco = L.tooltip({ permanent: true, direction: "top", className: "tip-mapa md-globo", offset: [0, -8], interactive: false })
        .setLatLng(punto).setContent(this.textoGlobo(f)).addTo(this.mapa);
      if (this.vista && this.mapa.getSize().x && !this.mapa.getBounds().pad(-0.12).contains(punto)) this.mapa.panTo(punto, { animate: !movimientoReducido() });
    }

    redimensionarMapas() {
      this.mapa.invalidateSize({ animate: false });
      if (!this.recuadro.hidden) this.lima.invalidateSize({ animate: false });
    }

    redimensionar() {
      const antes = this.mapa.getSize();
      this.redimensionarMapas();
      const t = this.mapa.getSize();
      if (!t.x || !t.y) return;
      if (this.pendiente && this.vista !== undefined) {
        this.pendiente = false;
        this.mapa.fitBounds(this.limites || LIMITES_PERU, { ...this.margenes(), animate: false });
        if (!this.recuadro.hidden) this.lima.fitBounds(this.limitesLima || LIMITES_LIMA, { padding: [2, 2], animate: false });
        this.rotular();
      } else if (antes.x !== t.x || antes.y !== t.y) {
        if (this.limites) this.mapa.fitBounds(this.limites, { ...this.margenes(), animate: false });
        if (!this.recuadro.hidden) this.lima.fitBounds(this.limitesLima || LIMITES_LIMA, { padding: [2, 2], animate: false });
        this.rotular();
      }
    }

    /* ---------- Leyenda ---------- */
    leyenda(max, rmax, cortes) {
      const v3 = redondo(max);
      const vals = [...new Set([redondo(v3 / 25), redondo(v3 / 5), v3])].filter((v) => v >= 1 && (v === v3 || Math.sqrt(v / max) * rmax >= 4)).sort((a, b) => a - b);
      const rs = vals.map((v) => this.radio(v, max, rmax));
      const R = Math.max(...rs), W = 2 * R + 2;
      const circulos = vals.map((v, i) => {
        const r = rs[i];
        return `<span class="md-ref"><svg width="${W}" height="${W}" viewBox="0 0 ${W} ${W}" aria-hidden="true"><circle cx="${W / 2}" cy="${W - r - 1}" r="${r}" fill="${COLOR}" fill-opacity="${OPACIDAD}" stroke="#ffffff" stroke-width="1"/></svg><b>${fmtN(v)}</b></span>`;
      }).join("");
      let tonos = "";
      if (cortes) {
        const cs = cortes.cortes;
        let items;
        if (!cs.length) items = [];
        else {
          const lim = [cortes.min, ...cs, cortes.max];
          items = TONOS.map((t, i) => {
            const a = lim[i], b = lim[i + 1];
            const txt = i === 3 ? `${fmtN(a)} o más` : i === 0 ? `Menos de ${fmtN(b)}` : `${fmtN(a)} a ${fmtN(b)}`;
            return `<span class="md-tono"><i style="background:${t}"></i>${txt}</span>`;
          });
        }
        tonos = `<div class="md-bloque"><p class="md-tit">Casos por 100 mil habitantes</p><div class="md-tonos">${items.join("")}<span class="md-tono"><i style="background:#fff"></i>Sin casos</span></div></div>`;
      }
      this.el.querySelector(".md-leyenda").innerHTML =
        `<div class="md-bloque"><p class="md-tit">Casos en 2026</p><div class="md-refs">${circulos}</div></div>${tonos}`;
    }
  }

  window.MapaDistritos = MapaDistritos;
})();
