// Worker Cloudflare dla bota cen paliw (wdrażany z folderu cloudflare/ przez wrangler). Robi dwie rzeczy:
//
// 1. Wyzwala bota. Harmonogram GitHub Actions bywa pomijany (zdarza się raz na dobę o przypadkowej porze),
//    więc Cron Trigger Cloudflare (wrangler.toml) co 15 minut uruchamia workflow przez API GitHuba.
//    Potrzebny sekret GITHUB_TOKEN: token fine-grained z uprawnieniem "Actions: Read and write"
//    tylko do repozytorium bota. Ustawienie: npx wrangler secret put GITHUB_TOKEN
//
// 2. Pośrednik do Monitora Polskiego (zapasowa droga, gdy serwer GitHuba nie może się połączyć).
//    GET https://<twoj-worker>.workers.dev/?url=<adres zakodowany encodeURIComponent>
//    z nagłówkiem X-Proxy-Key: <sekret PROXY_KEY>. Bez klucza Worker nic nie zwraca,
//    a pobiera tylko z domen z listy poniżej (żeby nie dało się go użyć jako otwartego proxy).

const GITHUB_REPO = 'KacPr0/Max-fuel-prices';
const GITHUB_WORKFLOW = 'bot.yml';

// Uruchamia workflow bota (workflow_dispatch z wejściem trigger=cloudflare).
async function dispatchWorkflow(env) {
  if (!env.GITHUB_TOKEN) throw new Error('Brak sekretu GITHUB_TOKEN');
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${GITHUB_WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'fuel-price-bot-cron',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ ref: 'main', inputs: { trigger: 'cloudflare' } })
  });
  // GitHub odpowiada 204 bez treści, gdy workflow został uruchomiony.
  if (res.status !== 204) {
    throw new Error(`GitHub API: HTTP ${res.status} ${await res.text()}`);
  }
}

const ALLOWED_HOSTS = ['monitorpolski.gov.pl'];

export default {
  // Cron Trigger z wrangler.toml
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      dispatchWorkflow(env)
        .then(() => console.log(`Uruchomiono workflow bota (${event.cron})`))
        .catch(err => { console.error(`Nie udało się uruchomić workflow: ${err.message}`); throw err; })
    );
  },

  async fetch(request, env) {
    if (!env.PROXY_KEY || request.headers.get('X-Proxy-Key') !== env.PROXY_KEY) {
      return new Response('Brak dostępu', { status: 401 });
    }

    const target = new URL(request.url).searchParams.get('url');
    let targetUrl;
    try {
      targetUrl = new URL(target);
    } catch {
      return new Response('Nieprawidłowy parametr url', { status: 400 });
    }
    if (!['http:', 'https:'].includes(targetUrl.protocol) || !ALLOWED_HOSTS.includes(targetUrl.hostname)) {
      return new Response('Domena niedozwolona', { status: 403 });
    }

    const upstream = await fetch(targetUrl.toString(), {
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': request.headers.get('Accept') || '*/*',
        'Accept-Language': 'pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') || 'application/octet-stream',
        'X-Proxied-From': targetUrl.hostname
      }
    });
  }
};
