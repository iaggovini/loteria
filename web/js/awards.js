/**
 * Aba "Premiações": visão comparativa de todas as modalidades com o rateio
 * pago no último concurso, custo da aposta simples e chance no prêmio principal.
 */
import { MODALITIES, TOP_PRIZE_ODDS, formatMoney, prizeTableRows } from './config.js';
import { formatPrize } from './draws.js';

let activeFilter = 'all';
let cachedData = null;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Monta as linhas da tabela de premiação de uma modalidade a partir do
 * resultado mais recente (ou das faixas configuradas quando indisponível).
 */
export function buildAwardRows(mod, result) {
  const prizes = Array.isArray(result?.prizes) ? result.prizes : [];
  if (prizes.length) return prizes;
  return mod.prizeTiers.map((t) => ({ label: t.label, winners: null, value: null }));
}

function renderTabs() {
  const tabsEl = document.getElementById('awardsTabs');
  if (!tabsEl) return;

  const tabs = [
    `<button type="button" class="game-tab" data-award-filter="all" aria-pressed="${activeFilter === 'all'}">Todas</button>`,
    ...Object.values(MODALITIES).map(
      (m) =>
        `<button type="button" class="game-tab" data-accent="${m.id}" data-award-filter="${m.id}" aria-pressed="${activeFilter === m.id}"><span class="pill-dot"></span>${escapeHtml(m.name)}</button>`
    )
  ];
  tabsEl.innerHTML = tabs.join('');
}

function renderCard(mod, result) {
  const rows = prizeTableRows(mod, buildAwardRows(mod, result), escapeHtml);

  const badge = result
    ? result.accumulated
      ? '<span class="badge badge-accumulated">Acumulou</span>'
      : '<span class="badge badge-winner">Teve ganhador</span>'
    : '';

  const contestMeta = result
    ? `Concurso ${escapeHtml(result.contest)}${result.date ? ` · ${escapeHtml(result.date)}` : ''}`
    : 'Último rateio indisponível';

  const nextPrize = result ? formatPrize(result.nextPrize) : null;
  const odds = TOP_PRIZE_ODDS[mod.id];

  return `
    <article class="award-card" data-accent="${mod.id}">
      <header class="award-head">
        <div class="award-title-row">
          <span class="draw-name"><span class="pill-dot"></span>${escapeHtml(mod.name)}</span>
          ${badge}
        </div>
        <p class="award-contest">${contestMeta}</p>
      </header>

      <div class="award-facts">
        <div class="award-fact">
          <span class="award-fact-label">Aposta simples</span>
          <strong>${formatMoney(mod.price)}</strong>
        </div>
        <div class="award-fact">
          <span class="award-fact-label">Chance principal</span>
          <strong>${odds ? `1 em ${odds}` : '—'}</strong>
        </div>
        <div class="award-fact award-fact-next">
          <span class="award-fact-label">Próximo estimado</span>
          <strong>${nextPrize || 'A divulgar'}</strong>
        </div>
      </div>

      <div class="award-table-wrap">
        <table class="prize-table">
          <caption>Faixas de premiação</caption>
          <thead>
            <tr>
              <th scope="col">Faixa</th>
              <th scope="col">Ganhadores</th>
              <th scope="col">Prêmio</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>

      <footer class="award-actions">
        <button type="button" class="btn-draw-primary" data-award-select="${mod.id}">Simular</button>
        <button type="button" class="btn-draw-secondary" data-show-results="${mod.id}">Ver resultados</button>
      </footer>
    </article>`;
}

export function renderAwards(latestByModality = cachedData) {
  if (latestByModality) cachedData = latestByModality;
  const grid = document.getElementById('awardsGrid');
  if (!grid) return;

  const mods = Object.values(MODALITIES).filter(
    (m) => activeFilter === 'all' || m.id === activeFilter
  );
  grid.dataset.count = String(mods.length);
  grid.innerHTML = mods.map((m) => renderCard(m, cachedData?.[m.id] || null)).join('');
}

export function initAwards({ onSelect } = {}) {
  renderTabs();

  const tabsEl = document.getElementById('awardsTabs');
  tabsEl?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-award-filter]');
    if (!btn) return;
    const next = btn.dataset.awardFilter;
    if (next === activeFilter) return;
    activeFilter = next;
    renderTabs();
    renderAwards();
  });

  const grid = document.getElementById('awardsGrid');
  grid?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-award-select]');
    if (btn) onSelect?.(btn.dataset.awardSelect);
  });
}
