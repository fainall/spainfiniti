/* ══════════════ EDITOR DE FOTOS (pedido de Luis, 17-dic) ══════════════
   Un "paint" básico para las fotos de las fichas: recortar, girar, dibujar a
   mano alzada y poner notas escritas. Funciona con el dedo y con el mouse.

   Uso:  const blob = await editarFoto(url, { titulo:'Registro fotográfico 1' })
         blob es la foto editada (JPEG) o null si se canceló o no hubo cambios.
   Quien llama sube el archivo y guarda la original aparte: aquí no se sube nada.

   Los trazos y las notas se guardan como una lista mientras se edita (así se
   pueden deshacer); al girar o recortar se "pegan" a la imagen. */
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
.ef-lienzo{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:10px;overflow:hidden}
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
      <div class="ef-lienzo"><span class="ef-cargando">Cargando la foto…</span><canvas style="display:none"></canvas></div>
      <div class="ef-texto">
        <input type="text" maxlength="80" placeholder="Escribe la nota y toca Poner" enterkeyhint="done" />
        <button data-a="poner" class="ef-prim">Poner</button>
        <button data-a="notexto">✕</button>
      </div>
      <div class="ef-ayuda"></div>
      <div class="ef-barra ef-herr">
        <button data-h="dibujar" title="Dibujar a mano alzada">✏️ Dibujar</button>
        <button data-h="texto" title="Poner una nota escrita">🅣 Nota</button>
        <button data-h="recortar" title="Recortar">✂️ Recortar</button>
        <span class="ef-sep"></span>
        <button data-a="izq" title="Girar a la izquierda">↺</button>
        <button data-a="der" title="Girar a la derecha">↻</button>
        <span class="ef-sep"></span>
        <button data-a="deshacer" title="Deshacer">↶<span class="ef-txt"> Deshacer</span></button>
      </div>
      <div class="ef-barra ef-opc">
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
      lienzo:o.querySelector('.ef-lienzo'), cancelar:o.querySelector('[data-a="cancelar"]') }

    o.addEventListener('click', e => {
      const b = e.target.closest('button'); if(!b || !ed) return
      if(b.dataset.h) return herramienta(b.dataset.h)
      if(b.dataset.c){ ed.color = b.dataset.c; pintarBotones(); return }
      if(b.dataset.g){ ed.grueso = b.dataset.g === 'grueso'; pintarBotones(); return }
      const a = b.dataset.a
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
      if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'){ e.preventDefault(); deshacer() }
    })
    dom.cv.addEventListener('pointerdown', abajo)
    dom.cv.addEventListener('pointermove', mueve)
    dom.cv.addEventListener('pointerup', arriba)
    dom.cv.addEventListener('pointercancel', arriba)
    window.addEventListener('resize', () => { if(ed && ed.base) ajustar() })
  }

  /* ── abrir y cerrar ── */
  function editarFoto(url, opciones){
    if(!dom) crear()
    if(ed && ed.resolver) ed.resolver(null)
    const o = opciones || {}
    return new Promise(resolve => {
      ed = { resolver:resolve, base:null, ops:[], hist:[], herr:'dibujar', color:COLORES[0][0], grueso:false,
             trazo:null, notaEn:null, corte:null, arrastre:null, confirmaSalir:0 }
      dom.tit.textContent = o.titulo || 'Editar foto'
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
      } else if(o.t === 'texto'){
        ctx.font = '700 ' + o.tam + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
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
    if(h === 'recortar' && ed.base){
      ed.corte = { x:0, y:0, w:ed.base.width, h:ed.base.height }
    } else ed.corte = null
    dom.herr.style.display = h === 'recortar' ? 'none' : ''
    dom.opc.style.display = h === 'recortar' ? 'none' : ''
    dom.rec.style.display = h === 'recortar' ? '' : 'none'
    dom.ayuda.textContent = h === 'dibujar' ? 'Dibuja con el dedo o el mouse sobre la foto.'
      : h === 'texto' ? 'Toca la foto donde quieres poner la nota.'
      : 'Arrastra las esquinas o el recuadro y toca «Aplicar recorte».'
    pintarBotones(); dibujar()
    if(ed.base) setTimeout(() => { if(ed && ed.base){ ajustar(); dibujar() } }, 0)   // las barras cambian de alto: la foto se acomoda
  }
  function pintarBotones(){
    dom.herr.querySelectorAll('[data-h]').forEach(b => b.classList.toggle('ef-on', b.dataset.h === ed.herr))
    dom.opc.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('ef-on', b.dataset.c === ed.color))
    dom.opc.querySelectorAll('[data-g]').forEach(b => b.classList.toggle('ef-on', (b.dataset.g === 'grueso') === ed.grueso))
    dom.herr.querySelector('[data-a="deshacer"]').disabled = !ed.hist.length
  }
  function recordar(){
    ed.hist.push({ base:ed.base, ops:ed.ops.slice() })
    if(ed.hist.length > 30) ed.hist.shift()
  }
  function deshacer(){
    if(!ed || !ed.hist.length) return
    const h = ed.hist.pop()
    ed.base = h.base; ed.ops = h.ops
    if(ed.herr === 'recortar') herramienta('recortar')
    dibujar(); ajustar(); pintarBotones()
  }
  /* pega trazos y notas en la imagen (antes de girar o recortar) */
  function pegar(){ const c = componer(); ed.ops = []; return c }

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
      dibujar(); pintarBotones()
    }
    cerrarTexto()
  }

  /* ── el dedo o el mouse sobre la foto ── */
  function esquinas(r){ return [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]] }
  function abajo(e){
    if(!ed || !ed.base || !e.isPrimary) return
    e.preventDefault()
    const p = punto(e)
    if(ed.herr === 'dibujar'){
      dom.cv.setPointerCapture(e.pointerId)
      ed.trazo = { t:'linea', color:ed.color, ancho:anchoTrazo(), pts:[p] }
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
    if(ed.trazo){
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
    if(ed.trazo){
      recordar()
      ed.ops.push(ed.trazo); ed.trazo = null
      dibujar(); pintarBotones()
    }
    ed.arrastre = null
  }

  window.editarFoto = editarFoto
})()
