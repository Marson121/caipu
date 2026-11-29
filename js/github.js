/**
 * GitHub 读写层
 *
 * 站点本身是静态的，没有服务器。编辑功能通过 GitHub Contents API 直接把
 * data/recipes.json（和封面图）提交回仓库，GitHub Pages 随后自动重新发布。
 *
 * 配置（仓库 + 令牌）存在浏览器 localStorage 里，不会进仓库、不会公开。
 * 建议用 Fine-grained token，只授权你这一个仓库的 Contents 读写。
 */

const API = 'https://api.github.com';
const CONFIG_KEY = 'xiaozhao:github';

/* ---------------- 配置 ---------------- */

export function getConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    const cfg = JSON.parse(raw);
    if (!cfg || !cfg.owner || !cfg.repo || !cfg.token) return null;
    return {
      owner: String(cfg.owner).trim(),
      repo: String(cfg.repo).trim(),
      branch: String(cfg.branch || 'main').trim() || 'main',
      token: String(cfg.token).trim(),
    };
  } catch (_) {
    return null;
  }
}

export function setConfig(config) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify({
    owner: String(config.owner).trim(),
    repo: String(config.repo).trim(),
    branch: String(config.branch || 'main').trim() || 'main',
    token: String(config.token).trim(),
  }));
}

export function clearConfig() {
  localStorage.removeItem(CONFIG_KEY);
}

export function isConfigured() {
  return getConfig() !== null;
}

/* ---------------- 请求 ---------------- */

function repoUrl(config, path) {
  const base = `${API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
  if (!path) return base;

  // 注意：查询串要在编码之后拼回去。
  // 之前这里把整个 "data/recipes.json?ref=main" 一起丢进 encodePath，
  // 问号被编码成 %3F，GitHub 会去找一个叫 "recipes.json?ref=main" 的文件 → 永远 404。
  const [rawPath, query] = String(path).split('?');
  return `${base}/${encodePath(rawPath)}${query ? `?${query}` : ''}`;
}

function encodePath(path) {
  return String(path)
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function request(config, path, options = {}) {
  let response;
  try {
    response = await fetch(repoUrl(config, path), {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${config.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.headers || {}),
      },
    });
  } catch (_) {
    const error = new Error('网络请求失败');
    error.status = 0;
    throw error;
  }

  if (!response.ok) {
    let message = '';
    try {
      const data = await response.json();
      message = data && data.message ? data.message : '';
    } catch (_) {
      /* 忽略非 JSON 响应 */
    }
    const error = new Error(message || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  if (response.status === 204) return null;
  return response.json();
}

/** 取仓库基本信息，用来验证配置、拿默认分支 */
export async function fetchRepo(config) {
  return request(config, '');
}

/** 读取文件：返回文本和用于更新的 sha */
export async function readFile(config, path) {
  const data = await request(
    config,
    `contents/${path}?ref=${encodeURIComponent(config.branch)}`,
  );
  return {
    text: data && data.content ? base64ToUtf8(data.content) : '',
    sha: data ? data.sha : undefined,
  };
}

/** 读取 JSON 文件 */
export async function readJson(config, path) {
  const { text, sha } = await readFile(config, path);
  return { data: JSON.parse(text), sha };
}

/**
 * 新建或更新文件。
 * 更新已有文件时必须带上 readFile 拿到的 sha，否则 GitHub 会拒绝。
 */
export async function writeFile(config, path, base64Content, message, sha) {
  const body = {
    message,
    content: base64Content,
    branch: config.branch,
  };
  if (sha) body.sha = sha;

  return request(config, `contents/${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * 删除文件（需要 readFile 拿到的 sha）。
 * 用于清理被替换掉的旧封面，失败可以直接忽略。
 */
export async function deleteFile(config, path, sha, message) {
  return request(config, `contents/${path}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sha, branch: config.branch }),
  });
}

/* ---------------- 编码工具 ---------------- */

/** UTF-8 字符串 → base64（不依赖已废弃的 unescape） */
export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** base64 → UTF-8 字符串（GitHub 会带换行，先去掉） */
export function base64ToUtf8(base64) {
  const clean = String(base64).replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/** Blob → base64（用 FileReader，避免大图爆栈） */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

/* ---------------- 错误文案 ---------------- */

export function describeError(error) {
  if (!error) return '未知错误';

  const status = error.status;
  if (!status) {
    // 自己抛的业务错误（例如「还没配置」）直接显示原文
    return error.message || '操作失败';
  }

  switch (status) {
    case 401:
      return '令牌无效或已过期，请到 GitHub 重新生成';
    case 403:
      return '令牌权限不足：检查令牌的 Repository access 是否选中了这个仓库，以及 Contents 权限是否为 Read and write';
    case 404:
      return '找不到仓库或文件：检查用户名、仓库名、分支是否写对；私有仓库还需要令牌有访问权限';
    case 409:
      return '文件刚被其他地方改动过，请重试一次';
    case 422:
      return '提交被拒绝：分支名可能不对（空仓库还没有这个分支，先上传一次文件），或内容为空';
    case 429:
      return '请求太频繁，稍等一会儿再试';
    default:
      return `GitHub 返回 ${status}${error.message ? `：${error.message}` : ''}`;
  }
}
