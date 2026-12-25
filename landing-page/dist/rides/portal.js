'use strict';
const $ = id => document.getElementById(id);
const show = message => {
  $('status').textContent = $('login').hidden ? message : '';
  $('feedback').textContent = $('login').hidden ? '' : message;
};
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
    global: {headers:{'x-pedalone-family':'1'}},
    auth: { flowType: 'pkce', detectSessionInUrl: false, storageKey: 'pedalone.web',
      storage: {
        getItem: k => storageFor(k).getItem(k),
        setItem: (k, v) => storageFor(k).setItem(k, v),
        removeItem: k => storageFor(k).removeItem(k)
      }
    }
  });
let user, rides = [], archived = false, metric = false, generation = 0;
let family = [], selected = '';
const memberName = ride => family.find(m=>m.id===ride.rider_id)?.name || 'Unassigned';
const bikeName = id => family.find(m=>m.devices?.[id])?.devices[id] || 'PedalOne ' + id.slice(-4);
function filters() {
  if (selected && selected !== 'legacy' && !family.some(m=>m.id===selected)) selected = '';
  const counts = new Map();
  for (const ride of rides) {
    const key = ride.rider_id || 'legacy';
    counts.set(key,(counts.get(key)||0)+1);
  }
  if (!counts.has('legacy') && selected === 'legacy') selected = '';
  const cards = [{id:'',name:'All riders'},...family];
  if (counts.has('legacy')) cards.push({id:'legacy',name:'Unassigned'});
  $('members').replaceChildren(...cards.map(m=>{
    const b = node('button','');
    b.setAttribute('aria-pressed',String(m.id===selected));
    const n = m.id ? counts.get(m.id)||0 : rides.length;
    b.append(node('strong',m.name),node('div',n+' ride'+(n===1?'':'s')));
    if (m.devices) b.append(node('div',Object.values(m.devices).join(' · ') || 'No bike assigned'));
    b.onclick = () => {
      selected = m.id;
      $('bike').value = $('search').value = '';
      filters(); render();
      $('members').querySelector('[aria-pressed=true]')?.focus();
    };
    return b;
  }));
  const previous = $('bike').value;
  const devices = new Set(family.filter(m=>!selected||m.id===selected).flatMap(m=>Object.keys(m.devices||{})));
  for (const r of rides.filter(matchesRider)) if (r.pedal_one_id) devices.add(r.pedal_one_id);
  $('bike').replaceChildren(new Option('All PedalOnes',''), ...Array.from(devices,id=>new Option(bikeName(id),id)));
  if (devices.has(previous)) $('bike').value = previous;
  $('bike').parentElement.hidden = devices.size===0;
  $('guide').textContent = !family.length ? 'In PedalOne iOS build 62 or later, tap P → Add selected riders to family, then sync and refresh here.' :
    counts.has('legacy') ? 'Unassigned rides are included in the family total. Sync the original iPhone to match older rides.' : '';
}
function matchesRider(r) { return !selected || (r.rider_id || 'legacy') === selected; }
const date = ride => new Date(ride.start_epoch * 1000).toLocaleString(undefined, {dateStyle:'medium',timeStyle:'short'});
const title = ride => ride.title || ride.route_name || (ride.mode === 'gpx' ? 'Route ride' : 'Free ride');
const distance = m => (m / (metric ? 1000 : 1609.344)).toFixed(2) + (metric ? ' km' : ' mi');
const climb = m => m == null ? '—' : Math.round(m * (metric ? 1 : 3.28084)).toLocaleString() + (metric ? ' m' : ' ft');
const duration = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2,'0')).join(':');
function clearRider() {
  generation++;
  user = null;
  rides = [];
  family = []; selected = '';
  for (const id of ['members','bike','guide']) $(id).replaceChildren();
  archived = false;
  for (const id of ['list','stats','identity','rider']) $(id).replaceChildren();
  $('search').value = $('email').value = $('password').value = '';
  $('change').reset();
  $('account').value = $('pwstatus').textContent = '';
  $('credentials').open = false;
  $('portal').hidden = $('out').hidden = true;
  $('login').hidden = false;
  $('refresh').disabled = false;
  show('');
}
async function leave() {
  clearRider();
  $('enter').disabled = $('link').disabled = true;
  try { await client.auth.signOut({scope:'local'}); }
  finally { sessionStorage.removeItem('pedalone.web'); location.replace(location.pathname); }
}
$('out').onclick = $('switch').onclick = leave;
client.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') clearRider(); });
$('link').onclick = () => login(true);
$('signin').onsubmit = event => { event.preventDefault(); login(false); };
async function login(byLink) {
  if ($('enter').disabled || !$('email').reportValidity()) return;
  const email = $('email').value.trim().toLowerCase();
  $('enter').disabled = $('link').disabled = true;
  show(byLink ? 'Requesting link…' : 'Signing in…');
  try {
    if (!byLink) {
      const {error} = await client.auth.signInWithPassword({email,password:$('password').value});
      if (error) throw error;
      await openRider();
      return;
    }
    const {error} = await client.auth.signInWithOtp({email,
      options:{shouldCreateUser:false, emailRedirectTo:redirect}});
    if (error) throw error;
    show('Check your inbox. Open the newest link in this browser within 10 minutes.');
  } catch (error) {
    if (error.status === 429) show(byLink ? 'Email limit reached. Use your password or try the link again later.' : 'Too many attempts. Try again later.');
    else if (!byLink) show('Could not log in. Check your email and password or use an email link.');
    else show(error.status === 422 ? 'Accept your invitation first and check your email address.' : 'Could not send a link. Check your connection and try again.');
  } finally {
    $('password').value = '';
    $('enter').disabled = $('link').disabled = false;
  }
};
$('change').onsubmit = async event => {
  event.preventDefault();
  if (!user) return;
  const current = user.id;
  const notice = $('pwstatus');
  const password = $('newpw').value;
  if (password.length < 12 || password !== $('confirm').value) {
    notice.textContent = 'Enter the same password in both fields, at least 12 characters.';
    return;
  }
  const save = event.target.querySelector('button');
  save.disabled = true;
  notice.textContent = 'Saving…';
  try {
    const {error} = await client.auth.updateUser({password});
    if (error) throw error;
    if (user?.id === current) notice.textContent = 'Password saved. Use it here and in the PedalOne app.';
  } catch {
    if (user?.id === current) notice.textContent = 'Could not save. Try a different strong password or sign in again with a fresh email link.';
  } finally {
    $('newpw').value = $('confirm').value = '';
    save.disabled = false;
  }
};
function identity() {
  $('rider').textContent = user.user_metadata?.rider_name || user.email.split('@')[0];
  $('identity').textContent = user.email;
}
$('name').onclick = async () => {
  const name = window.prompt('Parent account name', $('rider').textContent)?.trim();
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
    const members = await client.from('family_riders').select('id,name,devices').eq('owner_id',user.id).order('name').order('id');
    if (current !== generation) return;
    if (members.error) throw members.error;
    for (;;) {
      const {data,error} = await client.from('rides')
        .select('id,rider_id,pedal_one_id,title,route_name,mode,start_epoch,distance_meters,duration_seconds,climb_meters,maximum_speed_mps,archived')
        .eq('owner_id',user.id).order('start_epoch',{ascending:false}).order('id',{ascending:false})
        .range(rows.length,rows.length+499);
      if (current !== generation) return;
      if (error) throw error;
      rows.push(...data);
      if (data.length < 500) break;
    }
    rides = rows;
    family = members.data;
    filters();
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
  label.append(node('div',memberName(ride)+(ride.pedal_one_id ? ' · '+bikeName(ride.pedal_one_id) : '')));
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
  const rows = rides.filter(r => matchesRider(r) && (!$('bike').value || r.pedal_one_id === $('bike').value) &&
    r.archived === archived && [title(r),r.route_name,date(r),memberName(r)].join(' ').toLowerCase().includes(term));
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
    'No active rides in this view. Sync on your iPhone and refresh here.'));
}
$('bike').onchange = $('search').oninput = render;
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
  await openRider();
  if (code) $('credentials').open = true;
}
async function openRider() {
  const verified = await client.auth.getUser();
  if (verified.error || !verified.data.user) throw Error();
  user = verified.data.user;
  $('account').value = user.email;
  $('email').value = '';
  identity();
  $('login').hidden = true;
  $('portal').hidden = $('out').hidden = false;
  await load();
}
start().catch(() => {clearRider();show('Request a fresh link and open it in the same browser that sent it.');});
