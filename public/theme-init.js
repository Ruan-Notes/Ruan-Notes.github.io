(function () {
  try {
    var t = localStorage.getItem('ruan_theme');
    if (t !== 'light' && t !== 'sepia' && t !== 'dark' && t !== 'amoled') {
      t = 'amoled';
    }
    document.documentElement.dataset.theme = t;
    if (t === 'dark' || t === 'amoled') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {
    // Storage unavailable in restricted browser contexts
  }
})();
