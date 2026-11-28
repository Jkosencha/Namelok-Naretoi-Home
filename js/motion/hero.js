// Home page hero: the headline's words rise in one after another, the amber words last,
// then the text, the button and the photo settle. Uses GSAP (js/vendor), loaded before this file.
// Without GSAP or with "reduce motion" the hero simply shows as it is.
// To take the effect out: delete this file, its <script> tag and the "motion-hero" lines in index.html.
(() => {
  const root = document.documentElement;
  const card = document.querySelector(".home-hero-card");
  const done = () => root.classList.remove("motion-hero");
  if (!card || !window.gsap || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  const gsap = window.gsap;

  // Split the words only once the fonts have loaded: if the font arrived afterwards, every word
  // would jump to its new place (a layout shift). On a slow connection the headline just shows.
  const fontsReady = document.fonts ? document.fonts.ready : Promise.resolve();
  Promise.race([fontsReady.then(() => true), new Promise((r) => setTimeout(() => r(false), 1500))]).then((ready) => {
    if (!ready) return done();
    // Wrap each word in a span so it can move on its own. The heading keeps its full text for
    // screen readers, and the words are hidden from them so nothing is read twice.
    const h1 = card.querySelector("h1");
    h1.setAttribute("aria-label", h1.textContent.replace(/\s+/g, " ").trim());
    const split = (node) => {
      [...node.childNodes].forEach((child) => {
        if (child.nodeType === 3) {
          const parts = child.textContent.split(/(\s+)/);
          const frag = document.createDocumentFragment();
          parts.forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) return frag.appendChild(document.createTextNode(" "));
            const w = document.createElement("span");
            w.className = "hero-word";
            w.setAttribute("aria-hidden", "true");
            w.textContent = part;
            frag.appendChild(w);
          });
          child.replaceWith(frag);
        } else if (child.nodeType === 1) split(child);
      });
    };
    split(h1);
    const words = [...h1.querySelectorAll(".hero-word")];
    const plain = words.filter((w) => !w.closest(".hero-accent"));
    const accent = words.filter((w) => w.closest(".hero-accent"));
    const small = matchMedia("(max-width: 640px)").matches;

    const tl = gsap.timeline({ defaults: { ease: "power3.out" }, onStart: done });
    tl.from(plain, { y: small ? 24 : 40, autoAlpha: 0, duration: 0.7, stagger: 0.05 })
      .from(accent, { y: small ? 18 : 28, scale: 0.9, autoAlpha: 0, duration: 0.6, stagger: 0.06 }, "-=0.3")
      .from(card.querySelectorAll("p, .btn"), { y: 20, autoAlpha: 0, duration: 0.6, stagger: 0.1 }, "-=0.25");
    const photo = document.querySelector(".home-hero-photo img");
    if (photo) tl.from(photo, { scale: 1.08, duration: 1.4, ease: "power2.out" }, 0);   // the photo stays visible; it only settles
  });
})();
