// season.js — a seasonal look that switches on and off by date, with nothing to change by hand.
// Christmas logo: 1 December to 15 January, every year. (Change START / END below to move the dates.)
const START = [12, 1];   // month, day
const END = [1, 15];
const LOGO = 'logo.png', XMAS_LOGO = 'logo-christmas.png';

export function isChristmas(d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate(), v = m * 100 + day, s = START[0] * 100 + START[1], e = END[0] * 100 + END[1];
  return s > e ? (v >= s || v <= e) : (v >= s && v <= e);
}
export const logoFile = d => (isChristmas(d) ? XMAS_LOGO : LOGO);

// Every <img data-logo> in the page shows the right logo. The Christmas logo is not round (it has a hat), so it is not cropped into a circle.
// If the Christmas file is missing, the normal logo is used instead, so nothing ever shows broken.
export function applyLogos(root = document) {
  const xmas = isChristmas();
  root.querySelectorAll('img[data-logo]').forEach(img => {
    const want = xmas ? XMAS_LOGO : LOGO;
    if (!(img.getAttribute('src') || '').endsWith(want)) img.setAttribute('src', want);
    img.classList.toggle('xmas', xmas);
    img.onerror = () => { img.onerror = null; img.classList.remove('xmas'); img.setAttribute('src', LOGO); };
  });
}

// "Good morning, Chidi 👋", with a Merry Christmas on 24–26 December and a Happy New Year on 31 December – 2 January
export function greetingFor(name, d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate(), h = d.getHours(), n = name ? ', ' + name : '';
  if (m === 12 && day >= 24 && day <= 26) return `Merry Christmas${n} 🎄`;
  if ((m === 12 && day === 31) || (m === 1 && day <= 2)) return `Happy New Year${n} 🎆`;
  return `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}${n} 👋`;
}
