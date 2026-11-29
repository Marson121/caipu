/**
 * 编辑器 UI
 *
 * 两个弹窗：菜品编辑（新增/修改/删除）、GitHub 设置。
 * 这里只负责收集表单和展示错误，真正的提交交给 app.js 传入的回调。
 */

import {
  getConfig,
  setConfig,
  clearConfig,
  fetchRepo,
  readFile,
  describeError,
} from './github.js';

const GROUPS = ['主料', '辅料', '调料'];
const DIFFICULTY_LABELS = [
  '1 · 很简单',
  '2 · 简单',
  '3 · 一般',
  '4 · 有点难',
  '5 · 很费功夫',
];

/* ========================= 菜品编辑 ========================= */

export function openDishEditor({ dish, onSave, onDelete }) {
  const isNew = !dish;
  const base = dish || {
    id: '',
    name: '',
    subtitle: '',
    tags: [],
    difficulty: 1,
    minutes: 30,
    servings: 2,
    cover: null,
    notes: '',
    createdAt: '',
    ingredients: [],
    steps: [],
  };

  let coverFile = null;
  let removeCover = false;
  let previewUrl = null;
  let busy = false;
  let tornDown = false;

  const mask = document.createElement('div');
  mask.className = 'sheet-mask';

  const dialog = document.createElement('div');
  dialog.className = 'sheet';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  dialog.innerHTML = `
    <form class="sheet-form" novalidate>
      <header class="sheet-head">
        <button type="button" class="btn-ghost" data-close>取消</button>
        <h2 class="sheet-title">${isNew ? '新增菜品' : '编辑菜品'}</h2>
        <button type="submit" class="btn-primary" data-save>${isNew ? '添加' : '保存'}</button>
      </header>

      <div class="sheet-body">
        <p class="form-error" data-error hidden></p>

        <label class="field">
          <span>菜名</span>
          <input name="name" maxlength="40" autocomplete="off" autofocus placeholder="例如：番茄炒蛋" value="${esc(base.name)}">
        </label>

        <label class="field">
          <span>一句话描述</span>
          <input name="subtitle" maxlength="60" autocomplete="off"
                 placeholder="酸甜刚好，永远是第一个被光盘的" value="${esc(base.subtitle)}">
        </label>

        <label class="field">
          <span>标签（逗号或顿号分隔）</span>
          <input name="tags" autocomplete="off" placeholder="家常、快手、下饭"
                 value="${esc((base.tags || []).join('、'))}">
        </label>

        <div class="form-row">
          <label class="field">
            <span>难度</span>
            <select name="difficulty">${difficultyOptions(base.difficulty)}</select>
          </label>
          <label class="field">
            <span>耗时（分钟）</span>
            <input name="minutes" type="number" min="0" max="9999" inputmode="numeric"
                   value="${Number(base.minutes) || 0}">
          </label>
          <label class="field">
            <span>几人份</span>
            <input name="servings" type="number" min="0" max="99" inputmode="numeric"
                   value="${Number(base.servings) || 1}">
          </label>
        </div>

        <div class="field">
          <span>封面</span>
          <div class="cover-edit">
            <div class="cover-preview" data-preview></div>
            <div class="cover-actions">
              <label class="btn-small">选择图片
                <input type="file" accept="image/*" data-cover-input hidden>
              </label>
              <button type="button" class="btn-small" data-cover-remove>移除封面</button>
              <p class="hint">上传前会自动压缩到长边 1200px</p>
            </div>
          </div>
        </div>

        <section class="field">
          <div class="field-head">
            <span>食材</span>
            <button type="button" class="link-btn" data-add-ingredient>＋ 添加食材</button>
          </div>
          <div class="edit-list" data-ingredients></div>
        </section>

        <section class="field">
          <div class="field-head">
            <span>步骤</span>
            <button type="button" class="link-btn" data-add-step>＋ 添加步骤</button>
          </div>
          <div class="edit-list" data-steps></div>
        </section>

        <label class="field">
          <span>私房心得</span>
          <textarea name="notes" rows="3"
                    placeholder="火候、替代食材、容易翻车的地方…">${esc(base.notes)}</textarea>
        </label>

        ${isNew ? '' : `
          <hr class="rule">
          <button type="button" class="btn-danger" data-delete>删除这道菜</button>
        `}
      </div>
    </form>`;

  const form = dialog.querySelector('form');
  const errorBox = dialog.querySelector('[data-error]');
  const ingList = dialog.querySelector('[data-ingredients]');
  const stepList = dialog.querySelector('[data-steps]');
  const saveButton = dialog.querySelector('[data-save]');

  if ((base.ingredients || []).length) {
    base.ingredients.forEach((ingredient) => ingList.appendChild(ingredientCard(ingredient)));
  } else {
    ingList.appendChild(ingredientCard({}));
  }

  if ((base.steps || []).length) {
    base.steps.forEach((step) => stepList.appendChild(stepCard(step)));
  } else {
    stepList.appendChild(stepCard({}));
  }

  renderPreview();

  /* ---------- 事件 ---------- */

  dialog.querySelector('[data-close]').addEventListener('click', () => close());

  dialog.querySelector('[data-add-ingredient]').addEventListener('click', () => {
    const card = ingredientCard({});
    ingList.appendChild(card);
    card.querySelector('.name').focus();
  });

  dialog.querySelector('[data-add-step]').addEventListener('click', () => {
    const card = stepCard({});
    stepList.appendChild(card);
    card.querySelector('.text').focus();
  });

  dialog.querySelector('[data-cover-input]').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showError('请选择图片文件');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    coverFile = file;
    removeCover = false;
    renderPreview();
  });

  dialog.querySelector('[data-cover-remove]').addEventListener('click', () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    coverFile = null;
    removeCover = true;
    renderPreview();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    hideError();

    const draft = collectDraft();
    if (!draft.name) {
      showError('菜名不能为空');
      form.querySelector('[name="name"]').focus();
      return;
    }

    setBusy(true);
    try {
      await onSave({ draft, coverFile, removeCover });
      forceClose();
    } catch (error) {
      showError(describeError(error));
      setBusy(false);
    }
  });

  const deleteButton = dialog.querySelector('[data-delete]');
  if (deleteButton) {
    deleteButton.addEventListener('click', async () => {
      if (busy) return;
      const ok = window.confirm(`确定删除「${base.name}」吗？\n会向 GitHub 提交一次删除，之后可以从提交历史里找回来。`);
      if (!ok) return;

      hideError();
      setBusy(true);
      try {
        await onDelete(base);
        forceClose();
      } catch (error) {
        showError(describeError(error));
        setBusy(false);
      }
    });
  }

  mask.addEventListener('click', () => close());
  document.addEventListener('keydown', onEscape);

  document.body.append(mask, dialog);
  document.body.classList.add('has-dialog');
  form.querySelector('[name="name"]').focus({ preventScroll: true });

  function onEscape(event) {
    if (event.key === 'Escape' && !busy) close();
  }

  /* ---------- 内部函数 ---------- */

  function renderPreview() {
    const box = dialog.querySelector('[data-preview]');
    box.textContent = '';

    const src = previewUrl || (!removeCover && base.cover ? base.cover : '');
    if (!src) {
      const span = document.createElement('span');
      span.textContent = '无封面';
      box.appendChild(span);
      return;
    }

    const img = document.createElement('img');
    img.src = src;
    img.alt = '封面预览';
    box.appendChild(img);
  }

  function collectDraft() {
    const value = (name) => {
      const el = form.querySelector(`[name="${name}"]`);
      return el ? el.value.trim() : '';
    };

    return {
      id: base.id,
      name: value('name'),
      subtitle: value('subtitle'),
      tags: value('tags').split(/[,，、\s]+/).filter(Boolean),
      difficulty: clampInt(value('difficulty'), 1, 5, 1),
      minutes: clampInt(value('minutes'), 0, 9999, 0),
      servings: clampInt(value('servings'), 0, 99, 1),
      cover: base.cover || null,
      notes: value('notes'),
      createdAt: base.createdAt || '',
      ingredients: [...ingList.querySelectorAll('.edit-card')]
        .map((card) => ({
          group: card.querySelector('.group').value,
          name: card.querySelector('.name').value.trim(),
          amount: card.querySelector('.amount').value.trim(),
          unit: card.querySelector('.unit').value.trim(),
        }))
        .filter((item) => item.name),
      steps: [...stepList.querySelectorAll('.edit-card')]
        .map((card) => ({
          text: card.querySelector('.text').value.trim(),
          timer: clampInt(card.querySelector('.timer').value, 0, 21600, 0),
        }))
        .filter((item) => item.text),
    };
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
    errorBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function hideError() {
    errorBox.hidden = true;
    errorBox.textContent = '';
  }

  function setBusy(next) {
    busy = next;
    saveButton.disabled = next;
    saveButton.textContent = next ? '提交中…' : isNew ? '添加' : '保存';
    if (deleteButton) deleteButton.disabled = next;
  }

  function close() {
    if (busy) return;
    forceClose();
  }

  function forceClose() {
    teardown();
  }

  function teardown() {
    if (tornDown) return;
    tornDown = true;

    document.removeEventListener('keydown', onEscape);

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    dialog.remove();
    mask.remove();
    document.body.classList.remove('has-dialog');
  }
}

/* ========================= 设置 ========================= */

export function openSettings({ onExport } = {}) {
  const config = getConfig() || { owner: '', repo: '', branch: 'main', token: '' };

  const mask = document.createElement('div');
  mask.className = 'sheet-mask';

  const dialog = document.createElement('div');
  dialog.className = 'sheet';
  dialog.id = 'settings-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  dialog.innerHTML = `
    <form class="sheet-form" novalidate>
      <header class="sheet-head">
        <button type="button" class="btn-ghost" data-close>关闭</button>
        <h2 class="sheet-title">设置</h2>
        <span class="sheet-spacer" aria-hidden="true"></span>
      </header>

      <div class="sheet-body">
        <section class="settings-section">
          <h3>GitHub 连接</h3>
          <p class="hint">菜谱通过 GitHub 仓库保存。配置一次即可，令牌只存在这台设备的浏览器里，不会进仓库。</p>

          <div class="form-row">
            <label class="field">
              <span>用户名 / 组织</span>
              <input name="owner" value="${esc(config.owner)}" placeholder="marson" autocomplete="off" spellcheck="false" autofocus>
            </label>
            <label class="field">
              <span>仓库名</span>
              <input name="repo" value="${esc(config.repo)}" placeholder="recipe-site" autocomplete="off" spellcheck="false">
            </label>
          </div>

          <label class="field">
            <span>分支</span>
            <input name="branch" value="${esc(config.branch || 'main')}" placeholder="main" autocomplete="off" spellcheck="false">
          </label>

          <div class="field">
            <span>访问令牌（Fine-grained token）</span>
            <div class="input-action">
              <input name="token" type="password" value="${esc(config.token)}"
                     placeholder="github_pat_…" autocomplete="off" spellcheck="false">
              <button type="button" class="btn-mini" data-toggle-token>显示</button>
              <button type="button" class="btn-mini" data-copy-token>复制</button>
            </div>
            <p class="hint" data-token-hint>只保存在这台设备的浏览器里，不会上传到站点或仓库。</p>
          </div>

          <p class="status" data-status></p>

          <div class="btn-row">
            <button type="button" class="btn-small" data-test>测试连接</button>
            <button type="submit" class="btn-primary">保存配置</button>
            <button type="button" class="btn-small" data-clear>清除配置</button>
          </div>

          <p class="hint">
            令牌需要这个仓库的 <b>Contents</b> 读写权限。生成入口：GitHub →
            Settings → Developer settings → Personal access tokens → Fine-grained tokens。
          </p>
        </section>

        <section class="settings-section">
          <h3>数据</h3>
          <p class="hint">菜谱存在仓库的 <code>data/recipes.json</code>，图片在 <code>assets/covers/</code>。备份只包含文字，图片本来就在仓库里。</p>
          <div class="btn-row">
            <button type="button" class="btn-small" data-export>下载 JSON 备份</button>
            <a class="btn-small" data-repo-link target="_blank" rel="noreferrer" hidden>在 GitHub 打开</a>
          </div>
        </section>
      </div>
    </form>`;

  const form = dialog.querySelector('form');
  const statusEl = dialog.querySelector('[data-status]');
  const linkEl = dialog.querySelector('[data-repo-link]');

  let tornDown = false;

  updateLink();

  form.addEventListener('input', updateLink);
  dialog.querySelector('[data-close]').addEventListener('click', () => closeDialog());

  dialog.querySelector('[data-test]').addEventListener('click', async () => {
    const draft = readFields();
    if (!draft.owner || !draft.repo || !draft.token) {
      setStatus('先把用户名、仓库名、令牌填完整', 'error');
      return;
    }
    await testConnection(draft);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const draft = readFields();
    if (!draft.owner || !draft.repo || !draft.token) {
      setStatus('先把用户名、仓库名、令牌填完整', 'error');
      return;
    }

    setConfig(draft);
    setStatus('已保存，正在验证…');

    try {
      await testConnection(getConfig());
    } catch (error) {
      setStatus(`已保存，但连接测试失败：${describeError(error)}`, 'error');
    }
  });

  dialog.querySelector('[data-clear]').addEventListener('click', () => {
    const ok = window.confirm('清除这台设备上保存的 GitHub 配置？（不会影响仓库里的菜谱）');
    if (!ok) return;
    clearConfig();
    form.querySelector('[name="token"]').value = '';
    setStatus('已清除配置', 'ok');
    updateLink();
  });

  const tokenInput = form.querySelector('[name="token"]');
  const toggleButton = dialog.querySelector('[data-toggle-token]');

  toggleButton.addEventListener('click', () => {
    const reveal = tokenInput.type === 'password';
    tokenInput.type = reveal ? 'text' : 'password';
    toggleButton.textContent = reveal ? '隐藏' : '显示';
  });

  dialog.querySelector('[data-copy-token]').addEventListener('click', async () => {
    if (!tokenInput.value) {
      setStatus('还没有填令牌', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(tokenInput.value);
      setStatus('令牌已复制到剪贴板', 'ok');
    } catch (_) {
      tokenInput.type = 'text';
      tokenInput.select();
      setStatus('复制失败，已选中内容，请手动复制', 'error');
    }
  });

  dialog.querySelector('[data-export]').addEventListener('click', () => {
    if (typeof onExport === 'function') onExport();
  });

  mask.addEventListener('click', () => closeDialog());
  document.addEventListener('keydown', onEscape);

  document.body.append(mask, dialog);
  document.body.classList.add('has-dialog');
  form.querySelector('[name="owner"]').focus({ preventScroll: true });

  function onEscape(event) {
    if (event.key === 'Escape') closeDialog();
  }

  /* ---------- 内部函数 ---------- */

  function readFields() {
    const value = (name) => {
      const el = form.querySelector(`[name="${name}"]`);
      return el ? el.value.trim() : '';
    };
    return {
      owner: value('owner'),
      repo: value('repo'),
      branch: value('branch') || 'main',
      token: value('token'),
    };
  }

  /**
   * 不光验证仓库能访问，还要验证 Contents 权限——
   * 只查仓库信息的话，令牌没有 Contents 权限也会"通过"，直到保存才报 403。
   */
  async function testConnection(config) {
    setStatus('测试中…');

    try {
      const repo = await fetchRepo(config);
      let note = '';

      try {
        await readFile(config, 'data/recipes.json');
        note = ' · 菜谱文件可读写';
      } catch (error) {
        if (error.status === 404) {
          note = ' · 还没有 data/recipes.json，首次保存会自动创建';
        } else {
          throw error;
        }
      }

      setStatus(`连接成功 · 默认分支 ${repo.default_branch}${note}`, 'ok');
      return true;
    } catch (error) {
      setStatus(describeError(error), 'error');
      return false;
    }
  }

  function closeDialog() {
    teardown();
  }

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    document.removeEventListener('keydown', onEscape);
    dialog.remove();
    mask.remove();
    document.body.classList.remove('has-dialog');
  }

  function setStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = `status${type ? ` ${type}` : ''}`;
  }

  function updateLink() {
    const { owner, repo, branch } = readFields();
    if (owner && repo) {
      linkEl.href = `https://github.com/${owner}/${repo}/blob/${branch || 'main'}/data/recipes.json`;
      linkEl.hidden = false;
    } else {
      linkEl.hidden = true;
    }
  }
}

/* ========================= 小组件 ========================= */

function ingredientCard(ingredient) {
  const card = document.createElement('div');
  card.className = 'edit-card';

  card.innerHTML = `
    <button type="button" class="icon-mini" data-remove aria-label="删除这项食材">×</button>
    <input class="name" placeholder="食材名称，例如：番茄" autocomplete="off"
           value="${esc(ingredient.name || '')}">
    <div class="mini-row">
      <select class="group">
        ${GROUPS.map((group) => `<option${group === (ingredient.group || '主料') ? ' selected' : ''}>${group}</option>`).join('')}
      </select>
      <input class="amount" placeholder="用量" autocomplete="off" value="${esc(ingredient.amount || '')}">
      <input class="unit" placeholder="单位" autocomplete="off" value="${esc(ingredient.unit || '')}">
    </div>`;

  card.querySelector('[data-remove]').addEventListener('click', () => card.remove());
  return card;
}

function stepCard(step) {
  const card = document.createElement('div');
  card.className = 'edit-card step-card';

  card.innerHTML = `
    <button type="button" class="icon-mini" data-remove aria-label="删除这一步">×</button>
    <textarea class="text" rows="2" placeholder="这一步怎么做">${esc(step.text || '')}</textarea>
    <div class="mini-row">
      <label class="inline-field">
        <span>计时（秒）</span>
        <input class="timer" type="number" min="0" max="21600" step="10" inputmode="numeric"
               value="${Number(step.timer) || 0}">
      </label>
      <span class="hint">0 表示不计时</span>
    </div>`;

  card.querySelector('[data-remove]').addEventListener('click', () => card.remove());
  return card;
}

function difficultyOptions(current) {
  return DIFFICULTY_LABELS
    .map((label, index) => `<option value="${index + 1}"${index + 1 === Number(current) ? ' selected' : ''}>${label}</option>`)
    .join('');
}

/* ========================= 工具 ========================= */

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function clampInt(value, min, max, fallback) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}
