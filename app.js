// Default stop for everyone. Its ID is looked up by name the first time (Transitous IDs
// aren't always the official ones). Any one stop of a station is enough: Transitous
// returns departures for all stops with the same name.
const DEFAULT_STOP={name:'Friesenplatz', q:'Köln Friesenplatz', lat:50.9406, lon:6.9403};
const GEO='https://api.transitous.org/api/v1/geocode';
const BASE='https://api.transitous.org/api/v1/stoptimes';
const $=id=>document.getElementById(id);
const hhmm=d=>new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}).format(d);
const CITY=/^(Köln|Bonn|Wesseling|Leverkusen)[\s,]+/;
const shortName=h=>(h||'').replace(CITY,'').split(/\s+/).slice(0,2).join(' ');
const stopLabel=n=>(n||'').replace(CITY,'');

// Colours by minutes to departure: red under 2, amber under 5, green otherwise.
const MOODS={
  red:  {top:'#5E0805', card:['#E0261C','#BC1E24','#8E1410']},
  amber:{top:'#5A3A00', card:['#EFA800','#D08A00','#A86A00']},
  green:{top:'#035800', card:['#06BB00','#059600','#047000']}
};
const moodOf=m=>m<2?'red':m<5?'amber':'green';

let stop=null, all=[], line=null, dir=null, tab='next', lastRuns=null, mood='green';

function store(k){ try{ return JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ return null; } }
function keep(k,v){ try{ v==null ? localStorage.removeItem(k) : localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }

function readParams(){
  const p=new URLSearchParams(location.search);
  const saved=store('kvb');
  const src=p.get('line')||p.get('dir') ? {line:p.get('line'),dir:p.get('dir')} : saved;
  if(src){ line=src.line||null; dir=src.dir||null; }
  stop = (saved && saved.stop && saved.stop.id) ? saved.stop : {...DEFAULT_STOP, id:store('kvbStopId')};
  $('stopInput').value=stopLabel(stop.name);
  setPin(!!saved);
}

// Give up on a request after a few seconds instead of hanging on "loading".
const fetchT=(u,ms)=>{ const c=new AbortController(); const t=setTimeout(()=>c.abort(),ms);
  return fetch(u,{signal:c.signal}).finally(()=>clearTimeout(t)); };
async function grab(u){
  const r=await fetchT(u,8000); if(!r.ok) throw 0; return await r.json();
}
const url=(id,n,time)=>`${BASE}?stopId=${encodeURIComponent(id)}&n=${n}`+(time?`&time=${encodeURIComponent(time)}`:'')+`&_=${Date.now()}`;
// Search near the current stop first, so "Neumarkt" means Köln Neumarkt before the Bavarian one.
const geocode=async(q,near)=>{
  const bias = near && near.lat ? `&place=${near.lat},${near.lon}&placeBias=5` : '';
  const j=await grab(`${GEO}?text=${encodeURIComponent(q)}&type=STOP${bias}`);
  const hits=(Array.isArray(j)?j:[]).filter(m=>m.id && (!m.type||m.type==='STOP'));
  if(!near || !near.lat) return hits;
  const close=m=>Math.abs(m.lat-near.lat)<0.45 && Math.abs(m.lon-near.lon)<0.7; // roughly 50 km
  return [...hits.filter(close), ...hits.filter(m=>!close(m))];
};

async function findDefault(){
  const st=DEFAULT_STOP;
  const near=m=>Math.abs(m.lat-st.lat)<0.01 && Math.abs(m.lon-st.lon)<0.015;
  const hits=await geocode(st.q);
  const m=hits.find(m=>near(m) && (m.name||'').includes(st.name)) || hits.find(near);
  if(!m) throw 0;
  keep('kvbStopId', m.id);
  return m.id;
}
async function stopId(){
  if(!stop.id) stop.id = stop.q ? await findDefault() : null;
  if(!stop.id) throw 0;
  return stop.id;
}
async function timesFor(n,time){
  try{
    const j=await grab(url(await stopId(),n,time));
    if((j.stopTimes||[]).length || !stop.q) return j.stopTimes||[];
  }catch(e){ if(!stop.q) throw e; }
  // The saved default ID stopped working: look it up again once.
  stop.id=null; keep('kvbStopId',null);
  const j=await grab(url(await stopId(),n,time));
  return j.stopTimes||[];
}

let loading=false;
async function load(){
  if(loading) return; loading=true;
  const forStop=stop;
  let t=null; try{ t=await timesFor(40); }catch(e){}
  loading=false;
  if(forStop!==stop) return load();
  if(!t){ fail('no connection — tap to retry'); return; }
  all=t.filter(s=>s.place);
  draw();
}
function fail(t){ $('hero').hidden=true; $('list').hidden=true; $('msg').hidden=false; $('msg').textContent=t; setMood('green'); drawChips(); }

const depart=s=>new Date(s.place.departure||s.place.scheduledDeparture);
const live = () => {
  const now=Date.now();
  return all.filter(s=>named(s) && !s.cancelled && !s.tripCancelled && depart(s).getTime() > now-60000);
};
const byNum=(a,b)=>(+a||999)-(+b||999)||String(a).localeCompare(String(b));
const lines=()=>[...new Set(live().map(s=>s.routeShortName))].sort(byNum);
const named=s=>s.routeShortName && s.routeShortName!=='?';
const allLines=()=>[...new Set(all.filter(named).map(s=>s.routeShortName))].sort(byNum);
const dirs =()=>[...new Set(live().filter(s=>s.routeShortName===line).map(s=>s.headsign))];

function runsFor(l,d){
  return live().filter(s=>s.routeShortName===l && (d==null || s.headsign===d))
    .map(s=>({when:depart(s), track:s.place.track||s.place.scheduledTrack||null}))
    .sort((a,b)=>a.when-b.when);
}
const minsTo=w=>Math.max(0,Math.round((w-Date.now())/60000));

function drawChips(){
  const bar=$('lineBar');
  [...bar.querySelectorAll('.chip')].forEach(c=>c.remove());
  allLines().forEach(l=>{
    const b=document.createElement('button');
    b.className='chip'; b.textContent=l;
    b.setAttribute('aria-pressed', String(l===line));
    // Dot: when this line leaves next (the chosen direction for the chosen line).
    const now=Date.now();
    const r=runsFor(l, l===line ? dir : null).filter(x=>x.when>now);
    const d=document.createElement('i');
    d.className='dot '+(r.length ? moodOf((r[0].when-now)/60000) : 'none');
    b.appendChild(d);
    b.onclick=()=>{ line=l; dir=null; lastRuns=null; clearPin(); draw(); };
    bar.appendChild(b);
  });
}

function setMood(m){
  mood=m;
  const {top,card:[c1,c2,c3]}=MOODS[m], r=document.documentElement.style;
  r.setProperty('--top',top); r.setProperty('--c1',c1); r.setProperty('--c2',c2); r.setProperty('--c3',c3);
  document.querySelector('meta[name=theme-color]').setAttribute('content',top);
}

function draw(){
  const L=lines();
  if(!L.length){ fail('nothing running right now'); return; }
  if(!L.includes(line)) line = L.includes('4') ? '4' : L[0];
  const D=dirs();
  if(!D.includes(dir)) dir = D.find(x=>/Schlebusch/.test(x)) || D[0];

  const runs=runsFor(line,dir);
  if(!runs.length){ fail('nothing scheduled right now'); return; }
  $('msg').hidden=true; $('hero').hidden=false; $('list').hidden=false;

  $('dirTxt').textContent=shortName(dir);
  $('dirBtn').disabled = D.length<2;
  const m=minsTo(runs[0].when);
  const el=$('mins');
  el.className='mins'+(m>9 || m===0 ? ' two':'');
  el.textContent = m===0 ? 'now' : m;
  $('hero').querySelector('.cap').textContent = m===0 ? 'arriving' : 'arriving in';
  $('unit').textContent = m===0 ? '' : m===1 ? 'minute' : 'minutes';
  $('hero').title = 'at '+hhmm(runs[0].when)+(runs[0].track ? ', platform '+runs[0].track : '');
  setMood(moodOf(m));
  drawChips();
  drawRows(runs);
}

function drawRows(runs){
  const src = tab==='next' ? runs.slice(1,3) : (lastRuns||[]);
  $('tabNext').setAttribute('aria-selected', String(tab==='next'));
  $('tabLast').setAttribute('aria-selected', String(tab==='last'));
  if(tab==='last' && !lastRuns){ $('rows').innerHTML='<div class="empty">checking…</div>'; return; }
  if(!src.length){ $('rows').innerHTML='<div class="empty">nothing further today</div>'; return; }
  $('rows').innerHTML=src.map(s=>
    `<div class="row"><b>${hhmm(s.when)}</b><img class="dash" src="img/dash.svg" alt=""><em>in ${minsTo(s.when)} min</em></div>`
  ).join('');
}

async function loadLast(){
  const d=new Date(); d.setHours(22,30,0,0);
  let t=[]; try{ t=await timesFor(60,d.toISOString()); }catch(e){}
  const rows=t.filter(s=>s.place && s.routeShortName===line && s.headsign===dir && !s.cancelled && !s.tripCancelled)
    .map(s=>({when:depart(s)})).sort((a,b)=>a.when-b.when);
  lastRuns = rows.length ? [rows[rows.length-1]] : [];
  drawRows(runsFor(line,dir));
}

function setPin(on){
  $('pinBtn').dataset.on=String(on); $('pinTxt').textContent = on ? 'Default configuration set' : 'Set as default configuration';
}
function clearPin(){ keep('kvb',null); setPin(false); }

/* ---- Stop search ---- */
const input=$('stopInput'), sugg=$('sugg');
let searchT=null, searchN=0, picks=[];
function closeSugg(){ sugg.hidden=true; sugg.innerHTML=''; picks=[]; }
function showSugg(list){
  picks=list;
  if(!list.length){ sugg.innerHTML='<div class="sempty">no stops found</div>'; sugg.hidden=false; return; }
  sugg.innerHTML=list.map((m,i)=>`<button type="button" data-i="${i}">${m.name.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}</button>`).join('');
  sugg.hidden=false;
}
input.addEventListener('focus',()=>{ input.select(); });
input.addEventListener('input',()=>{
  clearTimeout(searchT);
  const q=input.value.trim();
  if(q.length<2){ closeSugg(); return; }
  searchT=setTimeout(async()=>{
    const n=++searchN;
    let hits=[]; try{ hits=await geocode(q, stop.lat ? stop : DEFAULT_STOP); }catch(e){}
    if(n!==searchN || document.activeElement!==input) return;
    const seen=new Set();
    showSugg(hits.filter(m=>!seen.has(m.name) && seen.add(m.name)).slice(0,6));
  },250);
});
input.addEventListener('keydown',e=>{
  if(e.key==='Enter' && picks[0]){ e.preventDefault(); pick(picks[0]); }
  if(e.key==='Escape'){ input.blur(); }
});
input.addEventListener('blur',()=>setTimeout(()=>{
  if(document.activeElement===input) return;
  closeSugg(); input.value=stopLabel(stop.name);
},150));
sugg.addEventListener('pointerdown',e=>e.preventDefault()); // keep focus while choosing
sugg.addEventListener('click',e=>{
  const b=e.target.closest('button'); if(b) pick(picks[+b.dataset.i]);
});
function pick(m){
  stop={id:m.id, name:m.name, lat:m.lat, lon:m.lon};
  closeSugg(); input.value=stopLabel(m.name); input.blur();
  all=[]; line=null; dir=null; lastRuns=null; clearPin();
  $('hero').hidden=true; $('list').hidden=true; $('msg').hidden=false; $('msg').textContent='loading';
  drawChips(); load();
}

$('dirBtn').onclick=()=>{
  const D=dirs(); if(D.length<2) return;
  dir = D[(D.indexOf(dir)+1)%D.length]; lastRuns=null; clearPin(); draw();
};
$('tabNext').onclick=()=>{ tab='next'; drawRows(runsFor(line,dir)); };
$('tabLast').onclick=()=>{ tab='last'; drawRows(runsFor(line,dir)); if(!lastRuns) loadLast(); };
$('msg').onclick=load;
$('pinBtn').onclick=()=>{
  if($('pinBtn').dataset.on==='true'){ clearPin(); return; }
  const s = stop.q ? null : {id:stop.id, name:stop.name, lat:stop.lat, lon:stop.lon}; // the default stop needs no saving
  keep('kvb', {line,dir,stop:s});
  setPin(true);
};
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) load(); });
setInterval(()=>{ if(!document.hidden) load(); },30000);
readParams();
load();
