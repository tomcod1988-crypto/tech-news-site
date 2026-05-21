const CATEGORY_MAP = {
  semiconductor: '半导体',
  ai: '人工智能',
  bitcoin: '比特币',
  general: '综合',
};

let currentCategory = 'all';
let currentNews = [];

const newsGrid = document.getElementById('newsGrid');
const loadingEl = document.getElementById('loading');
const translateLoadingEl = document.getElementById('translateLoading');
const emptyState = document.getElementById('emptyState');
const translateBtn = document.getElementById('translateBtn');
const refreshBtn = document.getElementById('refreshBtn');

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  return d.toLocaleDateString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}

function truncateText(text, maxLen) {
  if (!text || text.length <= maxLen) return text || '';
  return text.substring(0, maxLen) + '...';
}

async function loadNews(category) {
  newsGrid.innerHTML = '';
  emptyState.classList.add('hidden');
  loadingEl.classList.remove('hidden');
  translateBtn.disabled = true;

  try {
    const res = await fetch(`/api/news?category=${category}`);
    const json = await res.json();

    loadingEl.classList.add('hidden');
    translateBtn.disabled = false;

    if (!json.success || !json.data || json.data.length === 0) {
      emptyState.classList.remove('hidden');
      currentNews = [];
      return;
    }

    currentNews = json.data;
    renderNews(currentNews);
  } catch (err) {
    loadingEl.classList.add('hidden');
    translateBtn.disabled = false;
    newsGrid.innerHTML = `<div class="empty-state"><p>加载失败: ${err.message}</p></div>`;
  }
}

function renderNews(news) {
  newsGrid.innerHTML = '';

  news.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = 'news-card';
    card.dataset.index = index;

    const catLabel = CATEGORY_MAP[item.category] || item.category;

    card.innerHTML = `
      <div class="card-header">
        <span class="category-badge ${item.category}">${catLabel}</span>
        <span class="source-tag">${item.source}</span>
      </div>
      <div class="card-body">
        <h3><a href="${item.link}" target="_blank" rel="noopener">${item.title}</a></h3>
        <p class="description">${truncateText(item.description, 200)}</p>
      </div>
      <div class="card-footer">
        <span class="date">${formatDate(item.pubDate)}</span>
        <button class="translate-icon" data-index="${index}" title="翻译此条">翻译</button>
      </div>
    `;

    newsGrid.appendChild(card);
  });

  // Bind per-card translate buttons
  document.querySelectorAll('.translate-icon').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = parseInt(btn.dataset.index);
      const item = currentNews[idx];
      if (!item) return;

      btn.disabled = true;
      btn.textContent = '翻译中...';

      try {
        const res = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: `${item.title}\n---\n${item.description}` }),
        });
        const data = await res.json();

        const parts = data.translated.split('\n---\n');
        const card = btn.closest('.news-card');
        const titleEl = card.querySelector('h3 a');
        const descEl = card.querySelector('.description');
        if (parts[0]) titleEl.textContent = parts[0];
        if (parts[1]) descEl.textContent = truncateText(parts[1], 200);

        btn.textContent = '已翻译';
        btn.disabled = false;
      } catch {
        btn.textContent = '翻译失败';
        btn.disabled = false;
      }
    });
  });
}

// Category buttons
document.querySelectorAll('.cat-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.cat-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentCategory = btn.dataset.category;
    loadNews(currentCategory);
  });
});

// Translate all
translateBtn.addEventListener('click', async () => {
  if (currentNews.length === 0) return;

  translateBtn.disabled = true;
  translateLoadingEl.classList.remove('hidden');

  // Translate in batches
  const cards = document.querySelectorAll('.news-card');
  for (let i = 0; i < cards.length; i += 5) {
    const batchCards = Array.from(cards).slice(i, i + 5);
    const batchItems = batchCards.map((c) => {
      const idx = parseInt(c.dataset.index);
      return currentNews[idx];
    });

    const texts = batchItems.map((item) => `${item.title}\n---\n${item.description}`);

    try {
      const res = await fetch('/api/translate-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts }),
      });
      const data = await res.json();

      batchCards.forEach((card, j) => {
        const parts = (data.results[j] || '').split('\n---\n');
        const titleEl = card.querySelector('h3 a');
        const descEl = card.querySelector('.description');
        const transBtn = card.querySelector('.translate-icon');
        if (parts[0]) titleEl.textContent = parts[0];
        if (parts[1]) descEl.textContent = truncateText(parts[1], 200);
        if (transBtn) transBtn.textContent = '已翻译';
      });
    } catch {
      // skip batch on error
    }

    if (i + 5 < cards.length) {
      await new Promise((r) => setTimeout(r, 1200));
    }
  }

  translateLoadingEl.classList.add('hidden');
  translateBtn.disabled = false;
});

// Refresh
refreshBtn.addEventListener('click', () => {
  // Force cache refresh by loading with a short delay
  loadNews(currentCategory);
});

// Initial load
loadNews('all');
