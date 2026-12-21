/* ── Directorio de servicios que se arma solo (pedido de Luis, 21-dic) ──
   La lista del pie del inicio, las tarjetas de "Nosotros" y los datos para
   Google estaban escritos a mano y quedaron viejos: mostraban Depilacion y
   Plantillas cuando ya no existian. Ahora salen del catalogo del panel, que
   llega aqui sin las categorias internas ni los servicios ocultos en la web.
   El HTML escrito en cada pagina queda solo como respaldo, por si la base no
   responde; se genero con estas mismas funciones. */

/* Las descripciones del panel traen etiquetas (<strong>, <br>) y letras de
   adorno (negritas de Unicode): aqui se necesita el texto limpio. */
function dirTexto(v) {
  return String(v == null ? '' : v)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[\u{1D400}-\u{1D7FF}]/gu, c => c.normalize('NFKC'))
    .replace(/\s+/g, ' ').trim()
}
function dirEsc(v) {
  return dirTexto(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
function dirCategorias(cats) {
  return (cats || []).filter(c => !c.interna)
    .map(c => ({ ...c, services: (c.services || []).filter(s => !s.interno) }))
    .filter(c => c.services.length)
}

/* "Spa Infinity reúne podología clínica, pedicure spa y masajes…" */
function dirIntro(cats) {
  const n = dirCategorias(cats).map(c => dirTexto(c.name))
  if (!n.length) return ''
  const lista = n.length > 1 ? n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1] : n[0]
  return `Todo lo que ofrece Spa Infinity en Santiago Centro: ${lista}.`
}

function dirListaHtml(cats) {
  return dirCategorias(cats).map(c => `
    <article class="seo-dir-cat">
      <button class="seo-dir-cat-head" onclick="this.parentElement.classList.toggle(&quot;open&quot;)" aria-expanded="false">
        <span class="seo-dir-cat-headline"><span class="seo-dir-cat-name">${dirEsc(c.name)}</span><span class="seo-dir-cat-meta">${c.services.length} ${c.services.length === 1 ? 'servicio' : 'servicios'}</span></span>
        <svg class="seo-dir-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <div class="seo-dir-cat-body">
        ${dirTexto(c.shortDesc) ? `<p class="seo-dir-cat-desc">${dirEsc(c.shortDesc)}</p>` : ''}
        <ul class="seo-dir-list">
${c.services.map(s => `          <li><a href="/servicio/${encodeURIComponent(s.id)}"${dirTexto(s.shortDesc) ? ` title="${dirEsc(s.shortDesc)}"` : ''}>${dirEsc(s.name)}</a></li>`).join('\n')}
        </ul>
        <a href="/categoria/${encodeURIComponent(c.id)}" class="seo-dir-cat-link">Ver categoría completa →</a>
      </div>
    </article>`).join('\n')
}

/* Tarjetas de "Servicios que te Renuevan" en Nosotros */
function dirTarjetasHtml(cats, clase) {
  return dirCategorias(cats).map((c, i) => `
  <div class="svo-item ${clase || 'fu'}" style="transition-delay:${(i % 4) * 0.08}s"
       onclick="window.location='/categoria/${encodeURIComponent(c.id)}'">
    <h4>${dirEsc(c.name)}</h4>
    <p>${dirEsc(c.shortDesc || c.tagline)}</p>
  </div>`).join('')
}

/* Lista de servicios con precio para los datos de Google (schema.org) */
function dirOfertas(cats) {
  return dirCategorias(cats).flatMap(c => c.services.map(s => {
    const servicio = { '@type': 'Service', name: dirTexto(s.name) }
    if (dirTexto(s.shortDesc)) servicio.description = dirTexto(s.shortDesc)
    servicio.category = dirTexto(c.name)
    servicio.url = 'https://spainfinity.cl/servicio/' + encodeURIComponent(s.id)
    const oferta = { '@type': 'Offer', itemOffered: servicio }
    const precio = String(s.price || '').replace(/[^0-9]/g, '')
    if (precio) { oferta.price = precio; oferta.priceCurrency = 'CLP' }
    return oferta
  }))
}

/* Pone el catalogo vivo en la pagina. Solo se llama cuando la base respondio
   (o hay copia guardada): si no, queda el respaldo escrito en el HTML. */
function dirPintar(cats) {
  if (!dirCategorias(cats).length) return
  const lista = document.getElementById('dirLista')
  if (lista) lista.innerHTML = dirListaHtml(cats)
  const intro = document.getElementById('dirIntro')
  if (intro) intro.textContent = dirIntro(cats)
  const tarjetas = document.getElementById('svoGrid')
  if (tarjetas) tarjetas.innerHTML = dirTarjetasHtml(cats, 'fu vis')
  const ld = document.getElementById('ldNegocio')
  if (ld) {
    try {
      const d = JSON.parse(ld.textContent)
      d.hasOfferCatalog.itemListElement = dirOfertas(cats)
      ld.textContent = JSON.stringify(d)
    } catch (e) { console.warn('datos para Google:', e) }
  }
}

if (typeof module !== 'undefined') module.exports = { dirTexto, dirIntro, dirListaHtml, dirTarjetasHtml, dirOfertas, dirCategorias }
