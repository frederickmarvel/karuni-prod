export function quote({amount, bonusIdr}) {
  const total = amount + bonusIdr;
  return {amount, bonus: bonusIdr, total, factor: amount / total};
}

export async function publicData(path) {
  const response = await fetch('/api/public/' + path, {cache: 'no-store', signal: AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error('Public data unavailable');
  return response.json();
}

export function watchCampaigns(page, render) {
  let timer, revision = 0;
  async function refresh() {
    const current = ++revision;
    clearTimeout(timer);
    const campaigns = await publicData('promotions?page=' + page).catch(() => []);
    if (current !== revision) return;
    const now = Date.now();
    const active = (Array.isArray(campaigns) ? campaigns : []).filter(c => !c.ends || Date.parse(c.ends) > now);
    render(active);
    const expiry = Math.min(...active.filter(c => c.ends).map(c => Date.parse(c.ends)));
    timer = setTimeout(refresh, Math.min(60000, Math.max(0, expiry - now)));
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  refresh();
}

export function animateOffer({host, button, tiers, render}) {
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0;
  const state = () => {
    host.classList.toggle('kp-paused', paused || document.hidden);
    button.textContent = paused ? 'Play animation' : 'Pause animation';
    button.setAttribute('aria-pressed', String(paused));
  };
  button.onclick = () => { paused = !paused; state(); };
  const tick = () => {
    const entries = tiers();
    if (entries.length) render(entries[frame++ % entries.length]);
  };
  document.addEventListener('visibilitychange', state);
  state();
  const timer = setInterval(() => {
    if (!paused && !document.hidden && host.isConnected) tick();
  }, 2400);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', state);
  };
}
