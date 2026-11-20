/* Review inbox design kit: sample data, agent marks, mini screens, small helpers. */
(function () {
  const AGENTS = {
    claude: { name: 'Claude Code', logo: '../kit/logos/claude-code.svg' },
    codex: { name: 'Codex', logo: '../kit/logos/codex.svg' },
    cursor: { name: 'Cursor', logo: '../kit/logos/cursor.svg' },
    opencode: { name: 'OpenCode', logo: '../kit/logos/opencode.svg' },
  };

  // Each review request, as an agent would send it with `arteffect review request`.
  const ITEMS = [
    {
      id: 'checkout', agent: 'claude', project: 'storefront', title: 'Checkout, shipping step',
      version: 'v4', changed: '3 screens changed since v3', urgency: 'blocking', due: 'Paused until you answer', time: '4m',
      ask: 'Is the shipping step too dense? And which button reads better?',
      thumb: 'checkout',
      questions: [
        { id: 'q1', type: 'choice', text: 'Which primary button?', options: ['Continue to payment', 'Pay $84.00'], pin: { x: 0.70, y: 0.78 } },
        { id: 'q2', type: 'yesno', text: 'Is the shipping step too dense?', pin: { x: 0.30, y: 0.42 } },
        { id: 'q3', type: 'text', text: 'Anything else before I wire it to the API?' },
      ],
    },
    {
      id: 'owner', agent: 'codex', project: 'arteffect', title: 'Agents menu, owner picker',
      version: 'v2', changed: 'Proposes 1 edit to agents.ts', urgency: 'blocking', due: 'Paused until you answer', time: '22m',
      ask: 'Approve the owner picker as a floating dropdown?',
      thumb: 'menu',
      questions: [{ id: 'q1', type: 'proposal', text: 'Swap the inline list for a floating dropdown', diff: ['- <ul class="owners">', '+ <Dropdown anchor="chip" items={owners} />'] }],
    },
    {
      id: 'illus', agent: 'cursor', project: 'mobile', title: 'Onboarding illustrations',
      version: 'v1', changed: '6 variations on one Board', urgency: 'today', due: 'By 5 PM', time: '1h',
      ask: 'Pick your two favorites so I can take them to final.',
      thumb: 'illus',
      questions: [{ id: 'q1', type: 'pick', text: 'Pick up to two', options: ['Orbit', 'Paper', 'Bloom', 'Grid', 'Tide', 'Spark'], max: 2 }],
    },
    {
      id: 'dash', agent: 'claude', project: 'analytics', title: 'Revenue dashboard, Q3',
      version: 'v3', changed: 'New cohort chart', urgency: 'today', due: 'Today', time: '2h',
      ask: 'Are these the right four metrics up top?',
      thumb: 'dash',
      questions: [{ id: 'q1', type: 'yesno', text: 'Right four metrics up top?' }, { id: 'q2', type: 'text', text: 'What would you swap in?' }],
    },
    {
      id: 'readme', agent: 'opencode', project: 'arteffect', title: 'README hero screenshot',
      version: 'v2', changed: 'Retook in dark mode', urgency: 'whenever', due: 'No rush', time: '3h',
      ask: 'FYI. Shout if the crop feels off.',
      thumb: 'readme',
      questions: [{ id: 'q1', type: 'text', text: 'Does the crop work?' }],
    },
    {
      id: 'empty', agent: 'codex', project: 'storefront', title: 'Empty cart state',
      version: 'v1', changed: 'New page', urgency: 'whenever', due: 'No rush', time: 'Yesterday',
      ask: 'Is the tone right, playful but not cute?',
      thumb: 'empty',
      questions: [{ id: 'q1', type: 'yesno', text: 'Tone right?' }],
    },
  ];

  const URGENCY = {
    blocking: { label: 'Waiting on you', cls: 'block', hint: 'The agent paused and will pick up the moment you answer' },
    today: { label: 'Today', cls: 'acc', hint: 'The agent set a deadline' },
    whenever: { label: 'Whenever', cls: '', hint: 'FYI or no deadline' },
  };

  // Mini screens, drawn at 320x200 and scaled to fit.
  const S = {
    checkout: () => `
      <div style="padding:14px 18px;font:600 9px system-ui;display:flex;gap:6px;align-items:center"><span style="width:14px;height:14px;border-radius:4px;background:#1f1f1e"></span>Storefront<span style="margin-left:auto;font-weight:400;color:#8c8c86">Cart · <b style="color:#1f1f1e">Shipping</b> · Payment</span></div>
      <div style="display:flex;gap:14px;padding:0 18px">
        <div style="flex:1.4;display:grid;gap:6px">
          <div style="font:600 11px system-ui">Shipping</div>
          ${[1, 2, 3].map(() => '<div style="height:16px;border-radius:4px;background:#f1f1ef"></div>').join('')}
          <div style="display:flex;gap:6px"><div style="flex:1;height:16px;border-radius:4px;background:#f1f1ef"></div><div style="flex:1;height:16px;border-radius:4px;background:#f1f1ef"></div></div>
          <div style="height:26px;border-radius:5px;border:1px solid #4f5bd5;background:#eef0fd"></div>
          <div style="height:26px;border-radius:5px;border:1px solid #e6e6e3"></div>
        </div>
        <div style="flex:1;border-radius:6px;background:#f7f7f5;padding:8px;display:grid;gap:5px;align-content:start">
          ${[1, 2].map(() => '<div style="display:flex;gap:5px"><span style="width:20px;height:20px;border-radius:4px;background:#e4e4e1"></span><span style="flex:1;height:6px;margin-top:3px;border-radius:3px;background:#e4e4e1"></span></div>').join('')}
          <div style="height:1px;background:#e6e6e3;margin:4px 0"></div>
          <div style="height:18px;border-radius:5px;background:#1f1f1e;margin-top:16px"></div>
        </div>
      </div>`,
    checkoutOld: () => `
      <div style="padding:14px 18px;font:600 9px system-ui;display:flex;gap:6px;align-items:center"><span style="width:14px;height:14px;border-radius:4px;background:#1f1f1e"></span>Storefront<span style="margin-left:auto;font-weight:400;color:#8c8c86">Cart · <b style="color:#1f1f1e">Shipping</b> · Payment</span></div>
      <div style="display:flex;gap:14px;padding:0 18px">
        <div style="flex:1.4;display:grid;gap:4px">
          <div style="font:600 11px system-ui">Shipping details</div>
          ${[1, 2, 3, 4, 5].map(() => '<div style="height:12px;border-radius:3px;background:#f1f1ef"></div>').join('')}
          <div style="display:flex;gap:6px">${[1, 2, 3].map(() => '<div style="flex:1;height:12px;border-radius:3px;background:#f1f1ef"></div>').join('')}</div>
          <div style="height:18px;border-radius:4px;border:1px solid #e6e6e3"></div><div style="height:18px;border-radius:4px;border:1px solid #e6e6e3"></div><div style="height:18px;border-radius:4px;border:1px solid #e6e6e3"></div>
        </div>
        <div style="flex:1;border-radius:6px;background:#f7f7f5;padding:8px;display:grid;gap:5px;align-content:start">
          ${[1, 2, 3].map(() => '<div style="display:flex;gap:5px"><span style="width:20px;height:20px;border-radius:4px;background:#e4e4e1"></span><span style="flex:1;height:6px;margin-top:3px;border-radius:3px;background:#e4e4e1"></span></div>').join('')}
          <div style="height:18px;border-radius:5px;background:#5c5c58;margin-top:10px"></div>
        </div>
      </div>`,
    menu: () => `
      <div style="position:absolute;inset:0;background:#efefed"></div>
      <div style="position:absolute;left:16px;top:14px;right:16px;height:24px;border-radius:7px;background:#fff;box-shadow:0 0 0 .5px rgb(0 0 0/10%)"></div>
      <div style="position:absolute;right:30px;top:20px;display:flex;gap:-4px">${['#D97757', '#111', '#5b5bd6'].map((c) => `<span style="width:12px;height:12px;border-radius:4px;background:${c};margin-left:-3px;box-shadow:0 0 0 1.5px #fff"></span>`).join('')}</div>
      <div style="position:absolute;right:20px;top:44px;width:150px;border-radius:9px;background:#fff;box-shadow:0 0 0 .5px rgb(0 0 0/8%),0 8px 24px rgb(0 0 0/14%);padding:6px;display:grid;gap:3px">
        ${['Claude Code', 'Codex', 'OpenCode'].map((n, i) => `<div style="display:flex;gap:6px;align-items:center;height:20px;padding:0 6px;border-radius:5px;font:500 8px system-ui;${i === 1 ? 'background:#eef0fd;color:#4f5bd5' : 'color:#5c5c58'}"><span style="width:9px;height:9px;border-radius:3px;background:${['#D97757', '#111', '#5b5bd6'][i]}"></span>${n}${i === 1 ? '<span style="margin-left:auto">Owner</span>' : ''}</div>`).join('')}
      </div>`,
    illus: () => `
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:14px">
        ${['#4f5bd5', '#D97757', '#1f9d55', '#c2410c', '#0e7490', '#a21caf'].map((c, i) => `<div style="height:78px;border-radius:8px;background:color-mix(in srgb, ${c} 10%, #fff);display:grid;place-items:center"><div style="width:${30 + (i % 3) * 6}px;height:${30 + (i % 3) * 6}px;border-radius:${['50%', '8px', '50% 50% 8px 50%', '4px', '50% 0', '30%'][i]};background:${c};opacity:.85"></div></div>`).join('')}
      </div>`,
    dash: () => `
      <div style="padding:12px 14px;display:grid;grid-template-columns:repeat(4,1fr);gap:7px">
        ${['$1.2M', '8.4%', '412', '96'].map((v) => `<div style="border-radius:6px;background:#f7f7f5;padding:6px 7px"><div style="height:4px;width:30px;border-radius:2px;background:#e4e4e1"></div><div style="font:600 12px system-ui;margin-top:5px">${v}</div></div>`).join('')}
      </div>
      <svg viewBox="0 0 300 100" style="width:292px;height:100px;margin:0 14px"><path d="M0 80 C40 70 60 76 90 58 S150 40 180 46 240 18 300 22" fill="none" stroke="#4f5bd5" stroke-width="2.5"/><path d="M0 80 C40 70 60 76 90 58 S150 40 180 46 240 18 300 22 V100 H0Z" fill="#4f5bd5" opacity=".08"/><path d="M0 90 C60 86 120 80 180 74 S260 60 300 62" fill="none" stroke="#b9b9b4" stroke-width="1.5" stroke-dasharray="3 3"/></svg>`,
    readme: () => `
      <div style="position:absolute;inset:0;background:#141413"></div>
      <div style="position:absolute;left:24px;top:22px;right:24px;bottom:0;border-radius:10px 10px 0 0;background:#1c1c1b;box-shadow:0 0 0 .5px rgb(255 255 255/10%)">
        <div style="display:flex;gap:4px;padding:8px">${[1, 2, 3].map(() => '<span style="width:6px;height:6px;border-radius:50%;background:#3b3b39"></span>').join('')}</div>
        <div style="display:flex;gap:10px;padding:4px 10px"><div style="width:60px;display:grid;gap:5px">${[1, 2, 3, 4].map(() => '<div style="height:6px;border-radius:3px;background:#2c2c2a"></div>').join('')}</div>
        <div style="flex:1;height:120px;border-radius:6px;background:#232322;display:grid;place-items:center"><div style="width:70%;height:60%;border-radius:4px;background:linear-gradient(135deg,#8d96f0,#3fbf75);opacity:.6"></div></div></div>
      </div>`,
    empty: () => `
      <div style="display:grid;place-items:center;height:200px;text-align:center;font:600 11px system-ui">
        <div><div style="width:46px;height:38px;margin:0 auto 10px;border:2.5px solid #1f1f1e;border-top:0;border-radius:0 0 10px 10px;position:relative"><span style="position:absolute;left:-10px;top:-6px;width:12px;height:2.5px;background:#1f1f1e"></span></div>Your cart is taking a nap<div style="font-weight:400;color:#8c8c86;margin-top:4px">Wake it up with something nice.</div><div style="display:inline-block;margin-top:10px;padding:5px 10px;border-radius:5px;background:#1f1f1e;color:#fff;font-size:9px">Browse new arrivals</div></div>
      </div>`,
  };

  function thumb(kind, w, h) {
    const s = Math.min(w / 320, h / 200);
    return `<div class="th" style="width:${w}px;height:${h}px"><div class="s" style="transform:scale(${s});left:${(w - 320 * s) / 2}px;top:${(h - 200 * s) / 2}px">${S[kind]()}</div></div>`;
  }
  function screen(kind) { return S[kind](); }
  function av(agent, size) {
    const a = AGENTS[agent];
    return `<span class="av ${size || ''}" title="${a.name}"><img src="${a.logo}" alt=""></span>`;
  }
  function chip(urgency) {
    const u = URGENCY[urgency];
    return `<span class="chip ${u.cls}">${urgency === 'blocking' ? '<span class="d"></span>' : ''}${u.label}</span>`;
  }

  let toastTimer;
  function toast(root, html, undo) {
    let t = root.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; root.appendChild(t); }
    t.innerHTML = html + (undo ? '<button type="button">Undo <span style="opacity:.6;margin-left:4px">⌘Z</span></button>' : '');
    if (undo) t.querySelector('button').onclick = () => { undo(); t.classList.remove('show'); };
    requestAnimationFrame(() => t.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
  }

  const ICON = {
    inbox: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M2 9.5 3.6 3.4a1 1 0 0 1 1-.9h6.8a1 1 0 0 1 1 .9L14 9.5V12a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12z"/><path d="M2 9.5h3.2l.8 1.5h4l.8-1.5H14"/></svg>',
    grid: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2"/><rect x="9" y="9" width="4.5" height="4.5" rx="1.2"/></svg>',
    clock: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="8" cy="8" r="5.6"/><path d="M8 5v3.2l2 1.3"/></svg>',
    check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-7"/></svg>',
    edit: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 3 13 5.5 6 12.5H3.5V10z"/></svg>',
    reply: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12.5V11a5 5 0 0 1 5-5h5M10 3l3 3-3 3"/></svg>',
    bell: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M4 11V7.2a4 4 0 0 1 8 0V11l1 1.3H3zM6.6 13.6a1.5 1.5 0 0 0 2.8 0"/></svg>',
    done: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.6"/><path d="m5.6 8.2 1.7 1.7 3.2-3.6"/></svg>',
    play: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5 3.5v9l7.5-4.5z"/></svg>',
    arrow: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"/></svg>',
    x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg>',
    folder: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.3 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/></svg>',
  };

  function lights() { return '<div class="lights"><i></i><i></i><i></i></div>'; }

  window.K = { AGENTS, ITEMS, URGENCY, thumb, screen, av, chip, toast, ICON, lights };
})();
