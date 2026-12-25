'use strict';
const $ = id => document.getElementById(id);
const show = message => { $('status').textContent = message; };
const node = (tag, text) => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};
const redirect = 'https://www.pedal-one.com/rides/';
const params = new URLSearchParams(location.search);
const fragment = new URLSearchParams(location.hash.slice(1));
const code = params.get('code');
const invited = fragment.get('type') === 'invite' && fragment.has('access_token');
const invalid = params.has('error') || fragment.has('error');
history.replaceState(null, '', location.pathname);
// Keep the session in this tab. Only PKCE verifiers must survive opening mail in a new tab.
const storageFor = key => key.endsWith('-code-verifier') ? localStorage : sessionStorage;
const client = window.supabase.createClient('https://xqovqucvbyucwsysmybo.supabase.co',
  'sb_publishable_uaouh2oAfvwl6Rc8ZrVumA_T1wuYD8j', {
    auth: { flowType: 'pkce', detectSessionInUrl: false, storageKey: 'pedalone.web',
      storage: {
        getItem: k => storageFor(k).getItem(k),
        setItem: (k, v) => storageFor(k).setItem(k, v),
        removeItem: k => storageFor(k).removeItem(k)
      }
    }
  });
let user, rides = [], archived = false, metric = false, generation = 0;
const date = ride => new Date(ride.start_epoch * 1000).toLocaleString(undefined, {dateStyle:'medium',timeStyle:'short'});
const title = ride => ride.title || ride.route_name || (ride.mode === 'gpx' ? 'Route ride' : 'Free ride');
const distance = m => (m / (metric ? 1000 : 1609.344)).toFixed(2) + (metric ? ' km' : ' mi');
const climb = m => m == null ? '—' : Math.round(m * (metric ? 1 : 3.28084)).toLocaleString() + (metric ? ' m' : ' ft');
const duration = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2,'0')).join(':');
function clearRider() {
  generation++;
  user = null;
  rides = [];
  archived = false;
  for (const id of ['list','stats','identity','rider']) $(id).replaceChildren();
  $('search').value = $('email').value = '';
  $('portal').hidden = $('out').hidden = true;
  $('login').hidden = false;
  $('refresh').disabled = false;
  show('');
}
async function leave() {
  clearRider();
  $('signin').querySelector('button').disabled = true;
  try { await client.auth.signOut({scope:'local'}); }
  finally { sessionStorage.removeItem('pedalone.web'); location.replace(location.pathname); }
}
$('out').onclick = $('switch').onclick = leave;
client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') clearRider(); });
$('signin').onsubmit = async event => {
  event.preventDefault();
  const button = event.target.querySelector('button');
  button.disabled = true;
  show('Requesting link…');
  try {
    const {error} = await client.auth.signInWithOtp({email:$('email').value.trim().toLowerCase(),
      options:{shouldCreateUser:false, emailRedirectTo:redirect}});
    if (error) throw error;
    show('Check your inbox. Open the newest link in this browser within 10 minutes.');
  } catch (error) {
    show(error.status === 429 ? 'Too many emails requested. Please try later.' :
      error.status === 422 ? 'Accept the original invitation first and check your email address.' :
      'Could not send a link. Check your connection and try again.');
  } finally { button.disabled = false; }
};
function identity() {
  $('rider').textContent = user.user_metadata?.rider_name || user.email.split('@')[0];
  $('identity').textContent = user.email;
}
$('name').onclick = async () => {
  const name = window.prompt('Rider name for this portal', $('rider').textContent)?.trim();
  if (!name || name.length > 50) return;
  const id = user.id;
  const {data,error} = await client.auth.updateUser({data:{rider_name:name}});
  if (user?.id !== id) return;
  if (error) return show('Could not save your name. Try again.');
  user = data.user;
  identity();
};
async function load() {
  const current = ++generation;
  const rows = [];
  $('refresh').disabled = true;
  show('Loading rides…');
  try {
    for (;;) {
      const {data,error} = await client.from('rides')
        .select('id,title,route_name,mode,start_epoch,distance_meters,duration_seconds,climb_meters,maximum_speed_mps,archived')
        .eq('owner_id',user.id).order('start_epoch',{ascending:false}).order('id',{ascending:false})
        .range(rows.length,rows.length+499);
      if (current !== generation) return;
      if (error) throw error;
      rows.push(...data);
      if (data.length < 500) break;
    }
    rides = rows;
    render();
    show('');
  } catch {
    if (generation === current) show('Could not load rides. Refresh to retry or sign in again.');
  } finally { if (generation === current) $('refresh').disabled = false; }
}
async function edit(ride, patch, panel) {
  const current = generation;
  panel.querySelectorAll('button').forEach(b => b.disabled = true);
  const {data,error} = await client.from('rides').update(patch).eq('owner_id',user.id)
    .eq('id',ride.id).select('title,archived').single();
  if (!user) return;
  if (generation !== current) return load();
  if (error) {
    panel.querySelectorAll('button').forEach(b => b.disabled = false);
    return show('Could not save this change. Refresh and try again.');
  }
  Object.assign(ride,data);
  render();
  show('Saved');
}
function row(ride) {
  const panel = document.createElement('details');
  const summary = document.createElement('summary');
  const label = document.createElement('div');
  label.append(node('strong',title(ride)),date(ride));
  summary.append(label,node('b',distance(ride.distance_meters)),node('b',duration(ride.duration_seconds)),node('b',climb(ride.climb_meters)));
  const form = document.createElement('form');
  const input = document.createElement('input');
  input.setAttribute('aria-label','Ride title');
  input.maxLength = 100;
  input.value = ride.title || '';
  input.placeholder = ride.route_name || 'Ride title';
  const archive = node('button',ride.archived ? 'Restore' : 'Archive');
  archive.type = 'button';
  archive.onclick = () => edit(ride,{archived:!ride.archived},panel);
  form.append(input,node('button','Save title'),archive);
  form.onsubmit = e => { e.preventDefault(); edit(ride,{title:input.value.trim() || null},panel); };
  panel.append(summary);
  if (ride.route_name) panel.append(node('div','Route · '+ride.route_name));
  if (ride.maximum_speed_mps != null) panel.append(node('div','Top speed · '+(ride.maximum_speed_mps*(metric?3.6:2.23694)).toFixed(1)+(metric?' km/h':' mph')));
  panel.append(form);
  return panel;
}
function render() {
  $('archive').setAttribute('aria-pressed',String(archived));
  $('active').setAttribute('aria-pressed',String(!archived));
  const term = $('search').value.trim().toLowerCase();
  const rows = rides.filter(r => r.archived === archived && [title(r),r.route_name,date(r)].join(' ').toLowerCase().includes(term));
  const sum = key => rows.reduce((n,r) => n+(r[key] || 0),0);
  const stats = [['Rides',rows.length],['Distance',distance(sum('distance_meters'))],
    ['Time',duration(sum('duration_seconds'))],['Climb',climb(rows.some(r=>r.climb_meters!=null)?sum('climb_meters'):null)]];
  $('stats').replaceChildren(...stats.map(([key,value]) => {
    const item = document.createElement('div');
    item.append(node('small',key),node('strong',value));
    return item;
  }));
  $('list').replaceChildren(...rows.map(row));
  if (!rows.length) $('list').append(node('p',term ? 'No matching rides.' : archived ? 'No archived rides.' :
    'No active rides. Tap the P on your iPhone, link this rider and sync all rides, then refresh here.'));
}
$('search').oninput = render;
$('refresh').onclick = load;
$('active').onclick = () => { archived = false; render(); };
$('archive').onclick = () => { archived = true; render(); };
$('units').onclick = () => { metric = !metric; $('units').textContent = metric ? 'Use miles' : 'Use km'; render(); };
async function start() {
  clearRider();
  if (invited) return show('Invitation accepted. Link your rider on your iPhone, then request a sign-in link here.');
  if (invalid) throw Error();
  const {data,error} = code ? await client.auth.exchangeCodeForSession(code) : await client.auth.getSession();
  if (error) throw error;
  if (!data.session) return;
  const verified = await client.auth.getUser();
  if (verified.error || !verified.data.user) throw Error();
  user = verified.data.user;
  identity();
  $('login').hidden = true;
  $('portal').hidden = $('out').hidden = false;
  await load();
}
start().catch(() => {clearRider();show('Request a fresh link and open it in the same browser that sent it.');});
