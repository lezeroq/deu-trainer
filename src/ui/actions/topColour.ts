// The colour at the top of the screen (DESIGN 22.7). The installed app on iOS takes its status-bar colour from the
// theme colour present at launch (index.html's theme-color metas, the manifest's theme_color) and ignores later
// changes, so those are the header colour, light and dark; the run's screens, which have no band, show it above the
// page too. Other browsers follow changes, and this keeps them in step: while a screen's header band is at the top of
// the screen, the page behind the app (html, what a pull past the top would show) and the theme colour take the header
// colour, the same as the static metas; otherwise (the run, the band scrolled away, the end of a page pulled up) the
// page colour. The body paints the page colour itself (base.css), so nothing else changes. The colours are the theme's
// tokens as the page computes them, so the theme setting counts too.

const BAND = "#view .screen-head > .band";

// Installs the listeners (scroll, resize, the system's colour scheme); `update` asks again after a screen is drawn or
// the theme changes, at the next frame. Returns `update` and the removal.
export function watchTopColour(): { update: () => void; stop: () => void } {
  const root = document.documentElement;
  const dark = matchMedia("(prefers-color-scheme: dark)");
  let frame = 0;
  let last = "";
  function apply(): void {
    frame = 0;
    const band = document.querySelector(BAND);
    const onTop = !!band && band.getBoundingClientRect().bottom > 0;
    root.classList.toggle("band-top", onTop);
    const colour = getComputedStyle(root)
      .getPropertyValue(onTop ? "--header" : "--bg")
      .trim();
    if (!colour || colour === last) return;
    last = colour;
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = colour;
  }
  const update = (): void => {
    if (!frame) frame = requestAnimationFrame(apply);
  };
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  dark.addEventListener("change", update);
  update();
  return {
    update,
    stop() {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", update);
      removeEventListener("resize", update);
      dark.removeEventListener("change", update);
    },
  };
}
