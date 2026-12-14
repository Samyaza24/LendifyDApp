// Applies the saved theme before first paint, so dark mode never flashes light
try {
  var saved = localStorage.getItem('lendify:theme');
  var dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', dark);
} catch {
  // Storage blocked (private mode): fall back to the default light theme
}
