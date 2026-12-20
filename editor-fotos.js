/* ══════════════ EDITOR DE FOTOS (pedido de Luis, 17-dic) ══════════════
   Un "paint" básico para las fotos de las fichas: recortar, girar, dibujar a
   mano alzada y poner notas escritas. Funciona con el dedo y con el mouse.

   Uso:  const blob = await editarFoto(url, { titulo:'Registro fotográfico 1' })
         blob es la foto editada (JPEG) o null si se canceló o no hubo cambios.
   Quien llama sube el archivo y guarda la original aparte: aquí no se sube nada.

   Los trazos y las notas se guardan como una lista mientras se edita (así se
   pueden deshacer); al girar o recortar se "pegan" a la imagen.

   18-dic (Luis): formas (óvalo, rectángulo, flecha) y la herramienta Mover:
   se toca una nota o un dibujo, se arrastra, se agranda desde las esquinas
   o se quita solo esa pieza. Con { marca:'texto' } se muestra una marca de
   agua encima mientras se edita (no queda en la foto guardada). */
(function(){
  const COLORES = [['#e53935','Rojo'],['#fdd835','Amarillo'],['#43a047','Verde'],['#ffffff','Blanco'],['#111111','Negro']]
  const LADO_MAX = 1600            // lo que se sube nunca pasa de esto (las fotos ya llegan a 1400)

  let ed = null                    // el estado de la edición abierta
  let dom = null

  function css(){
    const s = document.createElement('style')
    s.textContent = `
.ef-ov{position:fixed;inset:0;z-index:1500;background:#16181c;display:none;flex-direction:column;color:#fff;
  font-family:inherit;user-select:none;-webkit-user-select:none}
.ef-ov.open{display:flex}
.ef-sup{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#0e0f12}
.ef-tit{flex:1;text-align:center;font-size:.85rem;opacity:.85;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ef-ov button{font-family:inherit;cursor:pointer;border:none;border-radius:9px;font-size:13px;padding:9px 14px;
  letter-spacing:0;text-transform:none;line-height:1.2;min-height:0;width:auto;margin:0;box-shadow:none;
  background:rgba(255,255,255,.12);color:#fff;-webkit-tap-highlight-color:transparent}
.ef-ov button:disabled{opacity:.35;cursor:default}
.ef-ov button.ef-prim{background:#C5A467;color:#fff;font-weight:700}
.ef-ov button.ef-on{background:#fff;color:#16181c;font-weight:700}
.ef-lienzo{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:10px;overflow:hidden;position:relative}
.ef-marca{position:absolute;inset:0;pointer-events:none;display:none}
.ef-formas{display:flex;gap:6px;align-items:center}
.ef-ov button.ef-quitar{background:#c62828}
.ef-lienzo canvas{touch-action:none;display:block;box-shadow:0 2px 18px rgba(0,0,0,.5);background:#000}
.ef-cargando{font-size:.9rem;opacity:.8}
.ef-barra{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;padding:8px 10px;background:#0e0f12}
.ef-herr button{min-width:44px}
.ef-opc{border-top:1px solid rgba(255,255,255,.08);align-items:center}
.ef-ov .ef-color{width:30px;height:30px;flex:none;padding:0 !important;border-radius:50% !important;border:2px solid rgba(255,255,255,.35) !important}
.ef-ov .ef-color.ef-on{outline:3px solid #C5A467;outline-offset:2px}
.ef-sep{width:1px;align-self:stretch;background:rgba(255,255,255,.15);margin:0 4px}
.ef-texto{display:none;gap:8px;padding:8px 10px;background:#0e0f12;align-items:center}
.ef-texto.open{display:flex}
.ef-texto input{flex:1;min-width:0;font:inherit;font-size:16px;padding:9px 12px;border-radius:9px;border:none;outline:none}
.ef-ayuda{font-size:.75rem;opacity:.7;text-align:center;padding:0 10px 8px;background:#0e0f12}
@media(max-width:600px){
  .ef-ov button{padding:8px 9px;font-size:12px}
  .ef-barra{gap:4px;padding:7px 3px}
  .ef-herr button{padding:8px 7px}
  .ef-herr .ef-sep,.ef-herr .ef-txt{display:none}
  .ef-herr button{min-width:36px}
  .ef-sup button{padding:8px 11px}
}`
    document.head.appendChild(s)
  }

  function crear(){
    css()
    const o = document.createElement('div')
    o.className = 'ef-ov'
    o.innerHTML = `
      <div class="ef-sup">
        <button data-a="cancelar">Cancelar</button>
        <div class="ef-tit"></div>
        <button data-a="guardar" class="ef-prim">Guardar foto</button>
      </div>
      <div class="ef-lienzo"><span class="ef-cargando">Cargando la foto…</span><canvas style="display:none"></canvas><div class="ef-marca"></div></div>
      <div class="ef-texto">
        <input type="text" maxlength="80" placeholder="Escribe la nota y toca Poner" enterkeyhint="done" />
        <button data-a="poner" class="ef-prim">Poner</button>
        <button data-a="notexto">✕</button>
      </div>
      <div class="ef-ayuda"></div>
      <div class="ef-barra ef-herr">
        <button data-h="dibujar" title="Dibujar a mano alzada">✏️ Dibujar</button>
        <button data-h="forma" title="Círculo, rectángulo o flecha">⭕ Forma</button>
        <button data-h="texto" title="Poner una nota escrita">🅣 Nota</button>
        <button data-h="mover" title="Mover, agrandar o quitar una nota o un dibujo">✋ Mover</button>
        <button data-h="recortar" title="Recortar">✂️ Recortar</button>
        <span class="ef-sep"></span>
        <button data-a="izq" title="Girar a la izquierda">↺</button>
        <button data-a="der" title="Girar a la derecha">↻</button>
        <span class="ef-sep"></span>
        <button data-a="deshacer" title="Deshacer">↶<span class="ef-txt"> Deshacer</span></button>
      </div>
      <div class="ef-barra ef-opc">
        <span class="ef-formas">
          <button data-f="ovalo" title="Óvalo o círculo">⬭ Óvalo</button>
          <button data-f="rect" title="Rectángulo">▭ Rectángulo</button>
          <button data-f="flecha" title="Flecha">➜ Flecha</button>
          <span class="ef-sep"></span>
        </span>
        <button data-a="quitar" class="ef-quitar" title="Quitar lo marcado">🗑 Quitar</button>
        ${COLORES.map(([c, n]) => `<button class="ef-color" data-c="${c}" title="${n}" style="background:${c}"></button>`).join('')}
        <span class="ef-sep"></span>
        <button data-g="fino">Fino</button>
        <button data-g="grueso">Grueso</button>
      </div>
      <div class="ef-barra ef-recorte" style="display:none">
        <button data-a="norecortar">Cancelar recorte</button>
        <button data-a="recortar" class="ef-prim">Aplicar recorte</button>
      </div>`
    document.body.appendChild(o)
    dom = { ov:o, cv:o.querySelector('canvas'), carga:o.querySelector('.ef-cargando'), tit:o.querySelector('.ef-tit'),
      texto:o.querySelector('.ef-texto'), input:o.querySelector('.ef-texto input'), ayuda:o.querySelector('.ef-ayuda'),
      opc:o.querySelector('.ef-opc'), herr:o.querySelector('.ef-herr'), rec:o.querySelector('.ef-recorte'),
      lienzo:o.querySelector('.ef-lienzo'), cancelar:o.querySelector('[data-a="cancelar"]'),
      marca:o.querySelector('.ef-marca'), formas:o.querySelector('.ef-formas'), quitar:o.querySelector('[data-a="quitar"]') }

    o.addEventListener('click', e => {
      const b = e.target.closest('button'); if(!b || !ed) return
      if(b.dataset.h) return herramienta(b.dataset.h)
      /* el color y el grosor también cambian lo que está marcado */
      if(b.dataset.c){ ed.color = b.dataset.c; cambiarSel(x => { x.color = ed.color }); pintarBotones(); return }
      if(b.dataset.g){
        ed.grueso = b.dataset.g === 'grueso'
        const s = ed.sel != null && ed.ops[ed.sel]
        if(s && s.t !== 'texto') cambiarSel(x => { x.ancho = anchoTrazo() })
        pintarBotones(); return
      }
      if(b.dataset.f){ ed.forma = b.dataset.f; if(ed.herr !== 'forma') herramienta('forma'); else pintarBotones(); return }
      const a = b.dataset.a
      if(a === 'quitar') return quitarSel()
      if(a === 'cancelar') cancelar()
      else if(a === 'guardar') guardar()
      else if(a === 'izq') girar(-1)
      else if(a === 'der') girar(1)
      else if(a === 'deshacer') deshacer()
      else if(a === 'poner') ponerTexto()
      else if(a === 'notexto') cerrarTexto()
      else if(a === 'recortar') aplicarRecorte()
      else if(a === 'norecortar') herramienta('dibujar')
    })
    dom.input.addEventListener('keydown', e => {
      if(e.key === 'Enter'){ e.preventDefault(); ponerTexto() }
      if(e.key === 'Escape'){ e.preventDefault(); cerrarTexto() }
    })
    document.addEventListener('keydown', e => {
      if(!ed || !dom.ov.classList.contains('open') || e.target === dom.input) return
      if(e.key === 'Escape') cancelar()
      if((e.key === 'Delete' || e.key === 'Backspace') && ed.sel != null){ e.preventDefault(); quitarSel() }
      if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'){ e.preventDefault(); deshacer() }
    })
    dom.cv.addEventListener('pointerdown', abajo)
    dom.cv.addEventListener('pointermove', mueve)
    dom.cv.addEventListener('pointerup', arriba)
    dom.cv.addEventListener('pointercancel', arriba)
    /* con marca de agua, sin «Guardar imagen como» del clic derecho */
    dom.cv.addEventListener('contextmenu', e => { if(ed && ed.marca) e.preventDefault() })
    window.addEventListener('resize', () => { if(ed && ed.base) ajustar() })
  }

  /* ── abrir y cerrar ── */
  function editarFoto(url, opciones){
    if(!dom) crear()
    if(ed && ed.resolver) ed.resolver(null)
    const o = opciones || {}
    return new Promise(resolve => {
      ed = { resolver:resolve, base:null, ops:[], hist:[], herr:'dibujar', color:COLORES[0][0], grueso:false,
             trazo:null, notaEn:null, corte:null, arrastre:null, confirmaSalir:0,
             sel:null, forma:'ovalo', marca:o.marca || '' }
      dom.tit.textContent = o.titulo || 'Editar foto'
      dom.marca.style.display = ed.marca ? 'block' : 'none'
      if(ed.marca) dom.marca.style.backgroundImage = fondoMarca(ed.marca)
      dom.cancelar.textContent = 'Cancelar'
      dom.cv.style.display = 'none'
      dom.carga.style.display = ''
      dom.carga.textContent = 'Cargando la foto…'
      cerrarTexto()
      dom.ov.classList.add('open')
      document.documentElement.style.overflow = 'hidden'
      herramienta('dibujar')
      cargar(url).then(c => {
        if(!ed) return
        ed.base = c
        dom.carga.style.display = 'none'
        dom.cv.style.display = ''
        dibujar(); ajustar()
      }).catch(e => {
        console.error('editor de fotos:', e)
        dom.carga.textContent = 'No se pudo abrir la foto. Revisa la conexión y vuelve a intentar.'
      })
    })
  }
  function cerrar(blob){
    const r = ed && ed.resolver
    ed = null
    dom.ov.classList.remove('open')
    document.documentElement.style.overflow = ''
    if(r) r(blob || null)
  }
  function cancelar(){
    if(!ed) return
    /* con cambios, se pide un segundo toque para no perderlos sin querer */
    if(ed.hist.length && Date.now() - ed.confirmaSalir > 3000){
      ed.confirmaSalir = Date.now()
      dom.cancelar.textContent = '¿Descartar cambios? Toca otra vez'
      setTimeout(() => { if(dom) dom.cancelar.textContent = 'Cancelar' }, 3000)
      return
    }
    dom.cancelar.textContent = 'Cancelar'
    cerrar(null)
  }
  function guardar(){
    if(!ed || !ed.base) return
    if(ed.herr === 'recortar') aplicarRecorte()
    if(!ed.hist.length){ cerrar(null); return }
    let c = componer()
    const lado = Math.max(c.width, c.height)
    if(lado > LADO_MAX){
      const k = LADO_MAX / lado, r = lienzo(Math.round(c.width * k), Math.round(c.height * k))
      r.getContext('2d').drawImage(c, 0, 0, r.width, r.height); c = r
    }
    c.toBlob(b => cerrar(b), 'image/jpeg', 0.86)
  }

  /* la foto se baja como archivo para poder dibujarla (si se pidiera directo,
     el navegador no deja exportar el lienzo) */
  async function cargar(url){
    const r = await fetch(url, { cache:'no-store' })
    if(!r.ok) throw new Error('HTTP ' + r.status)
    const blob = await r.blob()
    const img = await new Promise((ok, mal) => {
      const i = new Image(), u = URL.createObjectURL(blob)
      i.onload = () => { URL.revokeObjectURL(u); ok(i) }
      i.onerror = () => { URL.revokeObjectURL(u); mal(new Error('imagen no válida')) }
      i.src = u
    })
    const k = Math.min(1, LADO_MAX / Math.max(img.naturalWidth, img.naturalHeight))
    const c = lienzo(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k))
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return c
  }

  /* ── dibujo ── */
  function lienzo(w, h){ const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
  const lado = () => Math.max(ed.base.width, ed.base.height)
  const anchoTrazo = () => lado() * (ed.grueso ? 0.014 : 0.006)
  const tamTexto = () => lado() * (ed.grueso ? 0.065 : 0.042)
  const claro = c => ['#ffffff','#fdd835'].includes(c)
  const fuente = tam => '700 ' + tam + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
  const punta = o => Math.max(o.ancho * 3.5, lado() * 0.025)
  const clonar = o => JSON.parse(JSON.stringify(o))
  /* la marca de agua: el texto repetido en diagonal, como fondo de un div */
  function fondoMarca(txt){
    const t = String(txt).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
    const w = Math.round(String(txt).length * 9 + 80)
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="170">' +
      '<text x="20" y="100" transform="rotate(-24 ' + (w / 2) + ' 85)" font-family="sans-serif" font-size="16" font-weight="600" ' +
      'fill="rgba(255,255,255,.30)" stroke="rgba(0,0,0,.22)" stroke-width=".6">' + t + '</text></svg>'
    return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")'
  }

  function pintarOps(ctx, ops){
    ops.forEach(o => {
      if(o.t === 'linea'){
        ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = o.ancho
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'
        if(o.pts.length === 1){
          ctx.beginPath(); ctx.arc(o.pts[0][0], o.pts[0][1], o.ancho / 2, 0, Math.PI * 2); ctx.fill(); return
        }
        ctx.beginPath(); ctx.moveTo(o.pts[0][0], o.pts[0][1])
        for(let i = 1; i < o.pts.length - 1; i++){
          const mx = (o.pts[i][0] + o.pts[i+1][0]) / 2, my = (o.pts[i][1] + o.pts[i+1][1]) / 2
          ctx.quadraticCurveTo(o.pts[i][0], o.pts[i][1], mx, my)
        }
        const u = o.pts[o.pts.length - 1]; ctx.lineTo(u[0], u[1]); ctx.stroke()
      } else if(o.t === 'ovalo' || o.t === 'rect' || o.t === 'flecha'){
        ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = o.ancho
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'
        const x = Math.min(o.x1, o.x2), y = Math.min(o.y1, o.y2), w = Math.abs(o.x2 - o.x1), h = Math.abs(o.y2 - o.y1)
        ctx.beginPath()
        if(o.t === 'ovalo'){ ctx.ellipse(x + w / 2, y + h / 2, Math.max(w / 2, .5), Math.max(h / 2, .5), 0, 0, Math.PI * 2); ctx.stroke() }
        else if(o.t === 'rect'){ ctx.rect(x, y, w, h); ctx.stroke() }
        else {
          const ang = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), pu = punta(o)
          ctx.moveTo(o.x1, o.y1)
          ctx.lineTo(o.x2 - Math.cos(ang) * pu * .7, o.y2 - Math.sin(ang) * pu * .7); ctx.stroke()
          ctx.beginPath(); ctx.moveTo(o.x2, o.y2)
          ctx.lineTo(o.x2 - pu * Math.cos(ang - .42), o.y2 - pu * Math.sin(ang - .42))
          ctx.lineTo(o.x2 - pu * Math.cos(ang + .42), o.y2 - pu * Math.sin(ang + .42))
          ctx.closePath(); ctx.fill()
        }
      } else if(o.t === 'texto'){
        ctx.font = fuente(o.tam)
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
        ctx.lineWidth = o.tam / 5; ctx.strokeStyle = claro(o.color) ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.9)'
        ctx.strokeText(o.txt, o.x, o.y)
        ctx.fillStyle = o.color; ctx.fillText(o.txt, o.x, o.y)
      }
    })
  }
  function componer(){
    const c = lienzo(ed.base.width, ed.base.height), ctx = c.getContext('2d')
    ctx.drawImage(ed.base, 0, 0); pintarOps(ctx, ed.ops)
    return c
  }
  function dibujar(){
    if(!ed || !ed.base) return
    const cv = dom.cv
    if(cv.width !== ed.base.width || cv.height !== ed.base.height){ cv.width = ed.base.width; cv.height = ed.base.height }
    const ctx = cv.getContext('2d')
    ctx.clearRect(0, 0, cv.width, cv.height)
    ctx.drawImage(ed.base, 0, 0)
    pintarOps(ctx, ed.trazo ? ed.ops.concat([ed.trazo]) : ed.ops)
    /* lo marcado: recuadro punteado y una manilla en cada esquina */
    if(ed.sel != null && ed.ops[ed.sel] && ed.herr !== 'recortar'){
      const b = caja(ed.ops[ed.sel]), px = escalaPx(), s = 13 * px
      ctx.save()
      ctx.lineWidth = 1.5 * px; ctx.setLineDash([6 * px, 5 * px])
      ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeRect(b.x, b.y, b.w, b.h)
      ctx.lineDashOffset = 5.5 * px; ctx.strokeStyle = '#fff'; ctx.strokeRect(b.x, b.y, b.w, b.h)
      ctx.setLineDash([]); ctx.fillStyle = '#C5A467'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * px
      esquinas(b).forEach(([x, y]) => { ctx.fillRect(x - s / 2, y - s / 2, s, s); ctx.strokeRect(x - s / 2, y - s / 2, s, s) })
      ctx.restore()
    }
    if(ed.herr === 'recortar' && ed.corte){
      const r = ed.corte, w = cv.width, h = cv.height
      ctx.fillStyle = 'rgba(0,0,0,.55)'
      ctx.fillRect(0, 0, w, r.y); ctx.fillRect(0, r.y + r.h, w, h - r.y - r.h)
      ctx.fillRect(0, r.y, r.x, r.h); ctx.fillRect(r.x + r.w, r.y, w - r.x - r.w, r.h)
      const px = escalaPx()
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * px; ctx.strokeRect(r.x, r.y, r.w, r.h)
      /* tercios, como en la cámara del celular */
      ctx.lineWidth = 1 * px; ctx.strokeStyle = 'rgba(255,255,255,.45)'
      for(let i = 1; i < 3; i++){
        ctx.beginPath(); ctx.moveTo(r.x + r.w * i / 3, r.y); ctx.lineTo(r.x + r.w * i / 3, r.y + r.h); ctx.stroke()
        ctx.beginPath(); ctx.moveTo(r.x, r.y + r.h * i / 3); ctx.lineTo(r.x + r.w, r.y + r.h * i / 3); ctx.stroke()
      }
      /* esquinas en L, hacia adentro, para que se vean aunque el recuadro toque el borde */
      /* con borde oscuro, para que se vean también sobre fondos claros */
      const L = 28 * px, g = 6 * px
      ctx.fillStyle = '#C5A467'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 1.5 * px
      esquinas(r).forEach(([x, y], i) => {
        const dx = i % 2 ? -1 : 1, dy = i < 2 ? 1 : -1
        const a = [dx > 0 ? x : x - L, dy > 0 ? y : y - g, L, g], b = [dx > 0 ? x : x - g, dy > 0 ? y : y - L, g, L]
        ctx.strokeRect(...a); ctx.strokeRect(...b); ctx.fillRect(...a); ctx.fillRect(...b)
      })
    }
  }
  /* cuántos pixeles de la foto mide un pixel de pantalla */
  function escalaPx(){ const b = dom.cv.getBoundingClientRect(); return b.width ? dom.cv.width / b.width : 1 }
  function ajustar(){
    const caja = dom.lienzo.getBoundingClientRect()
    const aw = Math.max(50, caja.width - 20), ah = Math.max(50, caja.height - 20)
    const k = Math.min(aw / ed.base.width, ah / ed.base.height)
    dom.cv.style.width = Math.floor(ed.base.width * k) + 'px'
    dom.cv.style.height = Math.floor(ed.base.height * k) + 'px'
  }
  function punto(e){
    const b = dom.cv.getBoundingClientRect()
    return [ (e.clientX - b.left) * dom.cv.width / b.width, (e.clientY - b.top) * dom.cv.height / b.height ]
  }

  /* ── herramientas ── */
  function herramienta(h){
    if(!ed) return
    if(ed.herr === 'texto' && h !== 'texto') cerrarTexto()
    ed.herr = h
    if(h !== 'mover' && h !== 'forma' && h !== 'texto') ed.sel = null
    if(h === 'recortar' && ed.base){
      ed.corte = { x:0, y:0, w:ed.base.width, h:ed.base.height }
    } else ed.corte = null
    dom.herr.style.display = h === 'recortar' ? 'none' : ''
    dom.opc.style.display = h === 'recortar' ? 'none' : ''
    dom.rec.style.display = h === 'recortar' ? '' : 'none'
    dom.ayuda.textContent = h === 'dibujar' ? 'Dibuja con el dedo o el mouse sobre la foto.'
      : h === 'forma' ? 'Arrastra sobre la foto para marcar. Después la puedes mover, o agrandarla desde las esquinas.'
      : h === 'texto' ? 'Toca la foto donde quieres poner la nota. Después la puedes arrastrar, o agrandarla desde las esquinas.'
      : h === 'mover' ? 'Toca una nota o un dibujo: arrástralo para moverlo, tira de las esquinas para agrandarlo o achicarlo.'
      : 'Arrastra las esquinas o el recuadro y toca «Aplicar recorte».'
    pintarBotones(); dibujar()
    if(ed.base) setTimeout(() => { if(ed && ed.base){ ajustar(); dibujar() } }, 0)   // las barras cambian de alto: la foto se acomoda
  }
  function pintarBotones(){
    dom.herr.querySelectorAll('[data-h]').forEach(b => b.classList.toggle('ef-on', b.dataset.h === ed.herr))
    dom.opc.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('ef-on', b.dataset.c === ed.color))
    dom.opc.querySelectorAll('[data-g]').forEach(b => b.classList.toggle('ef-on', (b.dataset.g === 'grueso') === ed.grueso))
    dom.herr.querySelector('[data-a="deshacer"]').disabled = !ed.hist.length
    dom.opc.querySelectorAll('[data-f]').forEach(b => b.classList.toggle('ef-on', b.dataset.f === ed.forma))
    dom.formas.style.display = ed.herr === 'forma' ? '' : 'none'
    dom.quitar.style.display = ed.sel != null && ed.ops[ed.sel] ? '' : 'none'
  }
  /* cambia lo marcado (el color o el grosor), con deshacer */
  function cambiarSel(f){
    if(ed.sel == null || !ed.ops[ed.sel]) return
    recordar()
    const o = clonar(ed.ops[ed.sel]); f(o); ed.ops[ed.sel] = o
    dibujar()
  }
  function quitarSel(){
    if(!ed || ed.sel == null || !ed.ops[ed.sel]) return
    recordar()
    ed.ops.splice(ed.sel, 1); ed.sel = null
    dibujar(); pintarBotones()
  }
  function recordar(){
    ed.hist.push({ base:ed.base, ops:ed.ops.slice() })
    if(ed.hist.length > 30) ed.hist.shift()
  }
  function deshacer(){
    if(!ed || !ed.hist.length) return
    const h = ed.hist.pop()
    ed.base = h.base; ed.ops = h.ops; ed.sel = null
    if(ed.herr === 'recortar') herramienta('recortar')
    dibujar(); ajustar(); pintarBotones()
  }
  /* pega trazos y notas en la imagen (antes de girar o recortar) */
  function pegar(){ const c = componer(); ed.ops = []; ed.sel = null; return c }

  function girar(dir){
    if(!ed || !ed.base) return
    recordar()
    const src = pegar(), c = lienzo(src.height, src.width), ctx = c.getContext('2d')
    ctx.translate(c.width / 2, c.height / 2); ctx.rotate(dir * Math.PI / 2)
    ctx.drawImage(src, -src.width / 2, -src.height / 2)
    ed.base = c
    dibujar(); ajustar(); pintarBotones()
  }
  function aplicarRecorte(){
    if(!ed || !ed.corte) return
    const r = ed.corte
    const x = Math.round(r.x), y = Math.round(r.y), w = Math.round(r.w), h = Math.round(r.h)
    if(x <= 0 && y <= 0 && w >= ed.base.width && h >= ed.base.height){ herramienta('dibujar'); return }
    recordar()
    const src = pegar(), c = lienzo(w, h)
    c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h)
    ed.base = c
    herramienta('dibujar'); ajustar()
  }

  /* ── notas escritas ── */
  function abrirTexto(p){
    ed.notaEn = p
    dom.texto.classList.add('open')
    dom.input.value = ''
    /* el foco va dentro del mismo toque: si no, el teclado del iPhone no se abre */
    dom.input.focus()
    setTimeout(() => { if(document.activeElement !== dom.input) dom.input.focus() }, 60)
  }
  function cerrarTexto(){
    if(ed) ed.notaEn = null
    dom.texto.classList.remove('open')
    dom.input.blur()
    if(ed && ed.base) setTimeout(ajustar, 60)
  }
  function ponerTexto(){
    if(!ed || !ed.notaEn) return
    const txt = dom.input.value.trim()
    if(txt){
      recordar()
      ed.ops.push({ t:'texto', txt, x:ed.notaEn[0], y:ed.notaEn[1], color:ed.color, tam:tamTexto() })
      ed.sel = ed.ops.length - 1      // queda marcada: se puede arrastrar al tiro
      dibujar(); pintarBotones()
    }
    cerrarTexto()
  }

  /* ── el dedo o el mouse sobre la foto ── */
  function esquinas(r){ return [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]] }
  const dentro = (p, b) => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h
  /* el recuadro de una nota o un dibujo (con un margen para tomarlo con el dedo) */
  function caja(o){
    let x1, y1, x2, y2, pad
    if(o.t === 'texto'){
      const c = dom.cv.getContext('2d'); c.font = fuente(o.tam)
      const w = c.measureText(o.txt).width
      x1 = o.x - w / 2; x2 = o.x + w / 2; y1 = o.y - o.tam * .62; y2 = o.y + o.tam * .62; pad = o.tam / 5
    } else if(o.t === 'linea'){
      x1 = x2 = o.pts[0][0]; y1 = y2 = o.pts[0][1]
      o.pts.forEach(([x, y]) => { x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y) })
      pad = o.ancho / 2
    } else {
      x1 = Math.min(o.x1, o.x2); x2 = Math.max(o.x1, o.x2); y1 = Math.min(o.y1, o.y2); y2 = Math.max(o.y1, o.y2)
      pad = o.t === 'flecha' ? punta(o) / 2 : o.ancho / 2
    }
    pad += 6 * escalaPx()
    return { x:x1 - pad, y:y1 - pad, w:x2 - x1 + pad * 2, h:y2 - y1 + pad * 2 }
  }
  function distSeg(p, a, b){
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy
    const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
  }
  /* ¿el toque cae justo sobre el trazo, la flecha o la nota? */
  function toca(o, p){
    if(o.t === 'linea' || o.t === 'flecha'){
      const pts = o.t === 'linea' ? o.pts : [[o.x1, o.y1], [o.x2, o.y2]]
      const lim = o.ancho / 2 + 14 * escalaPx()
      if(pts.length === 1) return Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) < lim
      for(let i = 1; i < pts.length; i++) if(distSeg(p, pts[i - 1], pts[i]) < lim) return true
      return false
    }
    return dentro(p, caja(o))
  }
  /* qué se toma con este toque: una esquina o el cuerpo de lo marcado, o
     (con Mover) cualquier pieza: primero la que se toca justo, si no la más
     chica cuyo recuadro contiene el toque (así un círculo a mano se toma
     tocando por dentro) */
  function tomar(p){
    if(ed.sel != null && ed.ops[ed.sel]){
      const b = caja(ed.ops[ed.sel]), tol = 22 * escalaPx()
      const i = esquinas(b).findIndex(([x, y]) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tol)
      if(i >= 0) return { modo:'escala', i }
      if(dentro(p, b)) return { modo:'mueve' }
    }
    if(ed.herr !== 'mover') return null
    let k = -1
    for(let j = ed.ops.length - 1; j >= 0; j--) if(toca(ed.ops[j], p)){ k = j; break }
    if(k < 0){
      let menor = Infinity
      ed.ops.forEach((o, j) => { const b = caja(o); if(dentro(p, b) && b.w * b.h < menor){ menor = b.w * b.h; k = j } })
    }
    if(k < 0) return null
    ed.sel = k
    return { modo:'mueve' }
  }
  /* lleva una pieza del recuadro b0 al recuadro nb */
  function transformar(o, b0, nb){
    const sx = nb.w / b0.w, sy = nb.h / b0.h
    const X = x => nb.x + (x - b0.x) * sx, Y = y => nb.y + (y - b0.y) * sy
    const n = clonar(o)
    if(o.t === 'texto'){ n.x = X(o.x); n.y = Y(o.y); n.tam = o.tam * sy }
    else if(o.t === 'linea') n.pts = o.pts.map(([x, y]) => [X(x), Y(y)])
    else { n.x1 = X(o.x1); n.y1 = Y(o.y1); n.x2 = X(o.x2); n.y2 = Y(o.y2) }
    return n
  }

  function abajo(e){
    if(!ed || !ed.base || !e.isPrimary) return
    e.preventDefault()
    const p = punto(e)
    if(ed.herr !== 'recortar'){
      const t = tomar(p)
      if(t){
        if(ed.notaEn) cerrarTexto()
        recordar()
        /* se trabaja sobre una copia: el deshacer guarda la pieza como estaba */
        const o0 = clonar(ed.ops[ed.sel]); ed.ops[ed.sel] = clonar(o0)
        ed.arrastre = { tipo:'pieza', modo:t.modo, i:t.i, desde:p, o0, b0:caja(o0), movio:false }
        dom.cv.setPointerCapture(e.pointerId)
        dibujar(); pintarBotones(); return
      }
      if(ed.sel != null){ ed.sel = null; dibujar(); pintarBotones() }
      if(ed.herr === 'mover') return
    }
    if(ed.herr === 'dibujar'){
      dom.cv.setPointerCapture(e.pointerId)
      ed.trazo = { t:'linea', color:ed.color, ancho:anchoTrazo(), pts:[p] }
      dibujar()
    } else if(ed.herr === 'forma'){
      dom.cv.setPointerCapture(e.pointerId)
      ed.trazo = { t:ed.forma, color:ed.color, ancho:anchoTrazo(), x1:p[0], y1:p[1], x2:p[0], y2:p[1] }
      dibujar()
    } else if(ed.herr === 'texto'){
      abrirTexto(p)
    } else if(ed.herr === 'recortar' && ed.corte){
      const r = ed.corte, tol = 28 * escalaPx()
      const i = esquinas(r).findIndex(([x, y]) => Math.abs(p[0] - x) < tol && Math.abs(p[1] - y) < tol)
      if(i >= 0) ed.arrastre = { tipo:'esquina', i }
      else if(p[0] > r.x && p[0] < r.x + r.w && p[1] > r.y && p[1] < r.y + r.h) ed.arrastre = { tipo:'mover', desde:p, r0:{ ...r } }
      else return
      dom.cv.setPointerCapture(e.pointerId)
    }
  }
  function mueve(e){
    if(!ed || !e.isPrimary) return
    if(ed.arrastre && ed.arrastre.tipo === 'pieza'){
      const a = ed.arrastre, p = punto(e), b0 = a.b0
      if(!a.movio && Math.hypot(p[0] - a.desde[0], p[1] - a.desde[1]) < 3 * escalaPx()) return
      a.movio = true
      let nb
      if(a.modo === 'mueve') nb = { x:b0.x + p[0] - a.desde[0], y:b0.y + p[1] - a.desde[1], w:b0.w, h:b0.h }
      else {
        /* la esquina opuesta queda fija; la nota crece parejo para no deformar la letra */
        const c = esquinas(b0), fija = c[3 - a.i], tomada = c[a.i]
        const sx = tomada[0] > fija[0] ? 1 : -1, sy = tomada[1] > fija[1] ? 1 : -1, min = lado() * 0.03
        let w = Math.max(min, (p[0] - fija[0]) * sx), h = Math.max(min, (p[1] - fija[1]) * sy)
        if(a.o0.t === 'texto'){ const s = Math.max(w / b0.w, h / b0.h); w = b0.w * s; h = b0.h * s }
        nb = { x: sx > 0 ? fija[0] : fija[0] - w, y: sy > 0 ? fija[1] : fija[1] - h, w, h }
      }
      ed.ops[ed.sel] = transformar(a.o0, b0, nb)
      dibujar()
    } else if(ed.trazo && ed.trazo.t !== 'linea'){
      const p = punto(e); ed.trazo.x2 = p[0]; ed.trazo.y2 = p[1]; dibujar()
    } else if(ed.trazo){
      const p = punto(e), u = ed.trazo.pts[ed.trazo.pts.length - 1]
      if(Math.hypot(p[0] - u[0], p[1] - u[1]) < ed.trazo.ancho / 4) return
      ed.trazo.pts.push(p); dibujar()
    } else if(ed.arrastre){
      const p = punto(e), W = ed.base.width, H = ed.base.height, min = lado() * 0.05
      const cl = (v, a, b) => Math.max(a, Math.min(b, v))
      const r = ed.corte
      if(ed.arrastre.tipo === 'mover'){
        const r0 = ed.arrastre.r0
        r.x = cl(r0.x + p[0] - ed.arrastre.desde[0], 0, W - r0.w)
        r.y = cl(r0.y + p[1] - ed.arrastre.desde[1], 0, H - r0.h)
      } else {
        const i = ed.arrastre.i
        let x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h
        if(i === 0 || i === 2) x1 = cl(p[0], 0, x2 - min); else x2 = cl(p[0], x1 + min, W)
        if(i === 0 || i === 1) y1 = cl(p[1], 0, y2 - min); else y2 = cl(p[1], y1 + min, H)
        r.x = x1; r.y = y1; r.w = x2 - x1; r.h = y2 - y1
      }
      dibujar()
    }
  }
  function arriba(e){
    if(!ed || !e.isPrimary) return
    if(ed.arrastre && ed.arrastre.tipo === 'pieza'){
      if(!ed.arrastre.movio) ed.hist.pop()      // solo la tocó: no hay nada que deshacer
      ed.arrastre = null
      dibujar(); pintarBotones(); return
    }
    if(ed.trazo && ed.trazo.t === 'linea'){
      recordar()
      ed.ops.push(ed.trazo); ed.trazo = null
      dibujar(); pintarBotones()
    } else if(ed.trazo){
      const o = ed.trazo; ed.trazo = null
      if(Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < lado() * 0.02){
        /* un toque sin arrastrar: la flecha no se pone; el óvalo y el rectángulo, de un tamaño de partida */
        if(o.t === 'flecha'){ dibujar(); ed.arrastre = null; return }
        const r = lado() * 0.08, cx = o.x1, cy = o.y1
        o.x1 = cx - r; o.x2 = cx + r; o.y1 = cy - r * .75; o.y2 = cy + r * .75
      }
      recordar()
      ed.ops.push(o); ed.sel = ed.ops.length - 1
      dibujar(); pintarBotones()
    }
    ed.arrastre = null
  }

  window.editarFoto = editarFoto
})()
