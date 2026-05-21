const express = require('express');
const { XMLParser } = require('fast-xml-parser');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const CACHE_DURATION = 10 * 60 * 1000;

const RSS_FEEDS = {
  semiconductor: [
    { url: 'https://www.eetimes.com/feed/', label: 'EE Times' },
    { url: 'https://semiengineering.com/feed/', label: 'SemiEngineering' },
    { url: 'https://www.tomshardware.com/feeds/all', label: 'Tom\'s Hardware' },
    { url: 'https://www.anandtech.com/feed', label: 'AnandTech' },
  ],
  ai: [
    { url: 'https://news.ycombinator.com/rss', label: 'Hacker News' },
    { url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', label: 'The Verge AI' },
    { url: 'https://techcrunch.com/category/artificial-intelligence/feed/', label: 'TechCrunch AI' },
    { url: 'https://www.wired.com/feed/tag/ai/latest/rss', label: 'Wired AI' },
  ],
  bitcoin: [
    { url: 'https://bitcoinmagazine.com/feed', label: 'Bitcoin Magazine' },
    { url: 'https://cointelegraph.com/rss', label: 'CoinTelegraph' },
    { url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', label: 'CoinDesk' },
    { url: 'https://news.bitcoin.com/feed/', label: 'Bitcoin.com News' },
  ],
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: 'text',
});

let cache = { data: null, timestamp: null, category: null };

async function fetchFeed(feed) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const response = await globalThis.fetch(feed.url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TechNewsAggregator/1.0' },
    });
    clearTimeout(timeout);

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    // Handle charset properly
    const contentType = response.headers.get('content-type') || '';
    let text;
    const charsetMatch = contentType.match(/charset=([^;]+)/i);
    if (charsetMatch && (charsetMatch[1].toLowerCase() === 'gbk' || charsetMatch[1].toLowerCase() === 'gb2312')) {
      const buffer = await response.arrayBuffer();
      text = new TextDecoder('gbk').decode(buffer);
    } else {
      text = await response.text();
    }

    const result = parser.parse(text);

    // Handle both 'item' and 'entry' (Atom) formats
    const channel = result?.rss?.channel || result?.feed;
    let items = channel?.item || channel?.entry || [];
    if (!Array.isArray(items)) items = [items];

    return items.slice(0, 15).map((item) => {
      const titleVal = item.title;
      const linkVal = item.link || item['@_href'] || (Array.isArray(item.link) ? item.link[0]['@_href'] : item.link);
      const descVal = item.description || item.summary || item['content:encoded'] || '';
      return {
        title: cleanText(typeof titleVal === 'object' ? (titleVal.text || titleVal['@_term'] || '') : (titleVal || 'Untitled')),
        link: typeof linkVal === 'object' ? (linkVal['@_href'] || linkVal.text || '#') : (linkVal || '#'),
        description: cleanDescription(typeof descVal === 'object' ? (descVal.text || '') : (descVal || '')),
        pubDate: item.pubDate || item.published || item.updated || item['dc:date'] || '',
        source: feed.label,
        category: getCategoryByUrl(feed.url),
      };
    });
  } catch (err) {
    console.log(`Feed error (${feed.label}): ${err.message}`);
    return [];
  }
}

function cleanText(text) {
  if (typeof text !== 'string') return String(text);
  return text.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&ldquo;/g, '"').replace(/&rdquo;/g, '"')
    .replace(/&lsquo;/g, "'").replace(/&rsquo;/g, "'")
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .trim();
}

function cleanDescription(html) {
  if (typeof html !== 'string') return '';
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&ldquo;/g, '"').replace(/&rdquo;/g, '"')
    .replace(/&lsquo;/g, "'").replace(/&rsquo;/g, "'")
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/\s+/g, ' ').trim().substring(0, 300);
}

function getCategoryByUrl(url) {
  for (const [cat, feeds] of Object.entries(RSS_FEEDS)) {
    if (feeds.some((f) => f.url === url)) return cat;
  }
  return 'general';
}

async function fetchAllNews() {
  const allFeeds = Object.values(RSS_FEEDS).flat();
  const results = await Promise.allSettled(allFeeds.map(fetchFeed));
  return results
    .filter((r) => r.status === 'fulfilled')
    .flatMap((r) => r.value)
    .sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
}

async function translateText(text) {
  if (!text) return '';
  try {
    const encoded = encodeURIComponent(text.substring(0, 4500));
    const url = `https://api.mymemory.translated.net/get?q=${encoded}&langpair=en|zh-CN`;
    const res = await globalThis.fetch(url, {
      headers: { 'User-Agent': 'TechNewsAggregator/1.0' },
    });
    const buffer = await res.arrayBuffer();
    const responseText = new TextDecoder('utf-8').decode(buffer);
    const data = JSON.parse(responseText);
    return data?.responseData?.translatedText || text;
  } catch {
    return text;
  }
}

async function getNews(category) {
  const now = Date.now();
  if (cache.data && cache.category === category && now - cache.timestamp < CACHE_DURATION) {
    return cache.data;
  }

  let news;
  if (category && category !== 'all') {
    const feeds = RSS_FEEDS[category];
    if (!feeds) return [];
    const results = await Promise.allSettled(feeds.map(fetchFeed));
    news = results
      .filter((r) => r.status === 'fulfilled')
      .flatMap((r) => r.value)
      .sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  } else {
    news = await fetchAllNews();
  }

  cache = { data: news, timestamp: now, category: category || 'all' };
  return news;
}

// Middleware
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Routes
app.get('/api/news', async (req, res) => {
  try {
    const category = req.query.category || 'all';
    const news = await getNews(category);
    res.json({ success: true, count: news.length, data: news });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/translate', async (req, res) => {
  const { text } = req.body || {};
  if (!text) return res.json({ translated: '' });
  const translated = await translateText(text);
  res.json({ translated });
});

app.post('/api/translate-batch', async (req, res) => {
  const { texts } = req.body || {};
  if (!Array.isArray(texts)) return res.json({ results: [] });

  const results = [];
  for (let i = 0; i < texts.length; i += 5) {
    const batch = texts.slice(i, i + 5);
    const batchResults = await Promise.all(batch.map((t) => translateText(t)));
    results.push(...batchResults);
    if (i + 5 < texts.length) {
      await new Promise((r) => setTimeout(r, 1200));
    }
  }
  res.json({ results });
});

app.listen(PORT, () => {
  console.log(`Tech News Site running at http://localhost:${PORT}`);
});
