// At the route's end, a card with how the drive went: the time (and whether
// it is the best), the average and top speed, the fuel burnt and bought,
// the fines. It closes on a click or a key, or after a while by itself.

const km = (n) => n.toLocaleString('uk-UA', { maximumFractionDigits: 0 });
export const tripClock = (seconds) => {
  const s = Math.max(0, Math.round(seconds)),
    h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    sec = s % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
};

// The card's rows from the drive: `metres` driven in `seconds`, its `top`
// speed (m/s), `litres` burnt, `refuels` and what they `cost` (₴), `fines`
// (₴), and the `best` time before this one (s, Infinity if none; left
// out for a drive begun part-way, which sets no record).
export function tripRows({ metres, seconds, top, litres, refuels = 0, cost = 0, fines = 0, best }) {
  const record = seconds < best;
  const rows = [
    [
      'Час',
      tripClock(seconds),
      best === undefined ? '' : record ? 'рекорд' : `рекорд ${tripClock(best)}`,
    ],
    ['Середня', `${km((metres / 1000 / Math.max(seconds, 1)) * 3600)} км/год`],
    ['Максимальна', `${km(top * 3.6)} км/год`],
    [
      'Пальне',
      `${litres.toFixed(1).replace('.', ',')} л`,
      refuels ? `заправок ${refuels} · ${km(cost)} ₴` : '',
    ],
    ['Штрафи', fines ? `${km(fines)} ₴` : 'немає'],
  ];
  return { record, rows };
}

export function setupTripSummary(container, { to, road }) {
  const card = document.createElement('section');
  card.className = 'trip-summary';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', `Прибуття: ${to}`);
  container.append(card);
  let timer = 0;
  const hide = () => {
    card.hidden = true;
    clearTimeout(timer);
  };
  card.addEventListener('click', hide);
  addEventListener('keydown', (e) => {
    if (!card.hidden && e.code === 'Enter') hide();
  });
  return {
    get shown() {
      return !card.hidden;
    },
    show(trip) {
      const { record, rows } = tripRows(trip);
      card.innerHTML = `
        <div class="trip-summary-head">
          <span class="route-card-shield">${road}</span>
          <span>Прибуття</span>
        </div>
        <h2>${to}</h2>
        <dl>${rows
          .map(
            ([name, value, note]) =>
              `<div><dt>${name}</dt><dd><b>${value}</b>${note ? `<small>${note}</small>` : ''}</dd></div>`
          )
          .join('')}</dl>`;
      card.dataset.record = String(record);
      card.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(hide, 14000);
    },
    hide,
  };
}
