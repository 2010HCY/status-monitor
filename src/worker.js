function logEvent(type, info = {}) {
    const time = new Date().toISOString();
    const logObj = { time, type, ...info };
    console.log(JSON.stringify(logObj));
}

function getSites(env) {
    const sites = [];
    let i = 1;
    while (env[`SITE_${i}`]) {
        const siteConfig = env[`SITE_${i}`];
        const logo = siteConfig.logo || '';
        
        sites.push({
            url: siteConfig.url,
            name: siteConfig.name,
            logo: logo
        });
        i++;
    }
    return sites;
}

async function handleRequest(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname === '/__internal/cache/purge') {
        if (request.method !== 'POST' || ctx.props?.internalCachePurge !== true) {
            return new Response('Not Found', {
                status: 404,
                headers: { 'Cache-Control': 'no-store' }
            });
        }

        const result = await ctx.cache.purge({ pathPrefixes: ['/api/status'] });
        if (!result.success) {
            console.error('cache purge failed', JSON.stringify(result.errors));
            return new Response('Cache purge failed', { status: 500, headers: { 'Cache-Control': 'no-store' } });
        }

        return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }

    if (pathname === '/' || pathname === '/index.html' || pathname === '/status.js' || pathname === '/style.css' || pathname.startsWith('/img/')) {
        return handleCachedAsset(request, env, pathname);
    }

    if (pathname === "/api/status" && request.method === "GET") {
        return getStatus(env);
    }

    return new Response('Not Found', {
        status: 404,
        headers: {
            'Cache-Control': 'no-store',
            'Cloudflare-CDN-Cache-Control': 'no-store'
        }
    });
}

async function handleCachedAsset(request, env, pathname) {
    if (pathname === '/' || pathname === '/index.html') {
        const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("x-forwarded-for") || "";
        const ua = request.headers.get('user-agent') || "";
        const referer = request.headers.get("referer") || "";
        logEvent("access", { ip, ua, referer, url: request.url });
    }

    try {
        const assetPath = pathname === '/' ? '/index.html' : pathname;
        const assetRequest = new Request(new URL(assetPath, 'https://example.com'), { method: 'GET' });
        const assetResponse = await env.ASSETS.fetch(assetRequest);

        if (assetResponse.status === 200) {
            const modifiedResponse = new Response(assetResponse.body, assetResponse);
            let cacheTtl = 0;

            if (assetPath.endsWith('.html')) {
                cacheTtl = 7200;
            } else if (assetPath.endsWith('.js') || assetPath.endsWith('.css')) {
                cacheTtl = 7200;
            } else if (assetPath.startsWith('/img/') || assetPath.endsWith('.png') || assetPath.endsWith('.svg') || assetPath.endsWith('.jpg') || assetPath.endsWith('.jpeg') || assetPath.endsWith('.gif')) {
                cacheTtl = 7200;
            }

            if (cacheTtl > 0) {
                modifiedResponse.headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
                modifiedResponse.headers.set('Cloudflare-CDN-Cache-Control', `public, max-age=${cacheTtl}`);
            }

            return modifiedResponse;
        }
    } catch (error) {
        console.error(`获取资源失败 ${pathname}:`, error);
    }

    return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

const fetchWithTimeout = async (url, options, timeout = 10000) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    const headers = {
        'User-Agent': 'TeaHush-Status-Monitor/1.0 (Cloudflare-Worker)',
        ...(options?.headers || {})
    };
    try {
        const response = await fetch(url, { ...options, headers, signal: controller.signal });
        clearTimeout(timeoutId);
        return response;
    } catch (error) {
        clearTimeout(timeoutId);
        throw error;
    }
};

async function refreshAllSiteStatus(STATUS, SITES) {
    let now = new Date();
    let updateTime = now.toISOString();
    let batchSites = [];
    
    const siteMap = new Map(SITES.map((site, index) => [site.url, { ...site, index }]));
    
    await Promise.all(
        SITES.map(async (site) => {
            let status, isUp = false, reason = '';
            const requestTime = new Date().toISOString();
            try {
                const response = await fetchWithTimeout(site.url, { method: 'GET' }, 10000);
                status = response.status;
                isUp = status === 200;
                reason = isUp ? '' : `Status code: ${status}`;
            } catch (error) {
                status = '-';
                reason = error.message || error.toString();
            }
            const siteInfo = siteMap.get(site.url);
            batchSites.push({
                url: site.url,
                name: site.name,
                logo: site.logo,
                status,
                isUp,
                reason,
                requestTime,
                _index: siteInfo.index
            });

            let msg = `${site.name} 状态：${status}${isUp ? ' 正常' : ' 异常'}${reason ? '，原因：' + reason : ''}`;
            console.log(msg);
        })
    );

    batchSites.sort((a, b) => a._index - b._index);
    
    let oldRaw = await STATUS.get('status');
    let fullData = oldRaw ? JSON.parse(oldRaw) : { updateTime: '', sites: [] };

    batchSites = batchSites.map(({ _index, ...site }) => {
        let oldSite = fullData.sites.find(o => o.url === site.url);
        let history = oldSite && oldSite.history ? [...oldSite.history] : [];
        let requestTimes = oldSite && oldSite.requestTimes ? [...oldSite.requestTimes] : [];
        
        history.push(site.isUp ? 1 : 0);
        requestTimes.push(site.requestTime);
        
        if (history.length > 50) history = history.slice(-50);
        if (requestTimes.length > 50) requestTimes = requestTimes.slice(-50);
        
        return { 
            url: site.url,
            name: site.name,
            logo: site.logo,
            status: site.status,
            isUp: site.isUp,
            reason: site.reason,
            history,
            requestTimes: requestTimes.length > 0 ? requestTimes : undefined
        };
    });

    fullData.updateTime = updateTime;
    fullData.sites = batchSites;

    await STATUS.put('status', JSON.stringify(fullData));
}

export default {
    async scheduled(controller, env, ctx) {
        const SITES = getSites(env);
        await refreshAllSiteStatus(env.STATUS, SITES);
        try {
            const purgeRequest = new Request('https://internal.invalid/__internal/cache/purge', { method: 'POST' });
            const response = await ctx.exports.default({ props: { internalCachePurge: true } }).fetch(purgeRequest, { cache: 'no-store' });

            if (!response.ok) {
                console.error('cron: failed to purge status API cache', response.status);
            } else {
                console.log('cron: purged status API cache');
            }
        } catch (error) {
            console.error('cron: failed to purge status API cache', error);
        }

        console.log('cron: refreshed sites status');
    },
    async fetch(request, env, ctx) {
        return handleRequest(request, env, ctx);
    }
}

async function getStatus(env) {
    const raw = await env.STATUS.get('status');

    if (raw && raw !== '{"updateTime":"无数据","sites":[]}') {
        return new Response(raw, {
            headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'public, max-age=0, must-revalidate',
                'Cloudflare-CDN-Cache-Control': 'public, max-age=1860'
            }
        });
    }

    const statusInfo = {
        updateTime: "无数据",
        sites: []
    };

    return new Response(JSON.stringify(statusInfo), {
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'Cloudflare-CDN-Cache-Control': 'no-store'
        }
    });
}
