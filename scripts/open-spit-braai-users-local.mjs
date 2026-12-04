// Open current Spit Braai accounts, never the old hard-coded demo roster.
// node scripts/open-spit-braai-users-local.mjs --base http://localhost:3002
// Add --list to inspect the roster without signing in or opening windows.
// Add --order-test for admin, test client, driver, waiter, and kitchen/cleaning.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const baseIndex = args.indexOf('--base');
const base = new URL(baseIndex < 0 ? 'http://localhost:3002' : args[baseIndex + 1]);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) throw new Error('This launcher only supports localhost.');
const slug = 'spit-braai-delivery';
const env = { ...process.env };
for (const line of readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
}
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anonKey || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Missing Supabase configuration.');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, options);
const fields = 'id,email,full_name,role,active_role,is_active,deleted_at';
async function rows(makeQuery) {
  const all = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await makeQuery().range(offset, offset + 499);
    if (error) throw error;
    all.push(...data);
    if (data.length < 500) return all;
  }
}
const { data: company, error: companyError } = await admin.from('companies').select('id,slug,is_active,deleted_at').eq('slug', slug).single();
if (companyError) throw companyError;
if (company.is_active === false || company.deleted_at) throw new Error('Company is inactive.');
const [profiles, memberships] = await Promise.all([
  rows(() => admin.from('profiles').select(fields).eq('company_id', company.id).order('id')),
  rows(() => admin.from('clients').select('id,user_id').eq('company_id', company.id).is('deleted_at', null).not('user_id', 'is', null).order('id')),
]);
const accounts = new Map(profiles.map(p => [p.id, p]));
const linkedIds = [...new Set(memberships.map(c => c.user_id))].filter(id => !accounts.has(id));
for (let i = 0; i < linkedIds.length; i += 100) {
  const linked = await rows(() => admin.from('profiles').select(fields).in('id', linkedIds.slice(i, i + 100)).eq('role', 'client').order('id'));
  for (const profile of linked) accounts.set(profile.id, profile);
}
const inactive = [...accounts.values()].filter(p => p.is_active === false || p.deleted_at);
const orderTestEmails = new Set(['hello@spitbraaidelivery.co.za', 'info@spitbraaidelivery.co.za', 'brandongrahamgordon80@gmail.com', 'ronanwhittaker99@gmail.com', 'sbd.kitchen1@gmail.com']);
const orderTest = args.includes('--order-test');
const active = [...accounts.values()].filter(p => p.is_active !== false && !p.deleted_at)
  .filter(p => !orderTest || orderTestEmails.has(p.email?.toLowerCase()))
  .sort((a, b) => Number(b.role === 'company_admin') - Number(a.role === 'company_admin') || a.full_name.localeCompare(b.full_name));
console.log(`${active.length} active accounts; ${inactive.length} inactive/deleted accounts excluded.`);
if (orderTest && active.length !== orderTestEmails.size) throw new Error('An order-test account is missing or inactive; check --list.');
if (args.includes('--list')) {
  for (const account of active) console.log(`${account.active_role || account.role}: ${account.full_name} <${account.email}>`);
  process.exit(0);
}
const health = await fetch(new URL('/auth/login', base), { signal: AbortSignal.timeout(15000) });
if (!health.ok) throw new Error(`Local server returned ${health.status}.`);
const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
function cookies(session) {
  const value = `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
  const chunks = [];
  for (let i = 0; i < value.length; i += 3180) chunks.push({
    name: value.length <= 3180 ? storageKey : `${storageKey}.${chunks.length}`,
    value: value.slice(i, i + 3180), domain: base.hostname, path: '/',
    secure: base.protocol === 'https:', httpOnly: false, sameSite: 'Lax',
    expires: session.expires_at,
  });
  return chunks;
}
function landing(account) {
  const role = account.active_role || account.role;
  if (role === 'client') return `/${slug}/client-portal/dashboard`;
  if (['owner', 'company_admin', 'admin', 'region_admin', 'sales_admin'].includes(role)) return `/${slug}/admin/dashboard`;
  const portal = { driver: 'driver/dashboard', waiter: 'waiter/dashboard', kitchen: 'kitchen/today', kitchen_staff: 'kitchen/today', kitchen_manager: 'kitchen/today', shopping_staff: 'shopping/dashboard', shopping: 'shopping/dashboard', cleaning_staff: 'cleaning/dashboard', cleaning_manager: 'cleaning/dashboard', cleaning: 'cleaning/dashboard' }[role];
  return portal ? `/${slug}/team-portal/${portal}` : '/auth/select-role';
}
const browser = await chromium.launch({ headless: false });
const reportDir = path.join(root, 'tmp', 'spit-braai-users-local');
mkdirSync(reportDir, { recursive: true });
const report = [];
const save = () => writeFileSync(path.join(reportDir, 'launch-status.json'), JSON.stringify({ base: base.origin, company: slug, checkedAt: new Date().toISOString(), excluded: inactive.length, accounts: report }, null, 2));
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await browser.close();
}
process.on('SIGINT', () => { close().finally(() => process.exit(0)); });
process.on('SIGTERM', () => { close().finally(() => process.exit(0)); });
for (const account of active) {
  const record = { name: account.full_name, email: account.email, role: account.active_role || account.role, authenticated: false, ready: false };
  let context;
  try {
    const { data: auth, error: authError } = await admin.auth.admin.getUserById(account.id);
    if (authError) throw authError;
    if (!auth.user?.email) throw new Error('No existing email login for this account.');
    if (auth.user.banned_until && Date.parse(auth.user.banned_until) > Date.now()) throw new Error('Account is banned.');
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: auth.user.email });
    if (linkError) throw linkError;
    const client = createClient(url, anonKey, options);
    const { data: verified, error: verifyError } = await client.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
    if (verifyError) throw verifyError;
    if (!verified.session || verified.user?.id !== account.id) throw new Error('Login identity did not match the selected account.');
    context = await browser.newContext({ viewport: null });
    await context.addCookies(cookies(verified.session));
    const page = await context.newPage();
    const response = await page.goto(new URL(landing(account), base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1800);
    // Verify the actual browser cookie identity after app hydration.
    const stored = (await context.cookies(base.origin)).filter(c => c.name === storageKey || c.name.startsWith(`${storageKey}.`))
      .sort((a, b) => Number(a.name.split('.').at(-1)) - Number(b.name.split('.').at(-1))).map(c => c.value).join('');
    const browserSession = JSON.parse(stored.startsWith('base64-') ? Buffer.from(stored.slice(7), 'base64url').toString() : stored);
    const { data: identity, error: identityError } = await client.auth.getUser(browserSession.access_token);
    if (identityError || identity.user?.id !== account.id) throw new Error('Browser authentication check failed.');
    record.authenticated = true;
    record.path = new URL(page.url()).pathname;
    record.status = response?.status();
    const body = await page.locator('body').innerText({ timeout: 10000 });
    record.ready = Boolean(response?.ok() && (record.path.startsWith(`/${slug}/`) || record.path === '/auth/select-role') && !/\/(login|company-deactivated)(\/|$)/.test(record.path) && !/Application error|Internal Server Error|Unhandled Runtime Error/.test(body));
    console.log(`${record.ready ? 'READY' : 'CHECK PORTAL'} ${record.name} (${record.role}) -> ${record.path}`);
    if (orderTest && account.email.toLowerCase() === 'sbd.kitchen1@gmail.com') {
      const { data: duties, error: dutyError } = await admin.from('user_departments').select('department').eq('user_id', account.id).eq('department', 'cleaning_staff');
      if (dutyError || !duties?.length) throw new Error('Kitchen user no longer has cleaning duties.');
      const cleaning = await context.newPage();
      const cleaningResponse = await cleaning.goto(new URL(`/${slug}/team-portal/cleaning/dashboard`, base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await cleaning.waitForTimeout(1800);
      record.cleaningPath = new URL(cleaning.url()).pathname;
      record.cleaningReady = Boolean(cleaningResponse?.ok() && record.cleaningPath === `/${slug}/team-portal/cleaning/dashboard`);
      console.log(`${record.cleaningReady ? 'READY' : 'CHECK PORTAL'} ${record.name} (cleaning) -> ${record.cleaningPath}`);
    }
  } catch (error) {
    record.error = String(error.message).slice(0, 200);
    console.log(`FAILED ${record.name}: ${record.error}`);
    if (context && !record.authenticated) await context.close();
  }
  report.push(record);
  save();
}
console.log(`\n${report.filter(r => r.ready).length}/${active.length} accounts ready. Ctrl+C closes this launcher's windows.`);
console.log('Report: tmp/spit-braai-users-local/launch-status.json');
if (!browser.contexts().length) await close();
else await new Promise(resolve => browser.on('disconnected', resolve));
