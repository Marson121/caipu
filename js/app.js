/**
 * 小灶 · 我的菜谱
 * 页面渲染与交互（原生 JS，无构建步骤）
 */

import { loadRecipes, normalizeDish } from './data.js';
import {
  getConfig,
  writeFile,
  readJson,
  readFile,
  deleteFile,
  utf8ToBase64,
  blobToBase64,
} from './github.js';
import { openDishEditor, openSettings } from './editor.js';

/* ========================= 常量 ========================= */

const THEME_KEY = 'xiaozhao:theme';
const CHECK_PREFIX = 'xiaozhao:check:';
const SITE_TITLE = '小灶 · 我的菜谱';

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.2v5.1l3.2 1.9"/>',
  users:
    '<path d="M15.6 19.6v-1.2a3.9 3.9 0 0 0-3.9-3.9H6.2a3.9 3.9 0 0 0-3.9 3.9v1.2"/><circle cx="9" cy="7.1" r="3.5"/><path d="M16.7 4.1a3.5 3.5 0 0 1 0 6.4M21.6 19.6v-1.2a3.9 3.9 0 0 0-2.9-3.8"/>',
  timer: '<circle cx="12" cy="13.2" r="7.4"/><path d="M12 9.6v3.6l2.4 1.5M9.5 2.6h5"/>',
  back: '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  bowl:
    '<path d="M3.6 11.4h16.8c0 4.6-3.8 8.4-8.4 8.4s-8.4-3.8-8.4-8.4Z"/><path d="M2 22h20"/><path d="M8.6 5.2c0 1.9-1.3 2.1-1.3 3.9M12.4 3.4c0 2-1.3 2.2-1.3 4.1M16.2 5.2c0 1.9-1.3 2.1-1.3 3.9"/>',
};

/* ========================= 状态 ========================= */

const state = {
  dishes: [],
  updatedAt: '',
  query: '',
  tag: null,
  error: null,
  restoreScroll: null,
};

const view = document.getElementById('view');
const toastEl = document.getElementById('toast');
const footerNote = document.getElementById('footer-note');

// 刚上传的封面在部署完成前先用本地 Blob 显示，避免“存了却看不到”
const localCovers = new Map();

const timers = new Map();
let toastTimer = 0;
let audioCtx = null;

/* ========================= 启动 ========================= */

boot();

async function boot() {
  wireEvents();
  syncThemeMeta();
  renderSkeleton();

  try {
    const data = await loadRecipes();
    state.dishes = data.dishes;
    state.updatedAt = data.updatedAt;
    footerNote.textContent = footerText();
    route();
  } catch (error) {
    state.error = error;
    renderError();
  }

  registerServiceWorker();
}

function footerText() {
  const parts = [`共 ${state.dishes.length} 道菜`];
  if (state.updatedAt) parts.push(`更新于 ${state.updatedAt}`);
  return parts.join(' · ');
}

/* ========================= 路由 ========================= */

function route() {
  if (state.error) return;

  const match = location.hash.match(/^#\/d\/([^/?#]+)/);
  const wasDetail = document.body.classList.contains('is-detail');
  clearAllTimers();

  if (match) {
    if (!wasDetail && window.scrollY > 0) state.restoreScroll = window.scrollY;
    let id = match[1];
    try {
      id = decodeURIComponent(id);
    } catch (_) {
      /* 保持原样 */
    }
    renderDetail(state.dishes.find((dish) => dish.id === id) || null);
  } else {
    renderHome();
  }
}

function renderHome() {
  document.body.classList.remove('is-detail');
  document.title = SITE_TITLE;
  view.innerHTML = homeTemplate();

  const input = document.getElementById('search');
  if (input) input.value = state.query;

  renderTags();
  renderGrid();
  syncClearButton();
  footerNote.textContent = footerText();

  const y = state.restoreScroll;
  state.restoreScroll = null;
  window.scrollTo(0, y == null ? 0 : y);
}

function renderDetail(dish) {
  document.body.classList.add('is-detail');
  clearAllTimers();

  if (!dish) {
    document.title = `没找到这道菜 · ${SITE_TITLE}`;
    view.innerHTML = notFoundTemplate();
    window.scrollTo(0, 0);
    return;
  }

  document.title = `${dish.name} · 小灶`;
  view.innerHTML = detailTemplate(dish);
  window.scrollTo(0, 0);
}

/* ========================= 模板 ========================= */

function homeTemplate() {
  return `
    <section class="home">
      <div class="wrap">
        <div class="hero">
          <p class="eyebrow">私房菜谱</p>
          <h1>今天想吃点什么</h1>
          <p class="hero-sub">${state.dishes.length} 道菜，慢慢攒下来的家常味道</p>
        </div>

        <div class="search-row">
          <div class="search">
            ${svg(ICONS.search)}
            <input id="search" type="search" placeholder="搜菜名、食材、标签"
                   autocomplete="off" enterkeyhint="search" aria-label="搜索菜谱">
            <button class="search-clear" type="button" data-action="clear-search"
                    aria-label="清空搜索" hidden>×</button>
          </div>
        </div>

        <div class="chips" id="tags" role="group" aria-label="按标签筛选"></div>

        <div class="result-line">
          <span id="result-count"></span>
          <button class="link-btn" type="button" data-action="add">＋ 添加菜品</button>
        </div>

        <div class="grid" id="grid"></div>

        <div class="empty" id="empty" hidden>
          <div class="empty-mark">${svg(ICONS.bowl)}</div>
          <p class="empty-title">没有找到这道菜</p>
          <p class="empty-hint">换个关键词，或者清空筛选再看看</p>
          <button class="btn" type="button" data-action="clear-all">清空筛选</button>
        </div>
      </div>
    </section>`;
}

function cardTemplate(dish, index) {
  return `
    <article class="card" style="--i:${Math.min(index, 11)}">
      <a class="card-link" href="#/d/${encodeURIComponent(dish.id)}">
        ${coverMarkup(dish)}
        <div class="card-body">
          <h2 class="card-title">${esc(dish.name)}</h2>
          <p class="card-meta">
            ${svg(ICONS.clock)}
            <span>${dish.minutes} 分钟</span>
            <span class="sep">·</span>
            <span>${dish.servings} 人份</span>
          </p>
        </div>
      </a>
    </article>`;
}

function coverMarkup(dish, detail = false) {
  const cls = detail ? 'detail-cover' : 'cover';
  const preview = localCovers.get(dish.id) || null;
  const coverSrc = preview || dish.cover;

  const media = coverSrc
    ? `<img src="${esc(coverSrc)}" alt="${esc(dish.name)}"
            data-fallback-tone="${toneFor(dish.id)}"
            data-fallback-glyph="${esc(firstChar(dish.name))}"
            ${detail ? '' : 'loading="lazy"'} decoding="async">`
    : `<div class="cover-art" data-tone="${toneFor(dish.id)}">
         <span class="cover-glyph">${esc(firstChar(dish.name))}</span>
       </div>`;

  const tag = !detail && dish.tags.length
    ? `<span class="cover-tag">${esc(dish.tags[0])}</span>`
    : '';

  return `<div class="${cls}">${media}${tag}</div>`;
}

function detailTemplate(dish) {
  const checked = loadChecked(dish.id);
  const groups = inlineGroups(dish);

  const ingredients = groups
    .map((group) => `
      <p class="ing-group">${esc(group.name)}</p>
      <ul>
        ${group.items.map((ing) => {
          const on = checked.has(ing.index);
          return `
          <li>
            <button class="ing" type="button" role="checkbox" aria-checked="${on}"
                    data-action="check" data-index="${ing.index}">
              <span class="box" aria-hidden="true"></span>
              <span class="ing-name">${esc(ing.name)}${ing.optional ? '<span class="opt">（可选）</span>' : ''}</span>
              <span class="ing-amt">${esc(ing.amountText)}</span>
            </button>
          </li>`;
        }).join('')}
      </ul>`)
    .join('');

  const steps = dish.steps
    .map((step, index) => `
      <li class="step">
        <span class="step-no">${index + 1}</span>
        <div class="step-body">
          <p class="step-text">${esc(step.text)}</p>
          ${step.timer > 0 ? `
            <button class="timer-btn" type="button" data-action="timer"
                    data-key="${esc(dish.id)}:${index}" data-seconds="${step.timer}"
                    aria-label="开始 ${formatClock(step.timer)} 计时">
              ${svg(ICONS.timer)}
              <span class="timer-label">${formatClock(step.timer)}</span>
            </button>` : ''}
        </div>
      </li>`)
    .join('');

  return `
    <article class="detail">
      <div class="wrap">
        <div class="detail-bar">
          <a class="back" href="#/">${svg(ICONS.back)}<span>返回全部</span></a>
          <button class="link-btn" type="button" data-action="edit">编辑</button>
        </div>

        ${coverMarkup(dish, true)}

        <header class="detail-head">
          ${dish.tags.length
            ? `<div class="detail-tags">${dish.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>`
            : ''}
          <h1 class="detail-title">${esc(dish.name)}</h1>
          ${dish.subtitle ? `<p class="detail-sub">${esc(dish.subtitle)}</p>` : ''}
          <ul class="meta">
            <li>${svg(ICONS.clock)}<span>${dish.minutes} 分钟</span></li>
            <li>${svg(ICONS.users)}<span>${dish.servings} 人份</span></li>
            <li><span class="stars" aria-label="难度 ${dish.difficulty} 星，共 5 星"><span class="stars-on">${'★'.repeat(dish.difficulty)}</span><span class="stars-off">${'☆'.repeat(5 - dish.difficulty)}</span></span></li>
          </ul>
        </header>

        <div class="detail-body">
          <section class="panel panel-ingredients">
            <div class="panel-head">
              <h2>食材</h2>
              <button class="clear-check" type="button" data-action="clear-check">清空勾选</button>
            </div>
            ${ingredients}
          </section>

          <section class="section-steps">
            <h2 class="section-title">做法</h2>
            <ol class="step-list">${steps}</ol>
          </section>

          ${dish.notes
            ? `<section class="notes">
                 <h2>私房心得</h2>
                 <p>${esc(dish.notes).replace(/\n/g, '<br>')}</p>
               </section>`
            : ''}
        </div>
      </div>
    </article>`;
}

function notFoundTemplate() {
  return `
    <section class="empty">
      <div class="empty-mark">${svg(ICONS.bowl)}</div>
      <p class="empty-title">没找到这道菜</p>
      <p class="empty-hint">它可能已经被删掉了，或者链接不太对</p>
      <a class="btn" href="#/">回到全部菜谱</a>
    </section>`;
}

function errorTemplate() {
  return `
    <section class="error">
      <h1>菜谱数据没加载出来</h1>
      <p>如果你是把 <code>index.html</code> 直接双击打开的，浏览器会拦截本地文件读取。</p>
      <p>在项目目录里启动一个本地服务器就行：</p>
      <pre>cd recipe-site
python3 -m http.server 8000</pre>
      <p>然后访问 <code>http://localhost:8000</code>。部署到线上后不会再有这个问题。</p>
      <button class="btn" type="button" data-action="retry">重新加载</button>
    </section>`;
}

function skeletonTemplate() {
  const cards = Array.from({ length: 6 }, () => `
    <div class="sk-card">
      <div class="sk-cover"></div>
      <div class="sk-line"></div>
    </div>`).join('');

  return `
    <section class="home">
      <div class="wrap">
        <div class="hero">
          <p class="eyebrow">私房菜谱</p>
          <h1>今天想吃点什么</h1>
          <p class="hero-sub">正在摆盘…</p>
        </div>
        <div class="skeleton-grid">${cards}</div>
      </div>
    </section>`;
}

/* ========================= 渲染 ========================= */

function renderSkeleton() {
  view.innerHTML = skeletonTemplate();
}

function renderError() {
  document.body.classList.remove('is-detail');
  document.title = SITE_TITLE;
  view.innerHTML = errorTemplate();
  footerNote.textContent = '数据加载失败';
}

function renderTags() {
  const el = document.getElementById('tags');
  if (!el) return;

  const tags = allTags();
  const chips = [
    `<button class="chip" type="button" data-action="tag" data-tag=""
             aria-pressed="${state.tag === null}">全部</button>`,
    ...tags.map((tag) => `
      <button class="chip" type="button" data-action="tag" data-tag="${esc(tag)}"
              aria-pressed="${state.tag === tag}">${esc(tag)}</button>`),
  ];

  el.innerHTML = chips.join('');
}

function renderGrid() {
  const grid = document.getElementById('grid');
  if (!grid) return;

  const list = visibleDishes();

  grid.classList.toggle('no-anim', grid.dataset.filled === 'true');
  grid.dataset.filled = 'true';
  grid.innerHTML = list.map((dish, index) => cardTemplate(dish, index)).join('');

  const empty = document.getElementById('empty');
  if (empty) empty.hidden = list.length > 0;

  const count = document.getElementById('result-count');
  if (count) {
    count.textContent = list.length === state.dishes.length
      ? `全部 ${state.dishes.length} 道`
      : `找到 ${list.length} 道`;
  }
}

function allTags() {
  const counter = new Map();
  state.dishes.forEach((dish) => {
    dish.tags.forEach((tag) => counter.set(tag, (counter.get(tag) || 0) + 1));
  });

  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'))
    .map(([tag]) => tag)
    .slice(0, 16);
}

function visibleDishes() {
  const query = state.query.trim().toLowerCase();
  return state.dishes.filter((dish) => {
    if (state.tag && !dish.tags.includes(state.tag)) return false;
    if (!query) return true;
    return dish.searchText.includes(query);
  });
}

function inlineGroups(dish) {
  const order = [];
  const map = new Map();

  dish.ingredients.forEach((ing, index) => {
    if (!map.has(ing.group)) {
      map.set(ing.group, []);
      order.push(ing.group);
    }
    map.get(ing.group).push({ ...ing, index });
  });

  return order.map((name) => ({ name, items: map.get(name) }));
}

/* ========================= 交互 ========================= */

function wireEvents() {
  window.addEventListener('hashchange', route);

  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('keydown', onKeydown);

  // 图片挂了（被删掉、路径错、网络抖）就回退成彩色占位卡，不显示破图
  document.addEventListener('error', (event) => {
    const img = event.target;
    if (!img || img.tagName !== 'IMG' || !img.dataset.fallbackTone) return;

    const art = document.createElement('div');
    art.className = 'cover-art';
    art.dataset.tone = img.dataset.fallbackTone;

    const glyph = document.createElement('span');
    glyph.className = 'cover-glyph';
    glyph.textContent = img.dataset.fallbackGlyph || '菜';

    art.appendChild(glyph);
    img.replaceWith(art);
  }, true);

  window.addEventListener('scroll', () => {
    const header = document.querySelector('.site-header');
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 4);
  }, { passive: true });
}

function onClick(event) {
  const target = event.target.closest('[data-action]');
  if (!target) return;

  switch (target.dataset.action) {
    case 'random':
      event.preventDefault();
      pickRandom();
      break;
    case 'theme':
      toggleTheme();
      break;
    case 'settings':
      openSettings({ onExport: downloadBackup });
      break;
    case 'add':
      startCreate();
      break;
    case 'edit':
      startEdit();
      break;
    case 'tag':
      setTag(target.dataset.tag || '');
      break;
    case 'clear-search':
      setQuery('');
      break;
    case 'clear-all':
      state.tag = null;
      setQuery('');
      renderTags();
      break;
    case 'clear-check':
      clearChecked();
      break;
    case 'check':
      toggleCheck(target);
      break;
    case 'timer':
      toggleTimer(target);
      break;
    case 'retry':
      location.reload();
      break;
    default:
      break;
  }
}

function onInput(event) {
  if (event.target.id !== 'search') return;
  state.query = event.target.value;
  renderGrid();
  syncClearButton();
}

function onKeydown(event) {
  const input = document.getElementById('search');
  const typing = document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);

  if (event.key === '/' && !typing) {
    event.preventDefault();
    if (input) input.focus();
    return;
  }

  if (event.key === 'Escape' && input && document.activeElement === input) {
    setQuery('');
  }
}

/* ---------- 筛选 ---------- */

function setQuery(value) {
  state.query = value;
  const input = document.getElementById('search');
  if (input) input.value = value;
  renderGrid();
  syncClearButton();
  if (input && value) input.focus();
}

function syncClearButton() {
  const button = document.querySelector('.search-clear');
  if (button) button.hidden = state.query.length === 0;
}

function setTag(tag) {
  const next = tag === '' ? null : tag;
  state.tag = state.tag === next ? null : next;

  document.querySelectorAll('.chip[data-action="tag"]').forEach((chip) => {
    const chipTag = chip.dataset.tag || null;
    chip.setAttribute('aria-pressed', String(chipTag === state.tag));
  });

  renderGrid();
}

function pickRandom() {
  if (!state.dishes.length) return;

  const filtered = visibleDishes();
  const pool = filtered.length ? filtered : state.dishes;
  const dish = pool[Math.floor(Math.random() * pool.length)];

  showToast(`今晚就吃：${dish.name}`);
  location.hash = `#/d/${encodeURIComponent(dish.id)}`;
}

/* ---------- 食材勾选 ---------- */

function currentDish() {
  const match = location.hash.match(/^#\/d\/([^/?#]+)/);
  if (!match) return null;
  let id = match[1];
  try {
    id = decodeURIComponent(id);
  } catch (_) {
    /* ignore */
  }
  return state.dishes.find((dish) => dish.id === id) || null;
}

function loadChecked(dishId) {
  try {
    const raw = JSON.parse(localStorage.getItem(CHECK_PREFIX + dishId) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(Number).filter(Number.isFinite) : []);
  } catch (_) {
    return new Set();
  }
}

function saveChecked(dishId, set) {
  try {
    localStorage.setItem(CHECK_PREFIX + dishId, JSON.stringify([...set]));
  } catch (_) {
    /* 隐私模式下可能写入失败，忽略即可 */
  }
}

function toggleCheck(button) {
  const dish = currentDish();
  if (!dish) return;

  const index = Number(button.dataset.index);
  if (!Number.isFinite(index)) return;

  const set = loadChecked(dish.id);
  if (set.has(index)) set.delete(index);
  else set.add(index);

  saveChecked(dish.id, set);
  button.setAttribute('aria-checked', String(set.has(index)));
}

function clearChecked() {
  const dish = currentDish();
  if (!dish) return;

  saveChecked(dish.id, new Set());
  document.querySelectorAll('.ing[data-index]').forEach((button) => {
    button.setAttribute('aria-checked', 'false');
  });
  showToast('已清空勾选');
}

/* ---------- 编辑与保存 ---------- */

function startCreate() {
  if (!getConfig()) {
    openSettings({ onExport: downloadBackup });
    showToast('先配置 GitHub 才能编辑菜谱');
    return;
  }
  openDishEditor({ dish: null, onSave: saveDish, onDelete: null });
}

function startEdit() {
  const dish = currentDish();
  if (!dish) return;

  if (!getConfig()) {
    openSettings({ onExport: downloadBackup });
    showToast('先配置 GitHub 才能编辑菜谱');
    return;
  }
  openDishEditor({ dish, onSave: saveDish, onDelete: deleteDish });
}

async function saveDish({ draft, coverFile, removeCover }) {
  const config = getConfig();
  if (!config) throw new Error('还没配置 GitHub，先点右上角齿轮完成设置');

  const id = draft.id || newDishId();
  const record = toStoredDish({ ...draft, id });
  const previousCover = draft.cover || null;

  // 1. 有封面就先传图片。
  //    文件名带时间戳：换封面等于换 URL，浏览器不会继续拿旧的缓存图。
  if (coverFile) {
    const blob = await compressImage(coverFile);
    const path = `assets/covers/${id}-${Date.now().toString(36)}.jpg`;
    await writeFile(config, path, await blobToBase64(blob), `封面：${record.name}`);
    record.cover = path;

    // 部署完成前，先用本地 Blob 显示，别让人以为没存上
    const previousUrl = localCovers.get(id);
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    localCovers.set(id, URL.createObjectURL(blob));
  } else if (removeCover) {
    record.cover = null;
    const previousUrl = localCovers.get(id);
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    localCovers.delete(id);
  }

  // 2. 以仓库里的最新版本为底，替换或插入这一道菜
  //    仓库里还没有这个文件时（第一次用）就当作空菜谱，保存时一并创建
  let archive;
  let sha;

  try {
    const latest = await readJson(config, 'data/recipes.json');
    archive = latest.data;
    sha = latest.sha;
  } catch (error) {
    if (error.status !== 404) throw error;
    archive = { schemaVersion: 1, updatedAt: todayISO(), dishes: [] };
    sha = undefined;
  }

  const list = Array.isArray(archive.dishes) ? archive.dishes.slice() : [];
  const index = list.findIndex((item) => item && item.id === record.id);

  if (index >= 0) list[index] = record;
  else list.unshift(record);

  archive.dishes = list;
  archive.updatedAt = todayISO();

  // 3. 提交
  await writeFile(
    config,
    'data/recipes.json',
    utf8ToBase64(`${JSON.stringify(archive, null, 2)}\n`),
    `${index >= 0 ? '修改' : '新增'}菜谱：${record.name}`,
    sha,
  );

  applyLocalDish(record);

  // 旧封面文件清掉，避免仓库里堆孤儿图；失败不影响保存结果
  if (previousCover && previousCover.startsWith('assets/covers/') && previousCover !== record.cover) {
    await removeCoverFile(config, previousCover, record.name);
  }

  if (index >= 0) {
    route();
  } else {
    location.hash = `#/d/${encodeURIComponent(record.id)}`;
  }

  showToast(`已提交到 GitHub，Pages 重新发布约需 1 分钟`);
  return record;
}

async function removeCoverFile(config, path, dishName) {
  try {
    const { sha } = await readFile(config, path);
    await deleteFile(config, path, sha, `删除旧封面：${dishName}`);
  } catch (_) {
    /* 删不掉就算了，不影响菜谱本身 */
  }
}

async function deleteDish(dish) {
  const config = getConfig();
  if (!config) throw new Error('还没配置 GitHub，先点右上角齿轮完成设置');

  const { data: archive, sha } = await readJson(config, 'data/recipes.json');
  const list = (Array.isArray(archive.dishes) ? archive.dishes : [])
    .filter((item) => !item || item.id !== dish.id);

  archive.dishes = list;
  archive.updatedAt = todayISO();

  await writeFile(
    config,
    'data/recipes.json',
    utf8ToBase64(`${JSON.stringify(archive, null, 2)}\n`),
    `删除菜谱：${dish.name}`,
    sha,
  );

  state.dishes = state.dishes.filter((item) => item.id !== dish.id);
  location.hash = '#/';
  showToast('已删除，Pages 重新发布约需 1 分钟');
}

function applyLocalDish(record) {
  const normalized = normalizeDish(record, 0);
  if (!normalized) return;

  normalized.id = record.id;
  state.dishes = [normalized, ...state.dishes.filter((dish) => dish.id !== normalized.id)];
  state.dishes.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

function toStoredDish(dish) {
  return {
    id: dish.id,
    name: dish.name,
    subtitle: dish.subtitle || '',
    tags: Array.isArray(dish.tags) ? dish.tags : [],
    difficulty: Number(dish.difficulty) || 1,
    minutes: Number(dish.minutes) || 0,
    servings: Number(dish.servings) || 0,
    cover: dish.cover || null,
    imagePrompt: dish.imagePrompt || '',
    createdAt: dish.createdAt || todayISO(),
    notes: dish.notes || '',
    ingredients: (dish.ingredients || [])
      .map((item) => ({
        group: item.group || '主料',
        name: String(item.name || '').trim(),
        amount: String(item.amount || '').trim(),
        unit: String(item.unit || '').trim(),
      }))
      .filter((item) => item.name),
    steps: (dish.steps || [])
      .map((step) => {
        const text = String(step.text || '').trim();
        if (!text) return null;
        const timer = Math.max(0, Math.round(Number(step.timer) || 0));
        return timer > 0 ? { text, timer } : { text };
      })
      .filter(Boolean),
  };
}

function downloadBackup() {
  const archive = {
    schemaVersion: 1,
    updatedAt: todayISO(),
    dishes: state.dishes.map(toStoredDish),
  };

  const blob = new Blob([`${JSON.stringify(archive, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = `recipes-${todayISO()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('已导出 JSON 备份');
}

/** 压缩到长边 1200px 的 JPEG，手机原图动辄 3–5MB */
async function compressImage(file, maxSide = 1200, quality = 0.82) {
  const bitmap = await loadBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);

  if (typeof bitmap.close === 'function') bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('图片处理失败'))),
      'image/jpeg',
      quality,
    );
  });
}

function loadBitmap(file) {
  if (typeof window.createImageBitmap === 'function') {
    return window.createImageBitmap(file).catch(() => loadImageElement(file));
  }
  return loadImageElement(file);
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败'));
    };
    image.src = url;
  });
}

function newDishId() {
  return `dish-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 4)}`;
}

function todayISO() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/* ---------- 计时器 ---------- */

function toggleTimer(button) {
  const key = button.dataset.key;
  if (!key) return;

  if (timers.has(key)) {
    stopTimer(key);
    resetTimerButton(button);
    return;
  }

  startTimer(button, key);
}

function startTimer(button, key) {
  const total = Number(button.dataset.seconds) || 0;
  if (total <= 0) return;

  const label = button.querySelector('.timer-label');
  let remaining = total;

  const paint = () => {
    button.classList.add('is-running');
    button.classList.remove('is-done');
    if (label) label.textContent = formatClock(remaining);
    button.setAttribute('aria-label', `剩余 ${formatClock(remaining)}，点击取消计时`);
  };

  paint();

  const id = window.setInterval(() => {
    remaining -= 1;

    if (remaining <= 0) {
      window.clearInterval(id);
      timers.delete(key);
      button.classList.remove('is-running');
      button.classList.add('is-done');
      if (label) label.textContent = '时间到';
      button.setAttribute('aria-label', '计时结束，点击重新计时');
      beep();
      if (navigator.vibrate) navigator.vibrate([120, 80, 120]);

      window.setTimeout(() => {
        if (timers.has(key)) return;
        button.classList.remove('is-done');
        resetTimerButton(button);
      }, 8000);
      return;
    }

    paint();
  }, 1000);

  timers.set(key, { id, button });
}

function stopTimer(key) {
  const entry = timers.get(key);
  if (!entry) return;
  window.clearInterval(entry.id);
  timers.delete(key);
}

function resetTimerButton(button) {
  const total = Number(button.dataset.seconds) || 0;
  const label = button.querySelector('.timer-label');
  button.classList.remove('is-running', 'is-done');
  if (label) label.textContent = formatClock(total);
  button.setAttribute('aria-label', `开始 ${formatClock(total)} 计时`);
}

function clearAllTimers() {
  timers.forEach((entry) => window.clearInterval(entry.id));
  timers.clear();
}

function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  }
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function beep() {
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;

    audioCtx = audioCtx || new AudioCtor();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const now = audioCtx.currentTime;
    [0, 0.3].forEach((offset, index) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = index === 0 ? 880 : 1180;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.22, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.24);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.26);
    });
  } catch (_) {
    /* 静音环境忽略 */
  }
}

/* ---------- 主题 ---------- */

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (_) {
    /* ignore */
  }
  showToast(next === 'dark' ? '已切换到夜间模式' : '已切换到日间模式');
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  syncThemeMeta();
}

function syncThemeMeta() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#151310' : '#FAF6EF');
}

/* ---------- 其它 ---------- */

function showToast(text) {
  if (!toastEl) return;
  toastEl.textContent = text;
  toastEl.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, 2400);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;

  window.addEventListener('load', () => {
    // updateViaCache: 'none' —— 让浏览器每次都去网络拿 sw.js，
    // 否则 GitHub Pages 的 10 分钟缓存会让手机迟迟收不到新版本。
    navigator.serviceWorker
      .register('sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update().catch(() => {}))
      .catch(() => {
        /* 本地预览或权限受限时静默失败 */
      });
  });
}

/* ========================= 工具 ========================= */

function svg(inner) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
            aria-hidden="true">${inner}</svg>`;
}

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function firstChar(name) {
  return String(name).trim().charAt(0) || '菜';
}

function toneFor(id) {
  let hash = 5381;
  const text = String(id);
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  }
  return hash % 6;
}
