// Shared mock data for the agent profiles boards. Client names are made up.
(function () {
  const { I, LOGO, sel, row, group } = ST;
  const chip = (name, cls) => '<span class="pf-chip ' + (cls || '') + '">' + name + '</span>';
  const PROFILES = {
    personal: { name: 'Personal', cls: '', dir: '~/.claude', acct: 'you@gmail.com' },
    acme: { name: 'Acme', cls: 'acme', dir: '~/.claude-acme', acct: 'you@acme.dev' },
    nw: { name: 'Northwind', cls: 'nw', dir: '~/.claude-northwind', acct: 'contractor@northwind.io' },
  };
  const pchip = (k) => chip(PROFILES[k].name, PROFILES[k].cls);
  const warnIc = '<span class="ic"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 2.5 20h19L12 3.5z"/><path d="M12 10v4.5M12 17.5v.01"/></svg></span>';
  const warn = (html) => '<div class="pf-warn">' + warnIc + '<span>' + html + '</span></div>';
  window.PF = { chip, pchip, PROFILES, warn, I, LOGO, sel, row, group };
})();
