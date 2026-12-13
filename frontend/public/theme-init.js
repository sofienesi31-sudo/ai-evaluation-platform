// Apply the saved theme before first paint to avoid a light-mode flash. Loaded as a plain
// blocking script (not inline) so the Content-Security-Policy can forbid inline scripts.
(function () {
  var t = localStorage.getItem("aiep.theme") || "system";
  var dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) document.documentElement.classList.add("dark");
})();
