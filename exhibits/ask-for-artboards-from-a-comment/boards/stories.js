/* The scripts each artboard plays. One story per state, all built from the same pieces. */
(function () {
  const { AGENTS, pair, source, card, wire, grid } = window.AAB;
  const nm = (k) => AGENTS[k].name;
  const over = (b) => ({ x: b.o.x + b.o.w * 0.4, y: b.o.y + b.o.h * 0.56 });
  /* below the open popover, so the pill never covers the thread */
  const under = (cv, pin) => ({ x: pin.x + 4 / cv.cam.z, y: pin.y + 92 / cv.cam.z });
  const near = (b, dx, dy) => ({ x: b.o.x + b.o.w * dx, y: b.o.y + b.o.h * dy });

  /* ---- the whole flow, for the hero board -------------------------------- */
  async function hero(cv, o = {}) {
    const A = o.agent || 'claude-code';
    const src = cv.board({ id: 'src', name: 'Pricing card', x: 0, y: 0, w: 360, h: 440, html: source(), state: 'ready', pop: false });
    cv.board({ id: 'checkout', name: 'Checkout', x: 424, y: 0, w: 360, h: 440, html: wire('#4f5bd5'), state: 'ready', pop: false });
    await cv.fit({ x: -40, y: -40, w: 1120, h: 1100 }, 0);
    await cv.phase('Comment');
    const me = cv.person(); me.mode('comment'); me.jump(1000, 860);
    await cv.wait(600);
    await me.move(250, 330); src.el.classList.add('hov');
    await cv.wait(700); src.el.classList.remove('hov');
    const ghost = cv.ghost(); Object.assign(ghost.style, { left: '0px', top: '504px', width: '360px', height: '440px' });
    ghost.querySelector('span').textContent = 'Comment to make something here';
    await me.move(170, 600); ghost.classList.add('on');
    await cv.wait(900);
    await me.click(); ghost.classList.remove('on');
    const pin = cv.pin(170, 600, 1);
    await cv.wait(160);
    pin.compose({ near: 'Pricing card' });
    await me.move(250, 740, 600);
    await cv.wait(300);
    await pin.type(o.ask || 'Build 5 artboards with 10 variations of this');
    await cv.wait(350);
    await pin.send();
    me.hide(true);

    await cv.phase('Queued');
    pin.progress('waiting', 'Waiting for an agent');
    await cv.wait(1600);

    await cv.phase('Planning');
    const ag = cv.agent(A);
    pin.progress('working', nm(A) + ' is planning', true);
    await ag.enter(under(cv, pin).x, under(cv, pin).y, 'Planning');
    await cv.wait(1300);
    pin.say(A, 'Planning 10 variations across 5 artboards, two per board, below Pricing card.');
    await cv.wait(700);

    const frames = grid(5, 0, 700, 560, 360);
    const boards = frames.map((f, i) => cv.board({ id: 'v' + i, name: 'Variations ' + (i * 2 + 1) + '–' + (i * 2 + 2), owner: A, state: 'plan', ...f }));
    pin.close();
    await cv.fit({ x: -40, y: -60, w: 1900, h: 1560 }, 900);
    await cv.phase('Drafting');
    boards.forEach((b, i) => b.set('ph', { stagger: i * 60, seed: i }));
    ag.say('Drafting 5 artboards');
    await ag.move(over(boards[0]).x, over(boards[0]).y);
    await cv.wait(1200);

    const order = [0, 2, 1, 3, 4];
    for (let k = 0; k < order.length; k++) {
      const b = boards[order[k]];
      if (k) { await ag.move(near(b, 0.35, 0.4).x, near(b, 0.35, 0.4).y); await cv.wait(700); await ag.move(over(b).x, over(b).y, 520); await cv.wait(600); }
      await ag.tap();
      b.set('ready', { html: pair(order[k]) });
      if (k < order.length - 1) ag.say((k + 1) + ' of 5 ready');
      if (k === 0) await cv.phase('Partial');
      await cv.wait(500);
    }
    await cv.phase('Done');
    ag.say('Done');
    pin.status('addressed');
    await cv.wait(900);
    await ag.leave();
    const t = cv.toast('<span class="av ag sm">' + AAB.logo(A) + '</span><span>5 new artboards</span><button class="ib">Show</button><button class="ib">Undo</button>');
    await cv.wait(3400);
    t.out();
  }
  hero.phases = ['Comment', 'Queued', 'Planning', 'Drafting', 'Partial', 'Done'];

  /* ---- a smaller scene the state boards share ----------------------------- */
  const BOUNDS = { x: -40, y: -50, w: 1700, h: 880 };
  function scene(cv, n = 4, A = 'claude-code', opts = {}) {
    cv.board({ id: 'src', name: 'Pricing card', x: 0, y: 0, w: 360, h: 440, html: source(), state: 'ready', pop: false });
    cv.fit(BOUNDS, 0);
    const pin = cv.pin(150, 540, 1);
    const frames = grid(n, 424, 0, 560, 360, 2, 48);
    const mk = () => frames.map((f, i) => cv.board({ id: 'v' + i, name: 'Variations ' + (i * 2 + 1) + '–' + (i * 2 + 2), owner: A, ...f }));
    return { pin, frames, mk };
  }
  const ASK = 'Build 4 artboards with 8 variations of this';

  async function queued(cv) {
    const { pin } = scene(cv);
    pin.say('person', ASK);
    pin.progress('waiting', 'Waiting for an agent');
    await cv.wait(3200);
    pin.progress('waiting', 'Claude Code will start after its current task');
    await cv.wait(3200);
    const ag = cv.agent('claude-code');
    pin.progress('working', 'Claude Code is planning', true);
    await ag.enter(under(cv, pin).x, under(cv, pin).y, 'Planning');
    await cv.wait(2400);
  }

  async function working(cv) {
    const { pin, mk } = scene(cv);
    const bs = mk(); bs.forEach((b, i) => b.set('ph', { stagger: i * 60, seed: i }));
    const ag = cv.agent('claude-code'); ag.jump(over(bs[0]).x, over(bs[0]).y); ag.say('Drafting 4 artboards', true); ag.el.classList.remove('gone');
    for (let r = 0; r < 2; r++) for (const i of [1, 3, 2, 0]) { await ag.move(over(bs[i]).x, over(bs[i]).y); await cv.wait(1100); }
  }

  async function partial(cv) {
    const { mk } = scene(cv);
    const bs = mk(); bs.forEach((b, i) => b.set('ph', { stagger: i * 60, seed: i }));
    const ag = cv.agent('claude-code'); ag.jump(over(bs[0]).x, over(bs[0]).y); ag.say('Drafting 4 artboards', true); ag.el.classList.remove('gone');
    await cv.wait(1400);
    await ag.tap(); bs[0].set('ready', { html: pair(0) }); ag.say('1 of 4 ready');
    await cv.wait(500); await ag.move(over(bs[1]).x, over(bs[1]).y); await cv.wait(1500);
    await ag.tap(); bs[1].set('ready', { html: pair(1) }); ag.say('2 of 4 ready');
    await cv.wait(600); await ag.move(over(bs[3]).x, over(bs[3]).y);
    await cv.wait(3600);
  }

  async function done(cv) {
    const { pin, mk } = scene(cv);
    const bs = mk();
    bs.forEach((b, i) => (i < 3 ? b.set('ready', { html: pair(i), pop: false }) : b.set('ph', { seed: i })));
    const ag = cv.agent('claude-code'); ag.jump(over(bs[3]).x, over(bs[3]).y); ag.say('3 of 4 ready', true); ag.el.classList.remove('gone');
    await cv.wait(1600);
    await ag.tap(); bs[3].set('ready', { html: pair(3) }); ag.say('Done');
    pin.status('addressed');
    await cv.wait(900); await ag.leave();
    pin.say('person', ASK);
    pin.say('claude-code', 'Added 4 artboards next to Pricing card: 8 variations, two per board.');
    const t = cv.toast('<span class="av ag sm">' + AAB.logo('claude-code') + '</span><span>4 new artboards</span><button class="ib">Show</button><button class="ib">Undo</button>');
    await cv.wait(4200); t.out();
  }

  async function failed(cv) {
    const { pin, mk } = scene(cv);
    const bs = mk(); bs.forEach((b, i) => (i < 2 ? b.set('ready', { html: pair(i), pop: false }) : b.set('ph', { seed: i })));
    const ag = cv.agent('claude-code'); ag.jump(over(bs[2]).x, over(bs[2]).y); ag.say('2 of 4 ready', true); ag.el.classList.remove('gone');
    await cv.wait(1500);
    await ag.tap(); bs[2].set('failed', { why: 'The font file it needs is missing.' }); ag.say('1 couldn’t be drafted');
    await cv.wait(900); await ag.move(over(bs[3]).x, over(bs[3]).y); await cv.wait(1400);
    await ag.tap(); bs[3].set('ready', { html: pair(3) }); ag.say('Done, 1 failed');
    await cv.wait(900); await ag.leave();
    pin.say('claude-code', '3 of 4 are ready. Variations 5–6 failed: the font file it needs is missing. Retry it from the frame.');
    await cv.wait(1800); pin.close();
    const me = cv.person(); me.jump(900, 900);
    await me.move(bs[2].o.x + 236, bs[2].o.y + 222);
    await cv.wait(300); await me.click();
    bs[2].set('ph', { seed: 2 }); bs[2].tag('');
    me.hide(true);
    await ag.enter(over(bs[2]).x, over(bs[2]).y, 'Retrying Variations 5–6');
    await cv.wait(1800); await ag.tap(); bs[2].set('ready', { html: pair(2) }); ag.say('Done');
    pin.status('addressed');
    await cv.wait(900); await ag.leave(); await cv.wait(1200);
  }

  async function cancelled(cv) {
    const { pin, mk } = scene(cv);
    const bs = mk(); bs.forEach((b, i) => (i < 1 ? b.set('ready', { html: pair(i), pop: false }) : b.set('ph', { seed: i })));
    const ag = cv.agent('claude-code'); ag.jump(over(bs[1]).x, over(bs[1]).y); ag.say('1 of 4 ready', true); ag.el.classList.remove('gone');
    await cv.wait(1200); await ag.tap(); bs[1].set('ready', { html: pair(1) }); ag.say('2 of 4 ready');
    await cv.wait(500); await ag.move(over(bs[2]).x, over(bs[2]).y);
    const me = cv.person(); me.jump(1500, 900);
    await me.move(ag.x + 90, ag.y + 40);
    ag.hover(true); await cv.wait(700);
    await me.move(ag.x + 216, ag.y + 46, 380);
    await cv.wait(250); await me.click();
    ag.hover(false); ag.say('Stopped');
    bs[2].gone(); await cv.wait(60); bs[3].gone();
    pin.status('cancel');
    await cv.wait(700); await ag.leave(); me.hide(true);
    pin.say('person', ASK);
    pin.progress('stop', 'Stopped. Kept 2 of 4 artboards.');
    const t = cv.toast('<span>Stopped Claude Code. Kept 2 of 4.</span><button class="ib">Undo</button>');
    await cv.wait(3600); t.out();
  }

  async function multi(cv) {
    cv.board({ id: 'src', name: 'Pricing card', x: 0, y: 0, w: 360, h: 440, html: source(), state: 'ready', pop: false });
    cv.fit({ x: -40, y: -60, w: 1700, h: 1300 }, 0);
    const p1 = cv.pin(400, 220, 1), p2 = cv.pin(40, 540, 2);
    const A = cv.agent('claude-code'), B = cv.agent('codex');
    const fa = [{ x: 480, y: 0, w: 560, h: 360 }, { x: 1088, y: 0, w: 560, h: 360 }];
    const fb = [{ x: 0, y: 600, w: 360, h: 440 }, { x: 408, y: 600, w: 360, h: 440 }, { x: 816, y: 600, w: 360, h: 440 }];
    const run = async (ag, pin, fr, kind, delay) => {
      await cv.wait(delay);
      await ag.enter(pin.x + 16, pin.y + 6, 'Planning');
      await cv.wait(1100);
      const bs = fr.map((f, i) => cv.board({ id: ag.key + i, name: kind === 'pair' ? 'Variations ' + (i * 2 + 1) + '–' + (i * 2 + 2) : 'Dark ' + (i + 1), owner: ag.key, state: 'plan', ...f }));
      await cv.wait(300);
      bs.forEach((b, i) => b.set('ph', { stagger: i * 60, seed: i + (kind === 'pair' ? 0 : 3) }));
      ag.say('Drafting ' + bs.length + ' artboards');
      for (let i = 0; i < bs.length; i++) {
        await ag.move(over(bs[i]).x, over(bs[i]).y); await cv.wait(1300 + i * 200);
        await ag.tap(); bs[i].set('ready', { html: kind === 'pair' ? pair(i) : card(i * 3 + 2, 60, 70) });
        ag.say(i + 1 < bs.length ? (i + 1) + ' of ' + bs.length + ' ready' : 'Done');
      }
      pin.status('addressed');
      await cv.wait(700); await ag.leave();
    };
    await Promise.all([run(A, p1, fa, 'pair', 0), run(B, p2, fb, 'single', 900)]);
    await cv.wait(600);
  }

  async function resize(cv) {
    const { mk } = scene(cv);
    const bs = mk(); bs.forEach((b, i) => b.set('ph', { stagger: i * 60, seed: i }));
    const ag = cv.agent('claude-code'); ag.jump(over(bs[0]).x, over(bs[0]).y); ag.say('Drafting 4 artboards', true); ag.el.classList.remove('gone');
    await cv.wait(1600);
    ag.say('Switching to phone size');
    await cv.wait(500);
    const phone = (i, w = 300) => ({ x: 424 + i * 348, y: 0, w, h: 600 });
    bs.forEach((b, i) => setTimeout(() => { b.place(phone(i)); b.rename('Variation ' + (i + 1)); }, i * 40));
    await cv.wait(600);
    await ag.move(over(bs[0]).x, over(bs[0]).y);
    await cv.wait(900); await ag.tap(); bs[0].set('ready', { html: card(0, 30, 150) }); ag.say('1 of 4 ready');
    await ag.move(over(bs[2]).x, over(bs[2]).y);
    // the person makes one wider; neighbours keep the gap
    const me = cv.person(); me.jump(1500, 900);
    const b = bs[1];
    await me.move(b.o.x + 150, b.o.y + 300); b.el.classList.add('sel');
    const h = document.createElement('i'); h.className = 'hnd'; b.el.append(h);
    await cv.wait(300);
    await me.move(b.o.x + b.o.w, b.o.y + b.o.h, 500);
    await me.click();
    b.place({ w: 520 }); bs[2].place({ x: 424 + 348 + 568 }); bs[3].place({ x: 424 + 348 + 568 + 348 });
    await me.move(b.o.x + 520, b.o.y + b.o.h, 440);
    await cv.wait(200);
    ag.say('Got it, 520 × 600');
    await cv.wait(600); b.el.classList.remove('sel'); h.remove(); me.hide(true);
    await ag.move(over(b).x, over(b).y);
    await cv.wait(1200); await ag.tap(); b.set('ready', { html: card(1, 30, 150) + card(2, 270, 150, { scale: 0.92 }) }); ag.say('2 of 4 ready');
    await cv.wait(2400);
  }

  async function stalled(cv) {
    const { pin, mk } = scene(cv);
    const bs = mk(); bs.forEach((b, i) => (i < 1 ? b.set('ready', { html: pair(i), pop: false }) : b.set('ph', { seed: i })));
    const ag = cv.agent('claude-code'); ag.jump(over(bs[1]).x, over(bs[1]).y); ag.say('1 of 4 ready', true); ag.el.classList.remove('gone');
    await cv.wait(2000);
    ag.idle(true); bs.forEach((b) => b.stall(true));
    ag.say('No word for 2 min');
    pin.say('person', ASK);
    pin.progress('waiting', 'Claude Code hasn’t checked in for 2 min', true);
    await cv.wait(4200);
    ag.idle(false); bs.forEach((b) => b.stall(false)); ag.say('1 of 4 ready');
    pin.progress('working', 'Claude Code is drafting 4 artboards', true);
    await cv.wait(1200); pin.close();
    await ag.move(over(bs[1]).x, over(bs[1]).y); await cv.wait(900);
    await ag.tap(); bs[1].set('ready', { html: pair(1) }); ag.say('2 of 4 ready');
    await cv.wait(1800);
  }

  window.STORIES = { hero, queued, working, partial, done, failed, cancelled, multi, resize, stalled };
})();
