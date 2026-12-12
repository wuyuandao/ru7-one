// Single catch-all entry for all /api/* endpoints.
//
// Why: Vercel Hobby plan allows at most 12 Serverless Functions per
// deployment, and this project has 55 endpoints. The handlers therefore
// live in api/_handlers/ (underscore-prefixed folders are not routed as
// functions) and are dispatched here by path. Every original URL is
// unchanged; the frontend needs no changes.
//
// Exceptions:
// - /api/us-fundamentals stays its own function (api/us-fundamentals.js)
//   because it pins the iad1 region for US data sources; a static segment
//   wins over this catch-all, so it never reaches the dispatcher.
// - /api/dex/* used to be vercel.json rewrites to DexScreener. A catch-all
//   function would shadow afterFiles rewrites, so the proxy lives here.

const ROUTES = {
  'ai-screen': () => import('./_handlers/ai-screen.js'),
  'ai-stock-take': () => import('./_handlers/ai-stock-take.js'),
  'alpha': () => import('./_handlers/alpha.js'),
  'aster': () => import('./_handlers/aster.js'),
  'binance': () => import('./_handlers/binance.js'),
  'bot1/chat': () => import('./_handlers/bot1/chat.js'),
  'bot1/verify-invite': () => import('./_handlers/bot1/verify-invite.js'),
  'bybit-closed-pnl': () => import('./_handlers/bybit-closed-pnl.js'),
  'cex-earn': () => import('./_handlers/cex-earn.js'),
  'cg': () => import('./_handlers/cg.js'),
  'coinank': () => import('./_handlers/coinank.js'),
  'coinglass': () => import('./_handlers/coinglass.js'),
  'cron/refresh-rh': () => import('./_handlers/cron/refresh-rh.js'),
  'dataroma': () => import('./_handlers/dataroma.js'),
  'defi/lp-leaders': () => import('./_handlers/defi/lp-leaders.js'),
  'defi/lp-wallet': () => import('./_handlers/defi/lp-wallet.js'),
  'defi/pools': () => import('./_handlers/defi/pools.js'),
  'finnhub': () => import('./_handlers/finnhub.js'),
  'finra-short': () => import('./_handlers/finra-short.js'),
  'fng': () => import('./_handlers/fng.js'),
  'futhist': () => import('./_handlers/futhist.js'),
  'grok-x': () => import('./_handlers/grok-x.js'),
  'gt': () => import('./_handlers/gt.js'),
  'health': () => import('./_handlers/health.js'),
  'hl': () => import('./_handlers/hl.js'),
  'hot-digest': () => import('./_handlers/hot-digest.js'),
  'hyperbot': () => import('./_handlers/hyperbot.js'),
  'klines': () => import('./_handlers/klines.js'),
  'kol-portfolio': () => import('./_handlers/kol-portfolio.js'),
  'kr-exchange': () => import('./_handlers/kr-exchange.js'),
  'ladder': () => import('./_handlers/ladder.js'),
  'liqmap': () => import('./_handlers/liqmap.js'),
  'lsratio': () => import('./_handlers/lsratio.js'),
  'netflow': () => import('./_handlers/netflow.js'),
  'news': () => import('./_handlers/news.js'),
  'oi': () => import('./_handlers/oi.js'),
  'perplist': () => import('./_handlers/perplist.js'),
  'polygon-gex': () => import('./_handlers/polygon-gex.js'),
  'polymarket': () => import('./_handlers/polymarket.js'),
  'rh-ct': () => import('./_handlers/rh-ct.js'),
  'rhchain': () => import('./_handlers/rhchain.js'),
  'solrpc': () => import('./_handlers/solrpc.js'),
  'sosovalue-etf': () => import('./_handlers/sosovalue-etf.js'),
  'square-sentiment': () => import('./_handlers/square-sentiment.js'),
  'stock-trending': () => import('./_handlers/stock-trending.js'),
  'translate': () => import('./_handlers/translate.js'),
  'trending': () => import('./_handlers/trending.js'),
  'us-earnings-week': () => import('./_handlers/us-earnings-week.js'),
  'us-market-news': () => import('./_handlers/us-market-news.js'),
  'volflat': () => import('./_handlers/volflat.js'),
  'whale': () => import('./_handlers/whale.js'),
  'yahoo': () => import('./_handlers/yahoo.js'),
};

// Former dynamic-segment files: api/sig/[type].js, api/tool/[name].js.
// The handlers read the segment from req.query, exactly as Vercel used to
// populate it, so the dispatcher sets it the same way.
const DYNAMIC = [
  { prefix: 'sig', param: 'type', load: () => import('./_handlers/sig/[type].js') },
  { prefix: 'tool', param: 'name', load: () => import('./_handlers/tool/[name].js') },
];

async function dexProxy(req, res, segments) {
  let target = null;
  if (segments.length === 2 && segments[1] === 'search') {
    target = 'https://api.dexscreener.com/latest/dex/search';
  } else if (segments.length === 4 && segments[1] === 'token-pairs') {
    target = 'https://api.dexscreener.com/token-pairs/v1/'
      + encodeURIComponent(segments[2]) + '/' + encodeURIComponent(segments[3]);
  }
  if (!target) {
    return res.status(404).json({ error: 'not_found', path: '/api/' + segments.join('/') });
  }
  const qs = (req.url || '').split('?')[1];
  const r = await fetch(target + (qs ? '?' + qs : ''), {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  const body = await r.text();
  res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json; charset=utf-8');
  return res.status(r.status).send(body);
}

function segmentsFromUrl(req) {
  const pathname = String(req.url || '').split('?')[0];
  if (pathname !== '/api' && !pathname.startsWith('/api/')) return null;
  return pathname
    .slice('/api'.length)
    .split('/')
    .filter((s) => s !== '')
    .map((s) => {
      try { return decodeURIComponent(s).trim(); } catch { return s.trim(); }
    });
}

export default async function handler(req, res) {
  req.query = req.query || {};
  // Path segments, in order of preference:
  // 1. __p query param: vercel.json rewrites multi-segment /api/* paths
  //    here with the original path in __p, because a plain-function
  //    catch-all file only matches a single segment on Vercel.
  // 2. req.url pathname: single-segment paths reach this function
  //    directly. (Vercel's plain Node runtime does not populate
  //    req.query.route for a catch-all file; that is a Next.js
  //    convention, and relying on it 404'd every endpoint.)
  // 3. req.query.route, as a last-resort fallback.
  let segments = null;
  if (typeof req.query.__p === 'string' && req.query.__p !== '') {
    segments = req.query.__p.split('/').filter((s) => s !== '')
      .map((s) => {
        try { return decodeURIComponent(s).trim(); } catch { return s.trim(); }
      });
  }
  delete req.query.__p;
  if (!segments || !segments.length) segments = segmentsFromUrl(req);
  if (!segments || !segments.length) {
    const raw = req.query.route;
    segments = (Array.isArray(raw) ? raw : [raw])
      .filter((s) => s !== undefined && s !== null && s !== '')
      .map(String);
  }
  // The catch-all param is dispatcher plumbing; handlers must not see it
  // (sig/[type] forwards the rest of req.query upstream, tool/[name]
  // treats it as tool arguments).
  delete req.query.route;

  // Tolerate /api/alpha.js style URLs.
  if (segments.length && segments[segments.length - 1].endsWith('.js')) {
    segments[segments.length - 1] = segments[segments.length - 1].slice(0, -3);
  }

  try {
    if (segments[0] === 'dex') return await dexProxy(req, res, segments);

    let load = ROUTES[segments.join('/')];
    if (!load && segments.length === 2) {
      const dyn = DYNAMIC.find((d) => d.prefix === segments[0]);
      if (dyn) {
        req.query[dyn.param] = segments[1];
        load = dyn.load;
      }
    }
    if (!load) {
      return res.status(404).json({ error: 'not_found', path: '/api/' + segments.join('/') });
    }
    const mod = await load();
    // Bundled by @vercel/node, a handler's ESM default export can arrive
    // wrapped as mod.default.default (CJS interop); locally it is
    // mod.default. Accept both shapes.
    const fn = typeof mod.default === 'function' ? mod.default
      : typeof (mod.default && mod.default.default) === 'function' ? mod.default.default
      : typeof mod === 'function' ? mod
      : null;
    if (!fn) throw new Error('handler module has no callable default export');
    return await fn(req, res);
  } catch (e) {
    if (!res.headersSent) {
      return res.status(500).json({ error: 'handler_failed', message: e && e.message });
    }
    return undefined;
  }
}
