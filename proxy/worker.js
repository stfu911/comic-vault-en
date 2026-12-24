/**
 * Comic Vault Proxy — Authenticated Google Drive API v3 Worker
 *
 * Required Cloudflare Worker Secrets (Settings -> Variables and Secrets):
 *   - GDRIVE_CLIENT_ID
 *   - GDRIVE_CLIENT_SECRET
 *   - GDRIVE_REFRESH_TOKEN
 *
 * Optional: falls back to unauthenticated Drive download if secrets are not set.
 */

let cachedToken = null;
let cachedTokenExpiry = 0;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type',
};

async function getAccessToken(env) {
  const now = Date.now();
  if (cachedToken && now < cachedTokenExpiry - 60_000) {
    return cachedToken;
  }
  const body = new URLSearchParams({
    client_id: env.GDRIVE_CLIENT_ID,
    client_secret: env.GDRIVE_CLIENT_SECRET,
    refresh_token: env.GDRIVE_REFRESH_TOKEN,
    grant_type: 'refresh_token',
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    throw new Error(`OAuth token refresh failed (${res.status})`);
  }
  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExpiry = now + (Number(data.expires_in || 3600) * 1000);
  return cachedToken;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const fileId = url.searchParams.get('id');
    if (!fileId || !/^[A-Za-z0-9_-]{10,100}$/.test(fileId)) {
      return new Response('Missing or invalid ?id=', { status: 400, headers: CORS_HEADERS });
    }

    const range = request.headers.get('Range');
    const upstreamHeaders = new Headers();
    if (range) upstreamHeaders.set('Range', range);

    let upstreamUrl;
    const hasOAuth = env.GDRIVE_CLIENT_ID && env.GDRIVE_CLIENT_SECRET && env.GDRIVE_REFRESH_TOKEN;

    if (hasOAuth) {
      try {
        const token = await getAccessToken(env);
        upstreamUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
        upstreamHeaders.set('Authorization', `Bearer ${token}`);
      } catch (err) {
        return new Response(`Drive auth error: ${err.message}`, { status: 502, headers: CORS_HEADERS });
      }
    } else {
      upstreamUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
    }

    const upstream = await fetch(upstreamUrl, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
    });

    const outHeaders = new Headers(CORS_HEADERS);
    for (const h of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges']) {
      const val = upstream.headers.get(h);
      if (val) outHeaders.set(h, val);
    }
    // Cache valid binary responses at Cloudflare edge for 1 hour to reduce Drive calls further
    const ct = (upstream.headers.get('Content-Type') || '').toLowerCase();
    if (upstream.ok && !ct.includes('text/html')) {
      outHeaders.set('Cache-Control', 'public, max-age=3600');
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  },
};
