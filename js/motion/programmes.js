// Programmes page: when a programme is chosen, its photo settles in from a slight zoom, its text
// slides in, and the "How we help" steps arrive one by one.
// Listens for the "namelok:programme" event from js/programmes.js. Uses GSAP (js/vendor).
// Without GSAP or with "reduce motion", programmes switch exactly as before.
(() => {
  const gsap = window.gsap;
  if (!gsap || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // GSAP takes over from the page's simple CSS fade-in
  document.documentElement.classList.add("motion-programmes");
  const small = matchMedia("(max-width: 640px)").matches;

  document.addEventListener("namelok:programme", (e) => {
    const panel = e.detail.panel;
    const parts = {
      photo: panel.querySelector(".prog-photo-main"),
      text: panel.querySelectorAll(".prog-text > *"),
      steps: panel.querySelectorAll(".prog-steps li"),
      heading: panel.querySelector(".prog-how h3"),
    };
    const all = [parts.photo, parts.heading, ...parts.text, ...parts.steps].filter(Boolean);
    gsap.killTweensOf([panel, ...all]);
    // Always animate TO fully shown (never "from"), so a switch interrupted by another click can't
    // leave anything half-faded; the inline styles are removed again at the end
    const shown = { autoAlpha: 1, x: 0, y: 0, scale: 1 };
    const tl = gsap.timeline({ defaults: { ease: "power3.out" }, onComplete: () => gsap.set([panel, ...all], { clearProps: "opacity,visibility,transform" }) });
    tl.fromTo(panel, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, ease: "none" })
      .fromTo(parts.photo, { scale: 1.08, autoAlpha: 0 }, { ...shown, duration: 0.8 }, 0)
      .fromTo(parts.text, { x: small ? 16 : 36, autoAlpha: 0 }, { ...shown, duration: 0.6, stagger: 0.07 }, 0.1)
      .fromTo(parts.heading, { y: 16, autoAlpha: 0 }, { ...shown, duration: 0.5 }, 0.35)
      .fromTo(parts.steps, { y: small ? 14 : 24, autoAlpha: 0 }, { ...shown, duration: 0.5, stagger: 0.08 }, 0.4);
  });
})();
