/* Menu « Accessibilité » — bouton en haut de chaque page du site.
 *
 * Regroupe les deux modes, indépendants et cumulables :
 *   - Mode daltonien                  (site/daltonien.js, window.MondeMentalDaltonien)
 *   - Lecture facilitée (dyslexie)    (site/dyslexie.js,  window.MondeMentalDyslexie)
 *     avec le choix « police OpenDyslexic » (et espacements) ou « espacements seuls ».
 *
 * Accessibilité du menu lui-même : bouton avec aria-expanded / aria-controls, panneau de
 * vraies cases à cocher et boutons radio (navigation au clavier native), fermeture par
 * Échap (le focus revient au bouton), par un clic à côté (y compris dans le document
 * affiché) ou en quittant le panneau au clavier. Le bouton indique en texte et par une coche si un mode est actif.
 */
(function () {
  "use strict";
  const $bouton = document.getElementById("bouton-accessibilite");
  const $menu = document.getElementById("menu-accessibilite");
  const $boite = document.getElementById("accessibilite");
  const $dalto = document.getElementById("choix-daltonien");
  const $dys = document.getElementById("choix-dyslexie");
  const $variantes = [...document.querySelectorAll('input[name="variante-dyslexie"]')];
  const $etat = $bouton ? $bouton.querySelector(".etat") : null;
  if (!$bouton || !$menu) return;
  const D = () => window.MondeMentalDaltonien;
  const L = () => window.MondeMentalDyslexie;

  /* ---- Ouvrir / fermer ---- */
  function ouvrir() {
    $menu.hidden = false;
    $bouton.setAttribute("aria-expanded", "true");
    ($dalto || $menu).focus();
  }
  function fermer(rendreFocus) {
    if ($menu.hidden) return;
    $menu.hidden = true;
    $bouton.setAttribute("aria-expanded", "false");
    if (rendreFocus) $bouton.focus();
  }
  $bouton.addEventListener("click", () => ($menu.hidden ? ouvrir() : fermer(false)));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$menu.hidden) { e.preventDefault(); fermer(true); } });
  document.addEventListener("click", e => { if (!$boite.contains(e.target)) fermer(false); });
  $boite.addEventListener("focusout", e => { if (e.relatedTarget && !$boite.contains(e.relatedTarget)) fermer(false); });
  // un clic dans le document affiché (cadre) n'arrive pas jusqu'ici : la fenêtre perd alors
  // le focus au profit du cadre, ce qui ferme aussi le menu
  window.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement && document.activeElement.tagName === "IFRAME") fermer(false);
  }, 0));

  /* ---- Choix ---- */
  const variante = () => ($variantes.find(r => r.checked) || {}).value || "police";
  if ($dalto) $dalto.addEventListener("change", () => D() && D().definir($dalto.checked));
  if ($dys) $dys.addEventListener("change", () => L() && L().definir($dys.checked ? variante() : "off"));
  $variantes.forEach(r => r.addEventListener("change", () => {
    if (!L()) return;
    if (!$dys.checked) $dys.checked = true;      // choisir une variante active le mode
    L().definir(variante());
  }));

  /* ---- Affichage de l'état ---- */
  function maj() {
    const dalto = !!(D() && D().actif());
    const dys = L() ? L().etat() : "off";
    if ($dalto) $dalto.checked = dalto;
    if ($dys) $dys.checked = dys !== "off";
    if (dys !== "off") $variantes.forEach(r => { r.checked = r.value === dys; });
    $variantes.forEach(r => { r.closest("label").classList.toggle("inactif", dys === "off"); });
    const actifs = [dalto && "daltonien", dys === "police" && "dyslexie", dys === "espacements" && "espacements"].filter(Boolean);
    $bouton.classList.toggle("actif", actifs.length > 0);
    if ($etat) $etat.textContent = actifs.length ? actifs.join(" + ") : "";
    $bouton.title = actifs.length
      ? `Accessibilité : ${actifs.join(" et ")} activé${actifs.length > 1 ? "s" : ""}`
      : "Accessibilité : mode daltonien, lecture facilitée (dyslexie)";
  }
  window.addEventListener("mm-daltonien", maj);
  window.addEventListener("mm-dyslexie", maj);
  maj();
})();
