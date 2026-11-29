/**
 * 数据层：读取并规整 data/recipes.json
 *
 * 这份 JSON 就是唯一数据源。想加菜，照着已有条目复制一份改内容即可。
 * 字段说明见 README.md。
 */

const DATA_URL = 'data/recipes.json';
const MAX_DIFFICULTY = 5;

export async function loadRecipes() {
  const res = await fetch(DATA_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`读取菜谱失败：HTTP ${res.status}`);
  const raw = await res.json();
  return normalizeArchive(raw);
}

function normalizeArchive(raw) {
  const list = Array.isArray(raw?.dishes) ? raw.dishes : [];
  const usedIds = new Set();
  const dishes = [];

  list.forEach((item, index) => {
    const dish = normalizeDish(item, index);
    if (!dish) return;
    // 保证 id 唯一，否则详情页会串味
    let id = dish.id;
    let n = 2;
    while (usedIds.has(id)) id = `${dish.id}-${n++}`;
    usedIds.add(id);
    dish.id = id;
    dishes.push(dish);
  });

  // 新加的菜排前面
  dishes.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  return {
    dishes,
    updatedAt: str(raw?.updatedAt),
    schemaVersion: Number(raw?.schemaVersion) || 1,
  };
}

export function normalizeDish(raw, index) {
  if (!raw || typeof raw !== 'object') return null;

  const name = str(raw.name);
  if (!name) return null;

  const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : [])
    .map((ing) => {
      if (typeof ing === 'string') {
        return { group: '主料', name: ing.trim(), amount: '', unit: '', optional: false, amountText: '' };
      }
      if (!ing || typeof ing !== 'object') return null;
      const item = {
        group: str(ing.group) || '主料',
        name: str(ing.name),
        amount: str(ing.amount),
        unit: str(ing.unit),
        optional: Boolean(ing.optional),
      };
      item.amountText = [item.amount, item.unit].filter(Boolean).join(' ');
      return item.name ? item : null;
    })
    .filter(Boolean);

  const steps = (Array.isArray(raw.steps) ? raw.steps : [])
    .map((step) => {
      if (typeof step === 'string') return { text: step.trim(), timer: 0 };
      if (!step || typeof step !== 'object') return null;
      const text = str(step.text);
      if (!text) return null;
      return {
        text,
        timer: clamp(Math.round(Number(step.timer) || 0), 0, 6 * 3600),
      };
    })
    .filter(Boolean);

  const tags = (Array.isArray(raw.tags) ? raw.tags : [])
    .map((tag) => str(tag))
    .filter(Boolean);

  // 食材分组统一按「主料 → 辅料 → 调料」排，组内保持原顺序
  const groupOrder = { 主料: 0, 辅料: 1, 调料: 2 };
  ingredients.sort(
    (a, b) => (groupOrder[a.group] ?? 3) - (groupOrder[b.group] ?? 3),
  );

  const dish = {
    id: str(raw.id) || `dish-${index + 1}`,
    name,
    subtitle: str(raw.subtitle),
    tags,
    difficulty: clamp(Math.round(Number(raw.difficulty) || 1), 1, MAX_DIFFICULTY),
    minutes: clamp(Math.round(Number(raw.minutes) || 0), 0, 9999),
    servings: clamp(Math.round(Number(raw.servings) || 0), 0, 99),
    cover: str(raw.cover) || null,
    imagePrompt: str(raw.imagePrompt),
    createdAt: str(raw.createdAt),
    notes: str(raw.notes),
    ingredients,
    steps,
  };

  dish.searchText = [
    dish.name,
    dish.subtitle,
    ...dish.tags,
    ...ingredients.map((ing) => ing.name),
  ]
    .join(' ')
    .toLowerCase();

  return dish;
}

function str(value) {
  return value == null ? '' : String(value).trim();
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
