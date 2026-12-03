import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseHTML} from 'linkedom';
import {setupVisitorAccess,visitorDeviceInfo} from '../assets/visitor-access.mjs';

test('device summaries distinguish known series from unavailable computer models without inventing hardware',()=>{
 const windows=visitorDeviceInfo({device:'Windows',browser_name:'Chrome',model:''});
 assert.equal(windows.type,'電腦瀏覽模式');assert.match(windows.summary,/Windows.*Chrome/);assert.match(windows.modelText,/無法取得電腦品牌/);assert.match(windows.note,/無法.*區分.*筆電/);
 const iphone=visitorDeviceInfo({device:'iPhone',browser_name:'Safari',model:''});assert.equal(iphone.type,'手機');assert.match(iphone.modelText,/未提供確切世代/);assert.doesNotMatch(iphone.modelText,/iPhone \d+/);
 const ipad=visitorDeviceInfo({device:'iPad'});assert.equal(ipad.type,'平板');
 const android=visitorDeviceInfo({device:'Android 手機',browser_name:'Chrome',model:'SM-S9260'});assert.match(android.summary,/Galaxy S24\+/);assert.equal(android.type,'手機');
 assert.equal(visitorDeviceInfo({}).type,'無法辨識');
});

test('filters recent visits and uses the selected record to block, extend and unblock', async () => {
  const {document, window} = parseHTML('<section id="visitors"></section>');
  const container = document.getElementById('visitors');
  const $ = selector => container.querySelector(selector);
  Object.defineProperty(window.HTMLSelectElement.prototype, 'value', {
    configurable: true,
    get() { return (this.querySelector('option[selected]') || this.querySelector('option'))?.value; },
    set(value) { for (const option of this.options) option.toggleAttribute('selected', option.value === value); },
  });
  Object.defineProperty(window.HTMLElement.prototype, 'open', {configurable: true, get() { return this.hasAttribute('open'); }});
  window.HTMLElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  window.HTMLElement.prototype.close = function () { this.removeAttribute('open'); };
  globalThis.window = window;
  window.confirm = () => true;

  const browser = 'a'.repeat(64);
  const ip = '192.0.2.20';
  const visitors = [
    {browser, ip, last_path: 'os.html', last_at: Date.now(), device:'Android 手機', browser_name:'Chrome', model:'SM-S9260'},
    {browser, ip: '192.0.2.21', last_path: 'algorithms.html', last_at: Date.now() - 1800000},
    {browser: 'a'.repeat(8) + 'b'.repeat(56), ip, last_path: 'batch.html', last_at: Date.now() - 86400000},
  ];
  let blocks = [];
  const historyEvents = [];
  const requests = [];
  const manager = setupVisitorAccess({container, api: async (_endpoint, options) => {
    if(_endpoint==='/api/manage/visitor-activity')return {events:[{kind:'edit',path:'/review',scope:'edit',field:'explanation',question:'q1',value:'解析 <img>',content_allowed:1,event_at:Date.now()}],nextCursor:null};
    if (!options) return {visitors, blocks};
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.action === 'nickname') {
      for (const visit of visitors.filter(visit=>visit.browser === body.target)) visit.nickname = body.nickname;
    }
    if (body.action === 'search') return {visitors:visitors.filter(visit=>visit.browser === browser),hasMore:true};
    if (body.action === 'history') return {events:historyEvents,hasMore:false};
    if (body.action === 'block') blocks = [{...body, expires_at: Date.now() + body.durationHours * 3600000}];
    if (body.action === 'extend') blocks = blocks.map(block => ({...block, expires_at: block.expires_at + body.durationHours * 3600000}));
    if (body.action === 'unblock') {
      historyEvents.push({...blocks[0],action:'unblock',nickname:visitors[0].nickname,event_at:Date.now()});
      blocks = [];
    }
    return {ok: true};
  }});
  const event = (selector, name) => $(selector).dispatchEvent(new window.Event(name, {bubbles: true, cancelable: true}));
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const search = value => {
    $('[data-visitor-search]').value = value;
    event('[data-visitor-search]', 'input');
  };
  const submit = () => event('[data-visitor-dialog] form', 'submit');

  try {
    await manager.show();
    assert.equal($('[data-visitor-view=blocks]').hidden, true);
    assert.equal($('[data-visitor-count]').textContent, '2');
    assert.deepEqual([...container.querySelectorAll('[data-visitor-list] strong code')].map(node => node.textContent), ['AAAAAAAAA','AAAAAAAAB']);
    assert.match($('[data-visitor-list] summary').textContent, /2 個 IP/);
    assert.equal(container.querySelectorAll('[data-visitor-list] > li').length, 2);
    assert.match($('[data-visitor-list] > li').textContent, /Android 手機 · Chrome/);
    assert.match($('[data-visitor-list] > li details').textContent, /設備型號 Galaxy S24\+（SM-S9260）/);
    assert.equal($('[data-visitor-list] > li details').hasAttribute('open'), false);
    search('Galaxy S24+');
    assert.equal(container.querySelectorAll('[data-visitor-list] > li').length, 1);
    search(ip);
    assert.equal(container.querySelectorAll('[data-visitor-list] > li').length, 2);
    search('192.0.2.21');
    assert.equal(container.querySelectorAll('[data-visitor-list] > li').length, 1);
    search('批次查題');
    $('[data-visitor-period]').value = '1';
    event('[data-visitor-period]', 'change');
    assert.equal($('[data-visitor-empty]').hidden, false);
    search('作業系統');
    $('[data-visitor-action=nickname]').click();
    $('[data-nickname]').value = '我的手機 <img>';
    submit();
    await settle();
    assert.deepEqual(requests.pop(), {action:'nickname', target:browser, nickname:'我的手機 <img>'});
    search('我的手機');
    assert.match($('[data-visitor-list] strong').textContent, /我的手機 <img>/);
    assert.equal($('[data-visitor-list] img'), null);
    event('.visitor-filters', 'submit');
    await settle();
    assert.deepEqual(requests.pop(), {action:'search', query:'我的手機', period:1, offset:0});
    assert.match($('[data-visitor-results]').textContent, /30 天紀錄/);
    $('[data-visitor-action=page-archive][data-offset="25"]').click();
    await settle();
    assert.equal(requests.pop().offset, 25);
    $('[data-visitor-action=recent]').click();
    assert.doesNotMatch($('[data-visitor-results]').textContent, /30 天紀錄/);
    $('[data-visitor-action=block]').click();
    assert.equal($('[data-block-kind]').value, 'browser');
    assert.equal($('[data-ip-warning]').hidden, true);
    $('[data-block-kind]').value = 'ip';
    event('[data-block-kind]', 'change');
    assert.equal($('[data-ip-field]').hidden, false);
    assert.equal($('[data-block-ip]').value, '');
    assert.deepEqual([...$('[data-block-ip]').options].map(option => option.value), ['', ip, '192.0.2.21']);
    submit();
    await settle();
    assert.equal(requests.length, 0);
    assert.match($('[data-block-target]').textContent, /AAAAAAAAA/);
    assert.equal($('[data-ip-warning]').hidden, false);
    $('[data-block-kind]').value = 'browser';
    event('[data-block-kind]', 'change');
    $('[data-block-note]').value = '備註 <img>';
    submit();
    await settle();
    assert.deepEqual(requests[0], {action:'block', kind:'browser', target:browser, durationHours:1, note:'備註 <img>'});
    assert.match($('[data-visitor-list]').textContent, /瀏覽器已封鎖/);
    $('[data-visitor-action=tab][data-tab=blocks]').click();
    assert.equal($('[data-visitor-view=visitors]').hidden, true);
    assert.match($('[data-block-list]').textContent, /備註 <img>/);
    assert.equal($('[data-block-list] img'), null);
    $('[data-visitor-action=extend]').click();
    $('[data-block-hours]').value = '24';
    submit();
    await settle();
    assert.deepEqual(requests[1], {action:'extend', kind:'browser', target:browser, durationHours:24});
    $('[data-visitor-action=unblock]').click();
    await settle();
    assert.deepEqual(requests[2], {action:'unblock', kind:'browser', target:browser});
    assert.equal($('[data-block-empty]').hidden, false);
    $('[data-visitor-action=tab][data-tab=history]').click();
    await settle();
    assert.deepEqual(requests[3], {action:'history', offset:0});
    assert.match($('[data-history-list]').textContent, /我的手機 <img>.*已解除/s);
    assert.equal($('[data-history-list] img'), null);
    $('[data-visitor-action=tab][data-tab=visitors]').click();
    $('[data-visitor-action=activity]').click();await settle();
    assert.match($('[data-activity-list]').textContent,/編輯題目.*解析 <img>/s);
    assert.equal($('[data-activity-list] img'),null);
    assert.equal($('[data-activity-more]').hidden,true);
    $('[data-visitor-action=cancel]').click();assert.equal($('[data-visitor-dialog]').open,false);
  } finally {
    manager.clear();
    delete globalThis.window;
  }
});
