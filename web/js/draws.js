/**
 * Próximos sorteios: destaque do maior prêmio e cards com prêmio estimado,
 * data, contagem regressiva e último resultado de cada modalidade.
 */
import { MODALITIES } from './config.js';
import { fetchLatest, loadFallbackHistory } from './api.js';

const TZ = 'America/Sao_Paulo';
// Os sorteios da Caixa são às 21h; aos domingos, às 11h (horário de Brasília).
const DRAW_HOUR = 21;
const SUNDAY_DRAW_HOUR = 11;

let latestByModality = {};
let timer = null;

const $ = (id) => document.getElementById(id);

const pad = (n) => String(n).padStart(2, '0');

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function formatPrize(value) {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) <= 0) return null;
  const v = Number(value);
  if (v >= 1e9) return `R$ ${(v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${v >= 2e9 ? 'bilhões' : 'bilhão'}`;
  if (v >= 1e6) return `R$ ${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${v >= 2e6 ? 'milhões' : 'milhão'}`;
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
}

// "dd/mm/aaaa" → instante do sorteio (horário de Brasília, UTC-3).
function drawInstant(dateStr) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateStr || '');
  if (!m) return null;
  const isSunday = new Date(Date.UTC(m[3], m[2] - 1, m[1])).getUTCDay() === 0;
  const hour = isSunday ? SUNDAY_DRAW_HOUR : DRAW_HOUR;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${pad(hour)}:00:00-03:00`);
}

const drawHourLabel = (instant) => `${new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: 'numeric' }).format(instant)}h`;

function brasiliaDay(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function dayLabel(instant, now = new Date()) {
  const today = brasiliaDay(now);
  const tomorrow = brasiliaDay(new Date(now.getTime() + 86400000));
  const day = brasiliaDay(instant);
  if (day === today) return 'Hoje';
  if (day === tomorrow) return 'Amanhã';
  const weekday = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'short' }).format(instant).replace('.', '');
  const date = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(instant);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${date}`;
}

function countdownText(instant, now = new Date()) {
  const diff = instant.getTime() - now.getTime();
  if (diff <= 0) return diff > -3 * 3600000 ? 'Sorteio em andamento' : '';
  if (brasiliaDay(instant) !== brasiliaDay(now)) return '';
  const h = Math.floor(diff / 3600000);
  const min = Math.floor((diff % 3600000) / 60000);
  return h > 0 ? `Faltam ${h}h ${pad(min)}min` : `Faltam ${min}min`;
}

function lastResultHtml(data) {
  const ball = (n) => `<span class="mini-ball">${pad(n)}</span>`;
  const trevos = (data.trevos || []).map((t) => `<span class="mini-ball mini-trevo">${t}</span>`).join('');
  return `
    <p class="draw-last-label">Último resultado · concurso ${escapeHtml(data.contest)}</p>
    <div class="mini-balls" aria-label="${escapeHtml(`Dezenas do concurso ${data.contest}: ${data.balls.join(', ')}`)}">${data.balls.map(ball).join('')}${trevos}</div>`;
}

// "R$ 88 mi", "R$ 1,2 bi", "R$ 600 mil" — curto para caber na faixa do topo.
function formatPrizeShort(value) {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) return null;
  const n = (x) => x.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  if (v >= 1e9) return `R$ ${n(v / 1e9)} bi`;
  if (v >= 1e6) return `R$ ${n(v / 1e6)} mi`;
  if (v >= 1e3) return `R$ ${n(v / 1e3)} mil`;
  return `R$ ${n(v)}`;
}

// Faixa fina no topo com o próximo prêmio de cada jogo (o mais próximo primeiro).
function renderPrizeStrip() {
  const box = $('prizeStrip');
  if (!box) return;
  const items = Object.values(latestByModality)
    .filter((d) => d && MODALITIES[d.modalityId] && formatPrizeShort(d.nextPrize))
    .map((d) => ({ d, instant: drawInstant(d.nextDate) }))
    .sort((a, b) => (a.instant?.getTime() ?? Infinity) - (b.instant?.getTime() ?? Infinity)
      || Number(b.d.nextPrize) - Number(a.d.nextPrize));
  if (!items.length) {
    box.closest('.prize-strip')?.setAttribute('hidden', '');
    return;
  }
  box.innerHTML = items.map(({ d, instant }) => {
    const mod = MODALITIES[d.modalityId];
    // Quase todo sorteio é às 21h: o horário só aparece quando é outro (domingo, 11h).
    const hour = instant && drawHourLabel(instant) !== `${DRAW_HOUR}h` ? ` ${drawHourLabel(instant)}` : '';
    const when = instant ? `${dayLabel(instant).toLowerCase()}${hour}` : '';
    return `<button type="button" class="prize-chip" data-accent="${mod.id}" data-show-results="${mod.id}" title="Ver resultados da ${escapeHtml(mod.name)}">
      <span class="pill-dot"></span>${escapeHtml(mod.name)} <strong>${formatPrizeShort(d.nextPrize)}</strong>${when ? ` <span class="prize-chip-when">${escapeHtml(when)}</span>` : ''}
    </button>`;
  }).join('');
  markStripOverflow();
  window.removeEventListener('resize', markStripOverflow);
  window.addEventListener('resize', markStripOverflow, { passive: true });
  box.addEventListener('scroll', markStripOverflow, { passive: true });
}

// Esmaece a ponta da faixa quando ainda há prêmios escondidos à direita.
function markStripOverflow() {
  const box = $('prizeStrip');
  if (!box) return;
  const more = box.scrollWidth - box.clientWidth - box.scrollLeft > 4;
  box.classList.toggle('has-more', more);
}

// Retorna o jogo mostrado no destaque (ele não se repete na grade abaixo).
function renderHeroJackpot() {
  const box = $('heroJackpot');
  if (!box) return null;
  const best = Object.values(latestByModality)
    .filter((d) => d && formatPrize(d.nextPrize))
    .sort((a, b) => Number(b.nextPrize) - Number(a.nextPrize))[0];
  box.classList.remove('is-loading');
  box.removeAttribute('aria-busy');
  if (!best) { box.hidden = true; return null; }
  const mod = MODALITIES[best.modalityId];
  const instant = drawInstant(best.nextDate);
  box.dataset.accent = mod.id;
  box.innerHTML = `
    <p class="jackpot-kicker"><span class="pill-dot"></span>${escapeHtml(mod.name)}<span class="jackpot-contest">Concurso ${best.nextContest || ''}</span></p>
    <p class="jackpot-label">Maior prêmio da semana</p>
    <p class="jackpot-value">${formatPrize(best.nextPrize)}</p>
    <p class="jackpot-date">${instant ? `Sorteio ${dayLabel(instant).toLowerCase()}, às ${drawHourLabel(instant)}` : ''}${best.accumulated ? ' <span class="draw-badge">Acumulou</span>' : ''}</p>
    <p class="jackpot-countdown" data-countdown="${escapeHtml(best.nextDate)}"></p>
    <div class="jackpot-last">${lastResultHtml(best)}</div>
    <div class="jackpot-actions">
      <button type="button" class="jackpot-primary" data-select-modality="${mod.id}">Simular aposta</button>
      <button type="button" class="jackpot-secondary" data-pool-modality="${mod.id}">Montar bolão</button>
    </div>`;
  box.hidden = false;
  return mod.id;
}

function renderCards(featuredId) {
  const grid = $('drawCards');
  if (!grid) return;
  const cards = [...grid.querySelectorAll('[data-draw-card]')];

  cards.forEach((card) => {
    const id = card.dataset.drawCard;
    const data = latestByModality[id];
    const info = card.querySelector('[data-draw-info]');
    const badge = card.querySelector('[data-draw-badge]');
    const last = card.querySelector('[data-draw-last]');
    if (!info) return;
    if (last) last.innerHTML = data ? lastResultHtml(data) : '';
    if (!data) {
      info.innerHTML = '<p class="draw-unavailable">Prêmio indisponível no momento.</p>';
      return;
    }
    const prize = formatPrize(data.nextPrize);
    const instant = drawInstant(data.nextDate);
    if (badge) badge.hidden = !data.accumulated;
    info.innerHTML = `
      <p class="draw-label">Prêmio estimado</p>
      <p class="draw-prize">${prize || 'A divulgar'}</p>
      <p class="draw-meta">
        <span>${instant ? `${dayLabel(instant)} · ${drawHourLabel(instant)}` : 'Data a confirmar'}</span>
        ${data.nextContest ? `<span>Concurso ${data.nextContest}</span>` : ''}
      </p>
      <p class="draw-countdown" data-countdown="${escapeHtml(data.nextDate)}"></p>`;
  });

  // O jogo do destaque não se repete. A Mega-Sena (a mais procurada) vem
  // primeiro; as outras seguem pelo próximo sorteio e, no mesmo dia, pelo prêmio.
  cards.forEach((card) => { card.hidden = card.dataset.drawCard === featuredId; });
  cards
    .filter((card) => !card.hidden)
    .map((card) => {
      const data = latestByModality[card.dataset.drawCard];
      const t = data ? drawInstant(data.nextDate)?.getTime() : null;
      const first = card.dataset.drawCard === 'megasena' ? 0 : 1;
      return { card, first, t: t ?? Infinity, prize: Number(data?.nextPrize) || 0 };
    })
    .sort((a, b) => a.first - b.first || a.t - b.t || b.prize - a.prize)
    .forEach(({ card }, i) => {
      // Os dois primeiros ficam largos; com 5 cartões a grade fecha sem buracos.
      card.classList.toggle('draw-card-wide', i < 2);
      grid.appendChild(card);
    });
  cards.filter((card) => card.hidden).forEach((card) => grid.appendChild(card));
  grid.dataset.count = String(cards.filter((card) => !card.hidden).length);
}

function updateCountdowns() {
  const now = new Date();
  document.querySelectorAll('[data-countdown]').forEach((el) => {
    const instant = drawInstant(el.dataset.countdown);
    const text = instant ? countdownText(instant, now) : '';
    el.textContent = text;
    el.hidden = !text;
  });
}

export async function initDraws({ onSelect, onPool, onResults, onLoaded } = {}) {
  document.addEventListener('click', (event) => {
    const results = event.target.closest('[data-show-results]');
    if (results) { onResults?.(results.dataset.showResults); return; }
    const pool = event.target.closest('[data-pool-modality]');
    if (pool) { onPool?.(pool.dataset.poolModality); return; }
    // Os botões do destaque são criados depois do init de app.js, então são tratados aqui.
    const sim = event.target.closest('#heroJackpot [data-select-modality]');
    if (sim) onSelect?.(sim.dataset.selectModality);
  });

  const ids = Object.keys(MODALITIES);
  // Se a Caixa estiver fora do ar, usa o último concurso dos dados de reserva do site.
  const latestOrFallback = (id) => fetchLatest(id).catch(async () => {
    const [last] = await loadFallbackHistory(id);
    if (!last) throw new Error('Sem dados');
    return { ...last, modalityId: id };
  });
  const settled = await Promise.allSettled(ids.map(latestOrFallback));
  latestByModality = {};
  settled.forEach((r, i) => { if (r.status === 'fulfilled') latestByModality[ids[i]] = r.value; });

  renderCards(renderHeroJackpot());
  renderPrizeStrip();
  updateCountdowns();
  clearInterval(timer);
  timer = setInterval(updateCountdowns, 30000);
  onLoaded?.(latestByModality);
}
