import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as appearance from '../lib/appearance.ts';

const code = ts.transpileModule(readFileSync(new URL('../components/AppearanceProvider.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

// Drive the real provider with controllable auth notifications and request completion.
function fixture(refresh = async () => {}) {
  let cursor, session, init, refreshes = 0;
  const hooks = [], requests = [];
  const react = {
    createContext: () => ({ Provider: 'context' }),
    useRef(current) { return hooks[cursor++] ??= { current }; },
    useState(value) {
      const i = cursor++;
      if (!(i in hooks)) hooks[i] = value;
      return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }];
    },
    useEffect(effect, deps) { if (!deps.length) init = effect; },
  };
  const auth = {
    getUser: async () => ({ data: { user: null } }),
    onAuthStateChange(callback) { session = callback; return { data: { subscription: { unsubscribe() {} } } }; },
    async refreshSession() { refreshes++; await refresh(); },
  };
  const modules = { react, 'react/jsx-runtime': { jsx: (_, props) => props }, '@/lib/appearance': appearance, '@/lib/supabase': { supabase: { auth } } };
  const context = {
    exports: {}, require: id => modules[id],
    fetch(url, options) {
      assert.equal(url, '/api/profile/appearance');
      return new Promise(resolve => requests.push((ok = true) => resolve({
        ok, headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ok ? JSON.parse(options.body) : { error: 'Save failed' },
      })));
    },
  };
  vm.runInNewContext(code, context);
  function render() { cursor = 0; return context.exports.AppearanceProvider({}).value; }
  function notify(id, choice, event = 'SIGNED_IN') {
    session(id ? event : 'SIGNED_OUT', id ? { user: { id, user_metadata: { socrates_appearance: choice } } } : null);
  }
  render();
  init();
  notify('a', 'navy');
  return { render, notify, requests, refreshes: () => refreshes };
}

for (const success of [true, false]) test('account switch isolates delayed save, success=' + success, async () => {
  const { render, notify, requests, refreshes } = fixture();
  const old = render().save('light');
  notify('b', 'midnight');
  assert.equal(render().choice, 'midnight');
  assert.equal(render().saving, false);
  const next = render().save('system');
  requests[0](success);
  await old;
  assert.equal(render().choice, 'midnight');
  assert.equal(render().error, '');
  assert.equal(render().saving, true);
  assert.equal(refreshes(), 0);
  await render().save('light');
  assert.equal(requests.length, 2);
  requests[1]();
  await next;
  assert.equal(render().choice, 'system');
  assert.equal(refreshes(), 1);
});

test('sign-out resets state even when the same account immediately signs in again', async () => {
  const { render, notify, requests, refreshes } = fixture();
  const old = render().save('midnight');
  notify(null);
  assert.equal(render().choice, 'light');
  assert.equal(render().saving, false);
  await render().save('navy');
  assert.equal(requests.length, 1);
  notify('a', 'system');
  requests[0]();
  await old;
  assert.equal(render().choice, 'system');
  assert.equal(refreshes(), 0);
});

test('refresh preserves the in-flight save and a failed retry preserves the saved choice', async () => {
  const { render, notify, requests } = fixture();
  const pending = render().save('midnight');
  notify('a', 'navy', 'TOKEN_REFRESHED');
  assert.equal(render().saving, true);
  requests[0]();
  await pending;
  assert.equal(render().choice, 'midnight');
  const retry = render().save('system');
  requests[1](false);
  await retry;
  assert.equal(render().choice, 'midnight');
  assert.equal(render().error, 'Save failed');
  assert.equal(render().saving, false);
  notify('a', 'light', 'TOKEN_REFRESHED');
  assert.equal(render().choice, 'light');
});

test('a late refresh error cannot interrupt the incoming account save', async () => {
  let rejectRefresh;
  let started;
  const refreshing = new Promise(resolve => { started = resolve; });
  const { render, notify, requests } = fixture(() => new Promise((resolve, reject) => {
    if (rejectRefresh) return resolve();
    rejectRefresh = reject;
    started();
  }));
  const first = render().save('light');
  requests[0]();
  await refreshing;
  notify('b', 'midnight');
  const second = render().save('system');
  rejectRefresh(new Error('Expired session'));
  await first;
  assert.equal(render().error, '');
  assert.equal(render().choice, 'midnight');
  assert.equal(render().saving, true);
  requests[1]();
  await second;
  assert.equal(render().choice, 'system');
  assert.equal(render().saving, false);
});

test('combined profile saves isolate previews across refresh, account change and sign-out', () => {
  const { render, notify, requests } = fixture();
  const next = { theme: 'astro', appearance: 'midnight' };
  render().preview(next);
  assert.equal(render().dirty, true);
  assert.equal(requests.length, 0);
  notify('a', 'navy', 'TOKEN_REFRESHED');
  assert.equal(render().preference, next);
  const first = render();
  assert.equal(first.begin(), true);
  assert.equal(first.begin(), false);
  notify('b', 'system');
  assert.equal(render().preference.theme, 'official');
  assert.equal(render().dirty, false);
  assert.equal(render().begin(), true);
  first.finish(next);
  first.preview(next);
  assert.equal(render().saving, true);
  assert.equal(render().preference.appearance, 'system');
  notify(null);
  assert.equal(render().saving, false);
  assert.equal(render().begin(), false);
  assert.equal(render().preference.appearance, 'light');
});

test('failed profile saves retain preview, discard restores only the confirmed value', () => {
  const { render } = fixture();
  const next = { theme: 'coastal', appearance: 'system' };
  render().preview(next);
  assert.ok(render().begin());
  render().finish();
  assert.equal(render().dirty, true);
  assert.equal(render().preference, next);
  render().preview(null);
  assert.equal(render().preference.appearance, 'navy');
  render().preview(next);
  assert.ok(render().begin());
  render().finish(next);
  render().preview({ theme: 'simple', appearance: 'light' });
  render().preview(null);
  assert.equal(render().preference, next);
  assert.equal(render().dirty, false);
});
