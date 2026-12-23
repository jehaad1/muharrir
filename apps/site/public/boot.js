// Runs before the first paint: the language and the theme of the last visit, or those of the device.
(() => {
  const root = document.documentElement;
  const read = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const lang = read("lang") || (/^ar\b/i.test(navigator.language) ? "ar" : "en");
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  root.lang = lang;
  root.dir = lang === "ar" ? "rtl" : "ltr";
  root.dataset.theme = read("theme") || (dark ? "dark" : "light");
})();
