import { MODALITIES, DEFAULT_MODALITY, formatNumber } from './config.js';
import {
  getModality,
  setModality,
  getTheme,
  setTheme
} from './storage.js';
import {
  showToast,
  initMobileMenu,
  initThemeToggle,
  initRouter,
  goTo,
  showConfirm
} from './ui.js';
import {
  initResults,
  loadMoreResults,
  refreshResults,
  getHistory
} from './results.js';
import {
  initSimulator,
  switchModality,
  applyNumbers,
  getSelectedNumbers,
  getSelectedExtra,
  parseUrlBet,
  clearSelection
} from './simulator.js';
import {
  initFavorites,
  renderFavoritesList,
  addFavorite,
  removeFavorite,
  getFavorite
} from './favorites.js';
import { initPool, switchPoolModality, addBetToPool, reloadPool, getPoolBetCount } from './pool.js';
import { initDraws } from './draws.js';
import { initAuth } from './auth.js';
import { initCloud } from './cloud.js';
import { savePoolRaw } from './storage.js';

let currentModality = MODALITIES[getModality()] || MODALITIES[DEFAULT_MODALITY];

// Abas de jogo (Resultados, Simulador e Bolão): todas mostram o mesmo jogo.
function initGameTabs() {
  const html = Object.values(MODALITIES)
    .map(
      (m) =>
        `<button type="button" class="game-tab" data-accent="${m.id}" data-game-tab="${m.id}" aria-pressed="false"><span class="pill-dot"></span>${m.name}</button>`
    )
    .join('');
  document.querySelectorAll('[data-game-tabs]').forEach((box) => {
    box.innerHTML = html;
  });
  syncGameTabs();

  document.addEventListener('click', async (event) => {
    const tab = event.target.closest('[data-game-tab]');
    if (!tab) return;
    const id = tab.dataset.gameTab;
    if (!MODALITIES[id] || id === currentModality.id) return;
    // No bolão, trocar de jogo apaga as apostas: confirma antes.
    if (tab.closest('[data-game-tabs-pool]') && getPoolBetCount() > 0) {
      const ok = await showConfirm(
        `Seu bolão atual de ${currentModality.name} tem apostas. Trocar para ${MODALITIES[id].name} vai apagá-las.`,
        { title: 'Trocar o jogo do bolão?', confirmText: 'Trocar e apagar', danger: true }
      );
      if (!ok) return;
    }
    changeModality(id);
  });
}

function syncGameTabs() {
  document.querySelectorAll('[data-game-tab]').forEach((tab) => {
    tab.setAttribute('aria-pressed', String(tab.dataset.gameTab === currentModality.id));
  });
  // Deixa a aba escolhida visível quando a faixa rola de lado (celular).
  document.querySelectorAll('[data-game-tabs]').forEach((box) => {
    const active = box.querySelector('[aria-pressed="true"]');
    if (active && box.scrollWidth > box.clientWidth) {
      box.scrollLeft = active.offsetLeft - (box.clientWidth - active.offsetWidth) / 2;
    }
  });
}

function applyAccent() {
  ['simulador', 'resultados', 'estatisticas', 'comparar', 'bolao', 'favoritos', 'como-jogar'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.dataset.accent = currentModality.id;
  });
}

function onModalityChange() {
  applyAccent();
  syncGameTabs();
  switchModality(currentModality);
  switchPoolModality(currentModality);
  clearCompare();
  initResults(currentModality);
  renderRules(currentModality);
  renderFavoritesList(handleFavoriteAction);
}

// Probabilidades oficiais do prêmio principal (aposta simples), conforme a Caixa.
const TOP_PRIZE_ODDS = {
  megasena: '50.063.860',
  lotofacil: '3.268.760',
  quina: '24.040.016',
  lotomania: '11.372.635',
  duplasena: '15.890.700',
  maismilionaria: '238.360.500',
};

function renderRules(mod) {
  const rulesEl = document.getElementById('rulesContent');
  if (!rulesEl) return;

  const tiers = mod.prizeTiers.map((t) => `<li>${t.label}</li>`).join('');
  const odds = TOP_PRIZE_ODDS[mod.id];
  rulesEl.innerHTML = `
    <div class="rules-grid">
      <div class="rule-tile">
        <span class="rule-kicker">Como apostar na ${mod.name}</span>
        <p>${mod.description}</p>
      </div>
      <div class="rule-tile">
        <span class="rule-kicker">Quando tem sorteio</span>
        <p>${mod.drawDays.charAt(0).toUpperCase()}${mod.drawDays.slice(1)} (horário de Brasília).</p>
      </div>
      ${odds ? `
      <div class="rule-tile rule-tile-accent">
        <span class="rule-kicker">Chance no prêmio principal</span>
        <p class="rule-big">1 em ${odds}</p>
        <span class="rule-foot">com uma aposta simples</span>
      </div>` : ''}
    </div>
    <h3 class="rules-subtitle">Faixas de premiação</h3>
    <ul class="tier-chips">${tiers}</ul>
    <p class="muted rules-note">Valide bilhetes apenas em lotéricas credenciadas ou no site/app oficial da Caixa.</p>
  `;
}

function changeModality(id) {
  if (!MODALITIES[id] || id === currentModality.id) return;
  currentModality = MODALITIES[id];
  setModality(id);
  onModalityChange();
}

// Chamado quando o bolão salvo na conta é baixado (ou apagado ao sair).
function handleCloudPool(pool) {
  if (pool && MODALITIES[pool.modalityId] && pool.modalityId !== currentModality.id) {
    changeModality(pool.modalityId); // limpa o bolão local; restauramos logo abaixo
    savePoolRaw(pool);
  }
  reloadPool();
}

function handleFavoriteAction(action, idOrName) {
  if (action === 'save') {
    const nums = getSelectedNumbers();
    if (nums.length !== currentModality.pick) {
      showToast(
        `Selecione ${currentModality.pick} números antes de salvar.`,
        'warning'
      );
      return;
    }
    const extra = currentModality.extra ? getSelectedExtra() : [];
    if (currentModality.extra && extra.length !== currentModality.extra.pick) {
      showToast(
        `Selecione ${currentModality.extra.pick} ${currentModality.extra.label.toLowerCase()}s antes de salvar.`,
        'warning'
      );
      return;
    }
    addFavorite(currentModality, nums, idOrName, extra);
    renderFavoritesList(handleFavoriteAction);
    return;
  }

  if (action === 'apply') {
    const fav = getFavorite(idOrName);
    if (!fav) return;
    changeModality(fav.modalityId);
    applyNumbers(fav.numbers, fav.extra);
    showToast(`Aposta "${fav.name}" carregada.`, 'success');
    goTo('simulador');
    return;
  }

  if (action === 'remove') {
    removeFavorite(idOrName);
    renderFavoritesList(handleFavoriteAction);
  }
}

function selectModality(id) {
  changeModality(id);
  goTo('simulador');
}

async function openPoolFor(id) {
  if (!MODALITIES[id]) return;
  if (id !== currentModality.id && getPoolBetCount() > 0) {
    const ok = await showConfirm(
      `Seu bolão atual de ${currentModality.name} tem apostas. Trocar para ${MODALITIES[id].name} vai apagá-las.`,
      { title: 'Trocar o jogo do bolão?', confirmText: 'Trocar e apagar', danger: true }
    );
    if (!ok) {
      goTo('bolao');
      return;
    }
  }
  changeModality(id);
  goTo('bolao');
}

function showResultsFor(id) {
  changeModality(id);
  goTo('resultados');
}

function initModalityShortcuts() {
  document.querySelectorAll('[data-select-modality]').forEach((el) => {
    el.addEventListener('click', () => selectModality(el.dataset.selectModality));
  });
}

function applyUrlParams() {
  const bet = parseUrlBet();
  if (!bet || !MODALITIES[bet.modalityId]) return;

  changeModality(bet.modalityId);
  applyNumbers(bet.numbers, bet.extra);
  showToast('Aposta carregada do link compartilhado.', 'info');
  // Remove os parâmetros para que recarregar a página não sobrescreva a seleção.
  window.history.replaceState(null, '', location.pathname + location.hash);
}

function clearCompare() {
  ['compareA', 'compareB'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
  const out = document.getElementById('compareResult');
  if (out) out.innerHTML = '';
}

function populateCompareSelects() {
  const history = getHistory();
  const a = document.getElementById('compareA');
  const b = document.getElementById('compareB');
  if (!a || !b || !history.length) return;

  const options = history
    .map((h) => `<option value="${Number(h.contest)}">Concurso ${Number(h.contest)} (${String(h.date).replace(/[<>&"]/g, '')})</option>`)
    .join('');

  a.innerHTML = options;
  b.innerHTML = options;
  if (history.length > 1) b.selectedIndex = 1;
}

function initCompare() {
  const btn = document.getElementById('btnCompare');
  const a = document.getElementById('compareA');
  const b = document.getElementById('compareB');
  const out = document.getElementById('compareResult');

  btn?.addEventListener('click', () => {
    const history = getHistory();
    const ca = Number(a?.value);
    const cb = Number(b?.value);
    const ra = history.find((h) => h.contest === ca);
    const rb = history.find((h) => h.contest === cb);

    if (!ra || !rb) {
      out.innerHTML = '<p class="state-message state-error">Selecione dois concursos listados nos resultados.</p>';
      return;
    }

    const setA = new Set(ra.balls);
    const setB = new Set(rb.balls);
    const common = rb.balls.filter((n) => setA.has(n));
    // Bolinhas dos dois concursos; as que se repetem ficam com a cor do jogo.
    const row = (r, other) => `
      <div class="compare-row">
        <span class="compare-label">Concurso ${Number(r.contest)}</span>
        <div class="mini-balls">${r.balls
          .map((n) => `<span class="mini-ball${other.has(n) ? ' is-common' : ''}">${formatNumber(n, currentModality)}</span>`)
          .join('')}</div>
      </div>`;

    out.innerHTML = `
      <p class="compare-summary">${common.length
        ? `<strong>${common.length} ${common.length === 1 ? 'dezena se repetiu' : 'dezenas se repetiram'}</strong> entre os concursos ${ra.contest} e ${rb.contest}.`
        : `Nenhuma dezena se repetiu entre os concursos ${ra.contest} e ${rb.contest}.`}</p>
      <div class="compare-rows">${row(ra, setB)}${row(rb, setA)}</div>
    `;
  });
}

function init() {
  setTheme(getTheme());
  initMobileMenu();
  const yearEl = document.getElementById('footerYear');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  initThemeToggle(setTheme);
  initCloud({
    onFavoritesLoaded: () => renderFavoritesList(handleFavoriteAction),
    onPoolLoaded: handleCloudPool
  });
  initAuth().catch(() => {
    document.getElementById('authArea')?.replaceChildren();
  });

  initGameTabs();
  applyAccent();
  initModalityShortcuts();
  renderRules(currentModality);
  initSimulator(currentModality);
  initResults(currentModality, () => populateCompareSelects());

  initFavorites(handleFavoriteAction);
  initPool(currentModality);

  document.getElementById('btnAddToPool')?.addEventListener('click', () => {
    const nums = getSelectedNumbers();
    if (nums.length !== currentModality.pick) {
      showToast(`Selecione ${currentModality.pick} números para incluir no bolão.`, 'warning');
      return;
    }
    if (currentModality.extra && getSelectedExtra().length !== currentModality.extra.pick) {
      showToast(
        `Selecione ${currentModality.extra.pick} ${currentModality.extra.label.toLowerCase()}s para incluir no bolão.`,
        'warning'
      );
      return;
    }
    addBetToPool(nums, currentModality.extra ? getSelectedExtra() : undefined);
    goTo('bolao');
  });

  // Atalho no painel do simulador: usa o nome digitado em "Apostas favoritas", se houver.
  document.getElementById('btnFavorite')?.addEventListener('click', () => {
    const input = document.getElementById('favoriteName');
    const name = input?.value?.trim() || `Aposta ${new Date().toLocaleDateString('pt-BR')}`;
    const before = document.querySelectorAll('#favoritesList .favorite-item').length;
    handleFavoriteAction('save', name);
    if (document.querySelectorAll('#favoritesList .favorite-item').length > before && input) input.value = '';
  });

  document.getElementById('loadMoreResults')?.addEventListener('click', async () => {
    await loadMoreResults();
    populateCompareSelects();
  });
  document.getElementById('btnRefreshResults')?.addEventListener('click', () =>
    refreshResults()
  );

  initCompare();
  applyUrlParams();
  initDraws({ onSelect: selectModality, onPool: openPoolFor, onResults: showResultsFor });
  initRouter();
}

init();
