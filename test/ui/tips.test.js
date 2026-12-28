import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIP_FOR, MORE_SECTIONS, MORE_ITEMS, moreSections, chipTip, menuItem, demoTimeItems, statTip, placeTip } from '../../src/ui/tips.js';
import { DEMO_TIMES } from '../../src/demo/democlock.js';
import { makeT, hasString } from '../../src/shared/i18n.js';

const base = { hideQuiet: false, hidden: 0, xmas: true, demo: false, arranging: false, arranged: false, loungeAt: 'middle', sportsAt: 'bottom', wide: false, own: {} };

const [zh, en] = ['zh-CN', 'en'].map(makeT);

test('every top-bar switch, in the bar or in the More menu, has a tip with its name, what it does, how it is set now and what a click does', () => {
  assert.deepEqual(Object.keys(TIP_FOR), ['searchToggle'], 'beside More, the bar has only the search');
  const listed = (news) => moreSections(news).map((s) => [s.key && zh(s.key), ...s.items]);
  const groups = [
    ['工作台', 'requirements', 'libraryToggle', 'arrangeToggle', 'photoShot', 'yearReport'],
    ['界面与布局', 'styleToggle', 'detailsToggle', 'officeSize', 'officeParts', 'loungeAt', 'sportsAt', 'floors'],
    ['工位与会话', 'quietToggle', 'deskStay', 'keepStandalone', 'standaloneAt'],
    ['节日装扮', 'xmasToggle', 'newYearToggle', 'springToggle'],
    ['偏好与更多', 'soundToggle', 'demoToggle', 'demoTime', 'langToggle', 'changes'],
  ];
  assert.deepEqual(listed(false), groups, 'everything else is under More, in groups with a name each');
  assert.deepEqual(listed(true), [[null, 'changes'], ...groups.slice(0, 4), groups[4].slice(0, -1)], 'what an update changed is first until it was read');
  for (const { key } of MORE_SECTIONS) assert.ok(hasString('en', key) && en(key) !== zh(key), key);
  assert.deepEqual(MORE_ITEMS, groups.flatMap((g) => g.slice(1)));
  assert.equal(new Set(MORE_ITEMS).size, MORE_ITEMS.length, 'each once');
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    for (const id of [...Object.keys(TIP_FOR), ...MORE_ITEMS]) {
      const tip = chipTip(id, base, t);
      assert.ok(tip, `${lang} ${id}`);
      for (const part of ['title', 'body', 'now', 'click']) {
        assert.equal(typeof tip[part], 'string', `${lang} ${id} ${part}`);
        assert.ok(tip[part].length > 1, `${lang} ${id} ${part}`);
        assert.ok(!/^tip_|^arrange|^hideQuiet$|^library$/.test(tip[part]), `${lang} ${id} ${part} is a missing string: ${tip[part]}`);
      }
    }
  }
  assert.equal(chipTip('nope', base, makeT('en')), null);
});

test('tip strings exist in both Chinese and English', () => {
  const keys = ['arrange', 'arrangeBar', 'arrangeKeys', 'arrangeDone', 'arrangeReset', 'arrangeOn', 'arrangeOff', 'arrangeSelected', 'arrangeMoved', 'arrangeResetDone',
    'tip_hideQuiet', 'tip_now_allShown', 'tip_now_hidden', 'tip_now_hiddenNone', 'tip_click_hideQuiet', 'tip_click_showQuiet',
    'tip_xmas', 'tip_now_on', 'tip_now_off', 'tip_click_off', 'tip_click_on',
    'tip_demo', 'tip_now_live', 'tip_now_demo', 'tip_click_demo', 'tip_click_live',
    'tip_arrange', 'tip_now_autoOrder', 'tip_now_ownOrder', 'tip_now_arranging', 'tip_click_arrange', 'tip_click_arrangeDone'];
  for (const lang of ['zh-CN', 'en']) for (const k of keys) assert.ok(hasString(lang, k), `${lang} ${k}`);
});

test('the tip follows the current state', () => {
  assert.match(chipTip('quietToggle', base, zh).now, /全部显示/);
  assert.match(chipTip('quietToggle', { ...base, hideQuiet: true, hidden: 3 }, zh).now, /已隐藏 3 个/);
  assert.match(chipTip('quietToggle', { ...base, hideQuiet: true, hidden: 0 }, zh).now, /没有要隐藏/);
  assert.match(chipTip('quietToggle', { ...base, hideQuiet: true }, zh).click, /全部显示/);
  assert.match(chipTip('xmasToggle', base, zh).now, /开/);
  assert.match(chipTip('xmasToggle', { ...base, xmas: false }, zh).now, /关/);
  assert.match(chipTip('xmasToggle', base, zh).body, /12 月/);
  assert.match(chipTip('demoToggle', base, zh).now, /真实数据/);
  assert.match(chipTip('demoToggle', base, zh).body, /不影响真实任务/);
  assert.match(chipTip('demoToggle', { ...base, demo: true }, zh).now, /演示数据/);
  assert.match(chipTip('demoToggle', { ...base, demo: true }, zh).click, /切回真实数据/);
  assert.match(chipTip('arrangeToggle', base, zh).body, /位置会记住/);
  assert.match(chipTip('arrangeToggle', base, zh).now, /第一次出现的先后[\s\S]*新出现的排在最后/);
  assert.match(chipTip('arrangeToggle', { ...base, arranged: true }, zh).now, /你排的顺序/);
  assert.match(chipTip('arrangeToggle', { ...base, arranging: true }, zh).click, /完成/);
  assert.match(chipTip('quietToggle', { ...base, hideQuiet: true, hidden: 2 }, en).now, /2 projects hidden/);
  assert.match(chipTip('demoToggle', base, en).body, /not affected/);
});

test('a tip stays inside the window and never covers its switch', () => {
  const cases = [
    // Wide window, switch in the top-right corner.
    { anchor: { x: 1380, y: 12, w: 52, h: 26 }, tip: { w: 280, h: 110 }, view: { w: 1440, h: 900 } },
    // Wide window, switch further left.
    { anchor: { x: 1100, y: 12, w: 120, h: 26 }, tip: { w: 280, h: 110 }, view: { w: 1440, h: 900 } },
    // Cindy sidebar, icon-only switches at the right edge.
    { anchor: { x: 352, y: 8, w: 26, h: 24 }, tip: { w: 280, h: 130 }, view: { w: 385, h: 800 } },
    { anchor: { x: 290, y: 8, w: 26, h: 24 }, tip: { w: 280, h: 130 }, view: { w: 400, h: 800 } },
    // A pane so narrow that the tip fills it.
    { anchor: { x: 250, y: 8, w: 26, h: 24 }, tip: { w: 264, h: 160 }, view: { w: 280, h: 600 } },
    // A switch near the bottom of a short window: the tip goes above.
    { anchor: { x: 600, y: 560, w: 80, h: 26 }, tip: { w: 280, h: 110 }, view: { w: 1200, h: 620 } },
  ];
  for (const c of cases) {
    const p = placeTip(c);
    const where = JSON.stringify(c.anchor) + ' in ' + JSON.stringify(c.view);
    assert.ok(p.x >= 8 && p.x + c.tip.w <= c.view.w - 8 + 1e-9, `x out of the window: ${where} → ${p.x}`);
    assert.ok(p.y >= 0 && p.y + c.tip.h <= c.view.h, `y out of the window: ${where} → ${p.y}`);
    const overlaps = p.x < c.anchor.x + c.anchor.w && c.anchor.x < p.x + c.tip.w && p.y < c.anchor.y + c.anchor.h && c.anchor.y < p.y + c.tip.h;
    assert.ok(!overlaps, `covers the switch: ${where}`);
    // The pointer sits over the switch (within the tip).
    const ax = p.x + p.arrow;
    assert.ok(ax >= c.anchor.x - 1 && ax <= c.anchor.x + c.anchor.w + 1, `pointer misses the switch: ${where}`);
    assert.ok(p.arrow >= 12 && p.arrow <= c.tip.w - 12, `pointer off the tip's edge: ${where}`);
  }
  assert.equal(placeTip(cases[0]).side, 'below');
  assert.equal(placeTip(cases[5]).side, 'above');
});

test('every counter in the top bar has a tip: what the number is, and what a click does where a click does something', () => {
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    for (const key of ['waiting', 'errors', 'busy', 'done', 'teams', 'companions']) {
      const tip = statTip(key, 2, t);
      assert.ok(tip && tip.title && tip.body && tip.now, `${lang} ${key}`);
      for (const part of ['title', 'body', 'now']) assert.ok(!/^tip|^tipb_/.test(tip[part]), `${lang} ${key} ${part}: ${tip[part]}`);
      assert.match(tip.now, /2/);
      if (['waiting', 'errors', 'busy', 'done'].includes(key)) {
        assert.ok(tip.click && !/^tip_/.test(tip.click), `${lang} ${key} click`);
        assert.notEqual(statTip(key, 0, t).click, tip.click, `${lang} ${key}: nobody to jump to`);
      } else assert.equal(tip.click, null, `${lang} ${key} is not clickable`);
    }
    assert.equal(statTip('nope', 1, t), null);
  }
  assert.match(statTip('waiting', 1, zh).click, /依次跳到在等你的人/);
  assert.match(statTip('waiting', 0, zh).click, /不会跳转/);
  assert.match(statTip('teams', 3, zh).now, /3 个/);
  assert.match(statTip('companions', 5, zh).body, /伙伴/);
  for (const k of ['tipb_waiting', 'tipb_errors', 'tipb_busy', 'tipb_done', 'tipb_teams', 'tipb_companions', 'tip_now_people', 'tip_now_teams', 'tip_click_waiting', 'tip_click_errors', 'tip_click_busy', 'tip_click_done', 'tip_click_nobody', 'arrangeSameRow', 'arrangeRowAbove', 'arrangeRowBelow', 'arrangeRowMates']) {
    for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, k), `${lang} ${k}`);
  }
});

test('counter tips in the sidebar (counters on the second row) stay inside the window and off the counter', () => {
  for (const anchor of [{ x: 10, y: 40, w: 96, h: 24 }, { x: 300, y: 40, w: 70, h: 24 }, { x: 360, y: 40, w: 70, h: 24 }]) {
    const c = { anchor, tip: { w: 280, h: 104 }, view: { w: 400, h: 800 } };
    const p = placeTip(c);
    assert.ok(p.x >= 8 && p.x + 280 <= 392, JSON.stringify(anchor));
    assert.ok(p.y >= anchor.y + anchor.h, 'below the counter');
  }
  // A name tip prefers to sit above its name, and drops below when there is no room.
  assert.equal(placeTip({ anchor: { x: 100, y: 300, w: 120, h: 20 }, tip: { w: 160, h: 30 }, view: { w: 800, h: 900 }, prefer: 'above' }).side, 'above');
  assert.equal(placeTip({ anchor: { x: 100, y: 10, w: 120, h: 20 }, tip: { w: 160, h: 30 }, view: { w: 800, h: 900 }, prefer: 'above' }).side, 'below');
});

test('the More menu: each switch says how it is set (on or off, the language); arrange says what a click does; the title holds the tip', () => {
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    const items = MORE_ITEMS.map((id) => menuItem(id, base, t));
    for (const it of items) {
      assert.ok(it && it.label && !/^tip_|^menu_/.test(it.label), `${lang} ${it && it.id} label`);
      assert.ok(['menuitem', 'menuitemcheckbox'].includes(it.role), `${lang} ${it.id} role`);
      const tip = chipTip(it.id, base, t);
      assert.equal(it.title, [tip.body, tip.now, tip.click].join('\n'), `${lang} ${it.id}: the tip, in the title`);
    }
    assert.equal(menuItem('nope', base, t), null);
    assert.equal(menuItem('searchToggle', base, t), null, 'the search stays in the bar');
  }
  const on = (id, s, t) => { const it = menuItem(id, { ...base, ...s }, t); return [it.role, it.checked, it.state]; };
  assert.deepEqual(on('xmasToggle', { xmas: true }, zh), ['menuitemcheckbox', true, '开']);
  assert.deepEqual(on('xmasToggle', { xmas: false }, zh), ['menuitemcheckbox', false, '关']);
  assert.deepEqual(on('demoToggle', { demo: true }, en), ['menuitemcheckbox', true, 'On']);
  // The new layout or the one before it, by its name; whoever picked none has the new one.
  assert.deepEqual([{}, { future: true }, { future: false }].map((s) => on('styleToggle', s, zh)), [['menuitemcheckbox', true, '新版'], ['menuitemcheckbox', true, '新版'], ['menuitemcheckbox', false, '旧版']]);
  assert.deepEqual([on('styleToggle', {}, en)[2], on('styleToggle', { future: false }, en)[2]], ['New', 'Old']);
  assert.deepEqual([true, false].map((future) => [chipTip('styleToggle', { future }, zh).now, chipTip('styleToggle', { future }, zh).click]), [['现在：新版', '点一下：换回旧版'], ['现在：旧版', '点一下：换成新版']]);
  assert.deepEqual(on('langToggle', {}, zh), ['menuitem', null, '中文']);
  assert.deepEqual(on('langToggle', {}, en), ['menuitem', null, 'English']);
  assert.equal(menuItem('arrangeToggle', base, zh).label, '整理布局');
  assert.equal(menuItem('arrangeToggle', { ...base, arranging: true }, zh).label, '完成整理');
  assert.equal(menuItem('arrangeToggle', { ...base, arranging: true }, en).label, 'Finish arranging');
  assert.equal(menuItem('arrangeToggle', base, en).state, '');
  // The group photo is an action: nothing on or off.
  assert.deepEqual(on('photoShot', {}, zh), ['menuitem', null, '']);
  assert.equal(menuItem('photoShot', base, zh).label, '拍合影');
  assert.equal(menuItem('photoShot', base, en).label, 'Group photo');
  assert.match(menuItem('photoShot', base, zh).title, /角上印日期[\s\S]*媒体库[\s\S]*拍一张/);
  // The year in review is an action too, named with its year.
  assert.deepEqual(on('yearReport', { year: 2026 }, zh), ['menuitem', null, '']);
  assert.equal(menuItem('yearReport', { ...base, year: 2026 }, zh).label, '2026 年度报告');
  assert.equal(menuItem('yearReport', { ...base, year: 2026 }, en).label, '2026 in review');
  assert.equal(chipTip('yearReport', { ...base, year: 2025 }, en).title, '2025 in review');
  assert.match(menuItem('yearReport', base, zh).label, /^\d{4} 年度报告$/, 'no year in the state: the one offered today');
  assert.match(menuItem('yearReport', base, zh).title, /像素小报[\s\S]*全体合影[\s\S]*只是翻看[\s\S]*存为图片[\s\S]*翻开小报/);
  assert.match(menuItem('yearReport', base, en).title, /newspaper[\s\S]*group photo[\s\S]*only shows it[\s\S]*Save as image/);
  // The look library counts the looks, the built-in ones too.
  assert.match(chipTip('libraryToggle', { looks: 4 }, zh).now, /4 个形象/);
  assert.equal(chipTip('libraryToggle', { looks: 1 }, en).now, 'Now: 1 look');
  assert.equal(chipTip('libraryToggle', { looks: 3 }, en).now, 'Now: 3 looks');
  assert.deepEqual(on('libraryToggle', { looks: 7 }, zh), ['menuitem', null, '7 个']);
  assert.deepEqual(on('libraryToggle', { looks: 1 }, en), ['menuitem', null, '1 look']);
  assert.equal(menuItem('libraryToggle', base, zh).label, '形象库');
  // Quiet projects: off, on with how many it hides, on with none to hide.
  assert.deepEqual(on('quietToggle', { hideQuiet: false }, zh), ['menuitemcheckbox', false, '关']);
  assert.deepEqual(on('quietToggle', { hideQuiet: true, hidden: 3 }, zh), ['menuitemcheckbox', true, '已隐藏 3 个']);
  assert.deepEqual(on('quietToggle', { hideQuiet: true, hidden: 1 }, en), ['menuitemcheckbox', true, '1 hidden']);
  assert.deepEqual(on('quietToggle', { hideQuiet: true, hidden: 0 }, en), ['menuitemcheckbox', true, 'On']);
  assert.deepEqual(on('soundToggle', { muted: false }, zh), ['menuitemcheckbox', true, '开']);
  assert.deepEqual(on('soundToggle', { muted: true }, en), ['menuitemcheckbox', false, 'Off']);
  for (const k of ['more', 'menu_on', 'menu_off', 'menu_arrangeDone', 'menu_looks', 'menu_looks_one', 'menu_hidden', 'menu_hidden_one', 'tip_library', 'tip_now_looks', 'tip_now_looks_one', 'tip_click_library']) {
    for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, k), `${lang} ${k}`);
  }
});

test('demo time: the item says which moment the clock is set to, and its list checks that moment', () => {
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    const it = menuItem('demoTime', { ...base, demo: true, demoTime: 'nye' }, t);
    assert.equal(it.role, 'menuitem');
    assert.equal(it.state, t('demoTimeShort_nye'));
    assert.match(chipTip('demoTime', { ...base, demoTime: 'nye' }, t).now, new RegExp(t('demoTime_nye').replace(/[()]/g, '.')));
    const list = demoTimeItems(DEMO_TIMES, 'nye', t);
    assert.deepEqual(list.map((x) => x.id), DEMO_TIMES.map((k) => 'time:' + k));
    assert.deepEqual(list.filter((x) => x.checked).map((x) => x.id), ['time:nye']);
    for (const x of list) {
      assert.equal(x.role, 'menuitemradio');
      assert.ok(x.label && !/^demoTime/.test(x.label), `${lang} ${x.id} label`);
    }
    for (const k of DEMO_TIMES) {
      for (const key of ['demoTime_' + k, 'demoTimeShort_' + k]) assert.ok(hasString(lang, key), `${lang} ${key}`);
    }
    // Not set yet: the real time.
    assert.deepEqual(demoTimeItems(DEMO_TIMES, undefined, t).filter((x) => x.checked).map((x) => x.id), ['time:now']);
  }
  assert.equal(menuItem('demoTime', { ...base, demoTime: 'lunch' }, makeT('zh-CN')).state, '午饭');
});
