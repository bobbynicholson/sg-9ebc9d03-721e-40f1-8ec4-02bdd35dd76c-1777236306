// Run only against localhost. GPS stays local; the designated test order's
// normal work timer uses the connected database, as other local clocks do.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');
const root = path.resolve(__dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*(\w+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
}
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, options);
const originalLoad = Module._load;
Module._load = function(name, parent, main) {
  if (name === '@/integrations/supabase/client') return { supabase: db };
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return originalLoad.call(this, name, parent, main);
};
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);

async function run() {
  const base = 'http://localhost:3002';
  const orderId = '96aa332e-4f73-4544-9302-298c3077a6ee';
  const { data: order, error } = await db.from('orders').select('*').eq('id', orderId).single();
  if (error) throw error;
  if (order.order_number !== 'TEST-SBD-20261203-01' || !order.event_name.startsWith('TEST ONLY') || order.status !== 'in_transit') throw Error('Only the designated in-transit test order is supported.');
  const driverId = order.assigned_driver_id;
  const { data: driver, error: driverError } = await db.from('profiles').select('email,full_name').eq('id', driverId).eq('company_id', order.company_id).single();
  if (driverError) throw driverError;
  const { data: link, error: linkError } = await db.auth.admin.generateLink({ type: 'magiclink', email: driver.email });
  if (linkError) throw linkError;
  const anon = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, options);
  const { data: login, error: loginError } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
  if (loginError) throw loginError;
  const headers = { Authorization: `Bearer ${login.session.access_token}`, 'Content-Type': 'application/json' };
  const check = await fetch(`${base}/api/driver/local-tracking`, { method: 'POST', headers, body: JSON.stringify({ table: 'driver_locations' }) });
  if (!check.ok || (await check.json()).source !== 'local-test') throw Error('Local GPS isolation must be enabled.');
  // Illustrative local test journey, ending at the test order's saved address.
  // It is explicitly a simulation, not a real driving trace or road routing.
  const destination = { latitude: Number(order.venue_lat), longitude: Number(order.venue_lng) };
  if (!Number.isFinite(destination.latitude) || !Number.isFinite(destination.longitude)) throw Error('Test destination needs coordinates.');
  const start = { latitude: destination.latitude - .018, longitude: destination.longitude - .024 };
  const { driverPayService } = require('../src/services/driverPayService.ts');
  const timer = await driverPayService.autoClockIn({ companyId: order.company_id, driverId, orderId }, db);
  if (!timer.ok) throw Error(timer.error);
  console.log(JSON.stringify({ phase: 'started', order: order.order_number, driver: driver.full_name, shiftId: timer.shiftId, durationSeconds: 120, simulated: true }));
  for (let step = 0; step <= 60; step++) {
    const progress = step / 60;
    const response = await fetch(`${base}/api/driver/location`, { method: 'POST', headers,
      body: JSON.stringify({ driver_id: driverId, record_history: false, simulation: true,
        location: { latitude: start.latitude + (destination.latitude - start.latitude) * progress,
          longitude: start.longitude + (destination.longitude - start.longitude) * progress, accuracy: 5 } }) });
    const result = await response.json();
    if (!response.ok || result.source !== 'local-test') throw Error(result.error || 'Local GPS write failed.');
    if (step % 15 === 0) console.log(JSON.stringify({ phase: step === 60 ? 'at_destination' : 'moving', percent: Math.round(progress * 100), timer: 'running' }));
    if (step < 60) await new Promise(resolve => setTimeout(resolve, 2000));
  }
  console.log('Simulation reached the destination. Delivery remains in transit and the test clock stays running for manual arrival/delivery testing.');
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
