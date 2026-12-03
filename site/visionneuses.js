/* Visionneuses : dessinent le contenu d'un document directement dans la page,
 * à partir du fichier d'origine (aucune conversion préalable).
 *
 *   afficher(conteneur, doc) → Promise<{ type, nettoyer(), ...détails }>
 *
 * Types gérés : pdf · docx · md · txt · html · images · audio · vidéo.
 * Les autres formats affichent un bouton « Ouvrir le fichier ».
 */
// Bibliothèques chargées SEULEMENT quand on affiche un PDF ou un Markdown (imports
// dynamiques) : le site publié, qui ne contient que des pages HTML, n'a pas site/lib/.
const LIB_PDF = new URL("./lib/pdfjs/", import.meta.url).href;
let pdfjsPromesse = null, markedPromesse = null;
function chargerPdfjs() {
  pdfjsPromesse = pdfjsPromesse || import("./lib/pdfjs/pdf.min.mjs").then(m => {
    m.GlobalWorkerOptions.workerSrc = LIB_PDF + "pdf.worker.min.mjs";
    return m;
  });
  return pdfjsPromesse;
}
function chargerMarked() {
  markedPromesse = markedPromesse || import("./lib/marked/marked.esm.js").then(m => m.marked);
  return markedPromesse;
}

const ext = nom => (nom.match(/\.([^.]+)$/) || [, ""])[1].toLowerCase();
const echapper = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function telecharger(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Fichier inaccessible (${r.status})`);
  return r;
}

/* ------------------------------------------------------------------ */
/* PDF : chaque page est dessinée (canvas) + couche de texte sélectionnable */
/* ------------------------------------------------------------------ */
async function afficherPdf(conteneur, doc) {
  const pdfjs = await chargerPdfjs();
  const chargement = pdfjs.getDocument({
    url: doc.url,
    standardFontDataUrl: LIB_PDF + "standard_fonts/",
    wasmUrl: LIB_PDF + "wasm/",
  });
  const pdf = await chargement.promise;

  const zone = document.createElement("div");
  zone.className = "pdf";
  conteneur.appendChild(zone);

  // Dimensions de chaque page (à l'échelle 1)
  const pagesPdf = [];
  for (let i = 1; i <= pdf.numPages; i++) pagesPdf.push(await pdf.getPage(i));

  const elements = pagesPdf.map((page, i) => {
    const el = document.createElement("div");
    el.className = "pdf-page";
    el.dataset.page = i + 1;
    zone.appendChild(el);
    return el;
  });

  let echelleCourante = 0;
  const rendus = new Map(); // index -> tâche de rendu en cours

  function largeurDisponible() {
    return Math.min(zone.clientWidth || 900, 1000);
  }

  function dimensionner() {
    const largeur = largeurDisponible();
    pagesPdf.forEach((page, i) => {
      const vp = page.getViewport({ scale: 1 });
      const echelle = largeur / vp.width;
      elements[i].style.width = vp.width * echelle + "px";
      elements[i].style.height = vp.height * echelle + "px";
      elements[i].dataset.echelle = echelle;
    });
    echelleCourante = largeur;
  }

  async function dessiner(i) {
    const el = elements[i];
    if (el.dataset.dessinee === String(echelleCourante) || rendus.has(i)) return;
    const page = pagesPdf[i];
    const echelle = parseFloat(el.dataset.echelle);
    const viewport = page.getViewport({ scale: echelle });
    const ratio = window.devicePixelRatio || 1;

    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    canvas.style.width = viewport.width + "px";
    canvas.style.height = viewport.height + "px";

    const texte = document.createElement("div");
    texte.className = "textLayer";

    const tache = page.render({
      canvas,
      canvasContext: canvas.getContext("2d"),
      viewport,
      transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null,
    });
    rendus.set(i, tache);
    try {
      await tache.promise;
    } catch (e) {
      rendus.delete(i);
      if (e?.name !== "RenderingCancelledException") console.error(e);
      return;
    }
    rendus.delete(i);
    // remplace l'ancien dessin, mais garde ce qu'une page interactive a ajouté à la page
    el.querySelectorAll(":scope > canvas, :scope > .textLayer").forEach(n => n.remove());
    el.prepend(canvas, texte);
    el.style.setProperty("--scale-factor", echelle);
    el.style.setProperty("--total-scale-factor", echelle);
    el.style.setProperty("--user-unit", 1);
    try {
      await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: texte, viewport }).render();
    } catch (e) { console.warn("Couche de texte indisponible :", e); }
    el.dataset.dessinee = String(echelleCourante);
  }

  // Ne dessine que les pages proches de l'écran
  const observateur = new IntersectionObserver(entrees => {
    entrees.forEach(e => { if (e.isIntersecting) dessiner(Number(e.target.dataset.page) - 1); });
  }, { root: conteneur.closest("#contenu"), rootMargin: "1200px 0px" });

  dimensionner();
  elements.forEach(el => observateur.observe(el));

  // Redimensionnement de la fenêtre → nouvelle échelle
  let minuterie;
  const surRedimension = new ResizeObserver(() => {
    clearTimeout(minuterie);
    minuterie = setTimeout(() => {
      if (Math.abs(largeurDisponible() - echelleCourante) < 20) return;
      rendus.forEach(t => t.cancel());
      dimensionner();
      elements.forEach(el => { observateur.unobserve(el); observateur.observe(el); });
    }, 200);
  });
  surRedimension.observe(zone);

  return {
    type: "pdf",
    pdf,                 // objet PDFDocumentProxy de pdf.js
    pages: elements,     // un <div class="pdf-page"> par page
    nettoyer() {
      observateur.disconnect();
      surRedimension.disconnect();
      clearTimeout(minuterie);
      rendus.forEach(t => t.cancel());
      chargement.destroy();
    },
  };
}

/* ------------------------------------------------------------------ */
/* DOCX : lecture du fichier Word (zip + XML) et conversion en HTML     */
/* ------------------------------------------------------------------ */
async function lireZip(tampon) {
  const v = new DataView(tampon);
  let fin = -1;
  for (let i = tampon.byteLength - 22; i >= Math.max(0, tampon.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error("Fichier .docx illisible (archive zip invalide)");
  const nb = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const decodeur = new TextDecoder();
  const entrees = new Map();
  for (let k = 0; k < nb; k++) {
    const methode = v.getUint16(p + 10, true);
    const tailleC = v.getUint32(p + 20, true);
    const lnNom = v.getUint16(p + 28, true), lnExtra = v.getUint16(p + 30, true), lnCom = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nom = decodeur.decode(new Uint8Array(tampon, p + 46, lnNom));
    entrees.set(nom, { methode, tailleC, local });
    p += 46 + lnNom + lnExtra + lnCom;
  }
  async function lire(nom) {
    const e = entrees.get(nom);
    if (!e) return null;
    const debut = e.local + 30 + v.getUint16(e.local + 26, true) + v.getUint16(e.local + 28, true);
    const brut = new Uint8Array(tampon, debut, e.tailleC);
    if (e.methode === 0) return brut.slice();
    const flux = new Blob([brut]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(flux).arrayBuffer());
  }
  return { lire, noms: [...entrees.keys()] };
}

async function afficherDocx(conteneur, doc) {
  const zip = await lireZip(await (await telecharger(doc.url)).arrayBuffer());
  const texte = async nom => { const o = await zip.lire(nom); return o ? new TextDecoder().decode(o) : null; };
  const xml = s => new DOMParser().parseFromString(s, "application/xml");

  const corps = xml(await texte("word/document.xml"));
  const liens = new Map();
  const relsTxt = await texte("word/_rels/document.xml.rels");
  if (relsTxt) for (const r of xml(relsTxt).getElementsByTagName("Relationship")) {
    liens.set(r.getAttribute("Id"), { cible: r.getAttribute("Target"), mode: r.getAttribute("TargetMode") });
  }

  const urlsCreees = [];
  async function image(id) {
    const rel = liens.get(id);
    if (!rel) return "";
    const chemin = "word/" + rel.cible.replace(/^\/?word\//, "").replace(/^\.\//, "");
    const octets = await zip.lire(chemin.replace(/\/[^/]+\/\.\.\//g, "/"));
    if (!octets) return "";
    const types = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", emf: "image/emf", wmf: "image/wmf" };
    const url = URL.createObjectURL(new Blob([octets], { type: types[ext(chemin)] || "application/octet-stream" }));
    urlsCreees.push(url);
    return url;
  }

  const enfants = (n, nom) => [...n.children].filter(c => c.localName === nom);
  const premier = (n, nom) => n && [...n.children].find(c => c.localName === nom);
  const val = n => n?.getAttribute("w:val");

  async function runs(n) {
    let html = "";
    for (const c of n.children) {
      switch (c.localName) {
        case "r": {
          const pr = premier(c, "rPr");
          let s = "";
          for (const t of c.children) {
            if (t.localName === "t") s += echapper(t.textContent);
            else if (t.localName === "tab") s += "\t";
            else if (t.localName === "br") s += "<br>";
            else if (t.localName === "drawing" || t.localName === "pict" || t.localName === "AlternateContent") s += await dessin(t);
          }
          if (pr && s) {
            const actif = nom => { const e = premier(pr, nom); return e && val(e) !== "0" && val(e) !== "false"; };
            if (actif("b")) s = `<strong>${s}</strong>`;
            if (actif("i")) s = `<em>${s}</em>`;
            if (premier(pr, "u") && val(premier(pr, "u")) !== "none") s = `<u>${s}</u>`;
            if (actif("strike")) s = `<s>${s}</s>`;
            const va = val(premier(pr, "vertAlign"));
            if (va === "superscript") s = `<sup>${s}</sup>`;
            if (va === "subscript") s = `<sub>${s}</sub>`;
            const coul = val(premier(pr, "color"));
            if (coul && /^[0-9A-F]{6}$/i.test(coul) && coul !== "000000") s = `<span style="color:#${coul}">${s}</span>`;
          }
          html += s;
          break;
        }
        case "hyperlink": {
          const rel = liens.get(c.getAttribute("r:id"));
          const inner = await runs(c);
          html += rel ? `<a href="${echapper(rel.cible)}" target="_blank" rel="noopener">${inner}</a>` : inner;
          break;
        }
        case "oMath": case "oMathPara":
          html += `<span class="docx-math">${echapper([...c.getElementsByTagNameNS("*", "t")].map(t => t.textContent).join(""))}</span>`;
          break;
        case "ins": case "smartTag": case "sdt": case "sdtContent": case "fldSimple":
          html += await runs(c);
          break;
      }
    }
    return html;
  }

  async function dessin(n) {
    let html = "";
    for (const blip of n.getElementsByTagNameNS("*", "blip")) {
      const src = await image(blip.getAttribute("r:embed"));
      if (src) html += `<img src="${src}" alt="">`;
    }
    for (const im of n.getElementsByTagNameNS("*", "imagedata")) {
      const src = await image(im.getAttribute("r:id"));
      if (src) html += `<img src="${src}" alt="">`;
    }
    const boites = [...n.getElementsByTagNameNS("*", "txbxContent")];
    // AlternateContent contient souvent la même boîte deux fois (Choice / Fallback)
    if (boites.length) html += `<div class="docx-boite">${await blocs(boites[0])}</div>`;
    return html;
  }

  async function paragraphe(p) {
    const pr = premier(p, "pPr");
    const style = val(premier(pr, "pStyle")) || "";
    const contenu = await runs(p);
    const align = val(premier(pr, "jc"));
    const attr = align === "center" ? ` style="text-align:center"` : align === "right" || align === "end" ? ` style="text-align:right"` : "";
    const titre = style.match(/^(?:heading|titre|title)\s*(\d)?$/i);
    if (titre) {
      const niv = Math.min(6, (titre[1] ? Number(titre[1]) : 0) + 1);
      return { html: `<h${niv}${attr}>${contenu}</h${niv}>` };
    }
    if (premier(pr, "numPr") || /liste|list/i.test(style)) return { liste: true, html: `<li${attr}>${contenu}</li>` };
    return { html: contenu.trim() ? `<p${attr}>${contenu}</p>` : "" };
  }

  async function tableau(t) {
    let html = "<table>";
    for (const tr of enfants(t, "tr")) {
      html += "<tr>";
      for (const tc of enfants(tr, "tc")) {
        const span = val(premier(premier(tc, "tcPr"), "gridSpan"));
        html += `<td${span ? ` colspan="${span}"` : ""}>${await blocs(tc)}</td>`;
      }
      html += "</tr>";
    }
    return html + "</table>";
  }

  async function blocs(n) {
    let html = "", dansListe = false;
    for (const c of n.children) {
      let r = { html: "" };
      if (c.localName === "p") r = await paragraphe(c);
      else if (c.localName === "tbl") r = { html: await tableau(c) };
      else if (c.localName === "sdt") r = { html: await blocs(premier(c, "sdtContent") || c) };
      if (r.liste && !dansListe) { html += "<ul>"; dansListe = true; }
      if (!r.liste && dansListe) { html += "</ul>"; dansListe = false; }
      html += r.html;
    }
    return html + (dansListe ? "</ul>" : "");
  }

  const page = document.createElement("article");
  page.className = "docx";
  page.innerHTML = await blocs(premier(corps.documentElement, "body"));
  conteneur.appendChild(page);
  return { type: "docx", element: page, nettoyer() { urlsCreees.forEach(URL.revokeObjectURL); } };
}

/* ------------------------------------------------------------------ */
/* Autres formats                                                       */
/* ------------------------------------------------------------------ */
async function afficherMarkdown(conteneur, doc) {
  const [md, marked] = await Promise.all([telecharger(doc.url).then(r => r.text()), chargerMarked()]);
  const article = document.createElement("article");
  article.className = "texte-doc";
  article.innerHTML = marked.parse(md);
  // liens et images relatifs → relatifs au fichier .md
  article.querySelectorAll("img[src], a[href]").forEach(e => {
    const attr = e.tagName === "IMG" ? "src" : "href";
    const v = e.getAttribute(attr);
    if (v && !/^([a-z]+:|#)/i.test(v)) e.setAttribute(attr, new URL(v, new URL(doc.url, location.href)).href);
  });
  conteneur.appendChild(article);
  return { type: "md", element: article, nettoyer() {} };
}

async function afficherTexte(conteneur, doc) {
  const pre = document.createElement("pre");
  pre.className = "texte-doc";
  pre.textContent = await (await telecharger(doc.url)).text();
  conteneur.appendChild(pre);
  return { type: "txt", element: pre, nettoyer() {} };
}

function afficherSimple(conteneur, html, type) {
  conteneur.insertAdjacentHTML("beforeend", html);
  return { type, element: conteneur.lastElementChild, nettoyer() {} };
}

const IMAGES = ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "avif"];

export async function afficher(conteneur, doc) {
  const e = ext(doc.nom);
  if (e === "pdf") return afficherPdf(conteneur, doc);
  if (e === "docx") return afficherDocx(conteneur, doc);
  if (e === "md" || e === "markdown") return afficherMarkdown(conteneur, doc);
  if (["txt", "csv", "json", "py", "js", "tex"].includes(e)) return afficherTexte(conteneur, doc);
  if (e === "html" || e === "htm") return afficherSimple(conteneur, `<iframe class="cadre-doc" src="${doc.url}"></iframe>`, "html");
  if (IMAGES.includes(e)) return afficherSimple(conteneur, `<img class="image-doc" src="${doc.url}" alt="${echapper(doc.nom)}">`, "image");
  if (["mp4", "webm", "mov"].includes(e)) return afficherSimple(conteneur, `<video class="image-doc" src="${doc.url}" controls></video>`, "video");
  if (["mp3", "ogg", "wav", "m4a"].includes(e)) return afficherSimple(conteneur, `<audio src="${doc.url}" controls></audio>`, "audio");
  return afficherSimple(conteneur,
    `<div class="vide">Les fichiers .${echapper(e)} ne peuvent pas encore être affichés dans la page.<br><br>
     <a class="bouton" href="${doc.url}" target="_blank">Ouvrir le fichier</a></div>`, "autre");
}
