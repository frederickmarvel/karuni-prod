const SITE='https://karuni.app';

const ROUTES={
 '/':{title:'Karuni AI — One API. Every Model.',description:'Access leading AI models through one unified API with transparent IDR pricing, usage-based billing, and an OpenAI-compatible interface.'},
 '/models':{title:'AI Models and API Pricing — Karuni AI',description:'Compare AI models available through Karuni’s unified API, with transparent input and output pricing for developers.'},
 '/pricing':{title:'AI Model Pricing — Karuni AI',description:'Compare published input and output token rates in IDR and see available credit bonuses.'},
 '/docs':{title:'Karuni AI API Documentation — Quick Start',description:'Connect to Karuni’s OpenAI-compatible API, create an API key, and send your first AI model request.'},
 '/arcade':{title:'Token Runner — Karuni Arcade',description:'Play Token Runner, Karuni’s local-only retro arcade break for developers. No credits, prizes, or network requests.'}
};

const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const json=value=>JSON.stringify(value).replaceAll('<','\\u003c');

export const publicRoutes=Object.keys(ROUTES);
export const privateHtmlRoutes=new Set(['/login','/register','/google-login','/dashboard','/admin','/admin/login']);

export function renderPublicPage(template,path){
 const meta=ROUTES[path];if(!meta)return template;
 const canonical=SITE+(path==='/'?'':path),image=SITE+'/karuni-social-preview.png';
 const structured=[
  {'@context':'https://schema.org','@type':'Organization',name:'Karuni AI',url:SITE,image},
  {'@context':'https://schema.org','@type':'WebSite',name:'Karuni AI',url:SITE,inLanguage:'en'}
 ];
 const head=`<title>${esc(meta.title)}</title>
  <meta name="description" content="${esc(meta.description)}">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="website"><meta property="og:site_name" content="Karuni AI">
  <meta property="og:title" content="${esc(meta.title)}"><meta property="og:description" content="${esc(meta.description)}">
  <meta property="og:url" content="${canonical}"><meta property="og:image" content="${image}">
  <meta property="og:image:width" content="1731"><meta property="og:image:height" content="909"><meta property="og:image:alt" content="Karuni AI — One API. Every Model.">
  <meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(meta.title)}">
  <meta name="twitter:description" content="${esc(meta.description)}"><meta name="twitter:image" content="${image}">
  ${path==='/'?`<script type="application/ld+json">${json(structured)}</script>`:''}`;
 return template.replace(/<title>[\s\S]*?<\/title>\s*<meta name="description"[^>]*>/,head);
}

export function addTrackingAssets(html){
 const tags='<link rel="stylesheet" href="/tracking.css?v=1"><script src="/tracking.js?v=1" defer></script>';
 return html.includes('/tracking.js')?html:html.replace('</head>',tags+'</head>');
}

export function addNoindex(html){
 const tag='<meta name="robots" content="noindex,nofollow,noarchive">';
 return /<head[>\s]/i.test(html)?html.replace(/<head([^>]*)>/i,'<head$1>'+tag):html.replace(/<meta charset=/i,tag+'<meta charset=');
}

export function robots(){return `User-agent: *\nAllow: /\nDisallow: /dashboard\nDisallow: /admin\nDisallow: /login\nDisallow: /register\nDisallow: /google-login\nDisallow: /api/\nDisallow: /v1/\n\nSitemap: ${SITE}/sitemap.xml\n`;}

export function sitemap(){const lastmod=process.env.KARUNI_SEO_LASTMOD||'2026-12-02';return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${publicRoutes.map(path=>`  <url><loc>${SITE}${path==='/'?'':path}</loc><lastmod>${lastmod}</lastmod><changefreq>${path==='/'?'weekly':'monthly'}</changefreq><priority>${path==='/'?'1.0':'0.7'}</priority></url>`).join('\n')}\n</urlset>\n`;}
