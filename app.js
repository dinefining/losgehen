// Stops are found by name at runtime (Transitous stop IDs aren't always the official ones).
// Any one stop of the station is enough: Transitous returns departures for all stops with the same name.
const STOPS=[
  {name:'Friesenplatz', q:'Köln Friesenplatz', lat:50.9406, lon:6.9403}
];
const GEO='https://api.transitous.org/api/v1/geocode';
const BASE='https://api.transitous.org/api/v1/stoptimes';
const PROXY='https://api.allorigins.win/raw?url=';
const $=id=>document.getElementById(id);
const hhmm=d=>new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}).format(d);
const shortName=h=>(h||'').replace(/^(Köln|Bonn|Wesseling|Leverkusen)\s+/,'').split(/\s+/).slice(0,2).join(' ');

let all=[], line=null, dir=null, tab='next', lastRuns=null;

function readParams(){
  const p=new URLSearchParams(location.search);
  const saved=(()=>{ try{ return JSON.parse(localStorage.getItem('kvb')||'null'); }catch(e){ return null; } })();
  const src=p.get('line')||p.get('dir') ? {line:p.get('line'),dir:p.get('dir')} : saved;
  if(src){ line=src.line||null; dir=src.dir||null; }
  $('pinBtn').dataset.on = saved ? 'true' : 'false';
  $('pinTxt').textContent = saved ? 'Default set' : 'Set default';
}

// Give up on a request after a few seconds instead of hanging on "loading".
const fetchT=(u,ms)=>{ const c=new AbortController(); const t=setTimeout(()=>c.abort(),ms);
  return fetch(u,{signal:c.signal}).finally(()=>clearTimeout(t)); };
async function grab(u){
  try{
    const r=await fetchT(u,8000); if(!r.ok) throw 0; return await r.json();
  }catch(e){
    const r=await fetchT(PROXY+encodeURIComponent(u),8000); if(!r.ok) throw 0; return await r.json();
  }
}
const url=(id,n,time)=>`${BASE}?stopId=${encodeURIComponent(id)}&n=${n}`+(time?`&time=${encodeURIComponent(time)}`:'')+`&_=${Date.now()}`;

const stopKey=st=>'kvbStop:'+st.name;
async function findStop(st){
  const j=await grab(`${GEO}?text=${encodeURIComponent(st.q)}&type=STOP`);
  const near=m=>Math.abs(m.lat-st.lat)<0.01 && Math.abs(m.lon-st.lon)<0.015;
  const hits=(Array.isArray(j)?j:[]).filter(m=>m.id && (!m.type||m.type==='STOP'));
  const m=hits.find(m=>near(m) && (m.name||'').includes(st.name)) || hits.find(near);
  if(!m) throw 0;
  try{ localStorage.setItem(stopKey(st), m.id); }catch(e){}
  return m.id;
}
async function timesFor(st){
  let id=null; try{ id=localStorage.getItem(stopKey(st)); }catch(e){}
  if(id){
    try{ const j=await grab(url(id,40)); if((j.stopTimes||[]).length) return j.stopTimes; }catch(e){}
    try{ localStorage.removeItem(stopKey(st)); }catch(e){}
  }
  id=await findStop(st);
  const j=await grab(url(id,40));
  return j.stopTimes||[];
}
async function load(){
  const res=await Promise.all(STOPS.map(async st=>{
    try{
      const t=await timesFor(st);
      return t.filter(s=>s.place).map(s=>({...s, stop:st.name}));
    }catch(e){ return []; }
  }));
  all=res.flat();
  if(!all.length){ fail('no connection — tap to retry'); return; }
  draw();
}
function fail(t){ $('hero').hidden=true; $('list').hidden=true; $('msg').hidden=false; $('msg').textContent=t; }

const live = () => {
  const now=Date.now();
  return all.filter(s=>!s.cancelled && !s.tripCancelled &&
    new Date(s.place.departure||s.place.scheduledDeparture).getTime() > now-60000);
};
const lines=()=>[...new Set(live().map(s=>s.routeShortName))].sort((a,b)=>(+a||999)-(+b||999));
const dirs =()=>[...new Set(live().filter(s=>s.routeShortName===line).map(s=>s.headsign))];
const disrupted=l=>all.some(s=>s.routeShortName===l && (s.cancelled||s.tripCancelled));

function runsFor(l,d){
  const now=Date.now();
  return live().filter(s=>s.routeShortName===l && s.headsign===d)
    .map(s=>({when:new Date(s.place.departure||s.place.scheduledDeparture),
              track:s.place.track||s.place.scheduledTrack||null, stop:s.stop}))
    .sort((a,b)=>a.when-b.when);
}

function drawChips(){
  const bar=$('lineBar');
  [...bar.querySelectorAll('.chip')].forEach(c=>c.remove());
  lines().forEach(l=>{
    const b=document.createElement('button');
    b.className='chip'; b.textContent=l;
    b.setAttribute('aria-pressed', String(l===line));
    if(disrupted(l)){ const d=document.createElement('i'); d.className='dot'; b.appendChild(d); }
    b.onclick=()=>{ line=l; dir=null; lastRuns=null; clearPin(); draw(); };
    bar.appendChild(b);
  });
}

function setMood(m){
  const bg=$('bg'), hero=$('hero');
  let a,b,c,d,h1,h2,h3;
  if(m<2){      a='#7A2420'; b='#4E1714'; c='#260D0C'; d='#0B0403'; h1='#E0523F'; h2='#C93A2A'; h3='#A82A1D'; }
  else if(m<5){ a='#7A5E20'; b='#4E3B14'; c='#261D0C'; d='#0B0703'; h1='#E0A62F'; h2='#C98C22'; h3='#A87418'; }
  else {        a='#2F7230'; b='#1B4A1C'; c='#0C2410'; d='#040B05'; h1='#58BC3E'; h2='#44A630'; h3='#2E8A22'; }
  bg.style.background=`linear-gradient(135deg,${a} 0%,${b} 28%,${c} 58%,${d} 100%)`;
  hero.style.background=`linear-gradient(135deg,${h1} 0%,${h2} 45%,${h3} 100%)`;
  document.querySelector('meta[name=theme-color]').setAttribute('content',d);
}

function draw(){
  const L=lines();
  if(!L.length){ fail('nothing running right now'); return; }
  if(!L.includes(line)) line = L.includes('4') ? '4' : L[0];
  const D=dirs();
  if(!D.includes(dir)) dir = D.find(x=>/Schlebusch/.test(x)) || D[0];

  drawChips();
  $('dirTxt').textContent='ri: '+shortName(dir);
  $('dirBtn').disabled = D.length<2;

  const runs=runsFor(line,dir);
  if(!runs.length){ fail('nothing scheduled right now'); return; }
  $('msg').hidden=true; $('hero').hidden=false; $('list').hidden=false;

  const now=Date.now();
  const m=Math.max(0,Math.round((runs[0].when-now)/60000));
  const el=$('mins');
  el.className='mins'+(String(m).length>1?' two':'');
  el.innerHTML='<span>'+m+'&prime;</span>';
  $('atTxt').textContent='at '+hhmm(runs[0].when);
  $('platTxt').textContent = runs[0].track ? 'Platform '+runs[0].track : '';
  $('stopName').textContent = runs[0].stop;
  setMood(m);

  drawRows(runs);
}

function drawRows(runs){
  const now=Date.now();
  const src = tab==='next' ? runs.slice(1,3) : (lastRuns||[]);
  $('tabNext').setAttribute('aria-selected', String(tab==='next'));
  $('tabLast').setAttribute('aria-selected', String(tab==='last'));
  if(tab==='last' && !lastRuns){ $('rows').innerHTML='<div class="empty">checking…</div>'; return; }
  if(!src.length){ $('rows').innerHTML='<div class="empty">nothing further today</div>'; return; }
  $('rows').innerHTML=src.map(s=>
    `<div class="row"><b>${hhmm(s.when)}</b><i></i><em>in ${Math.round((s.when-now)/60000)} min</em></div>`
  ).join('');
}

async function loadLast(){
  const d=new Date(); d.setHours(22,30,0,0);
  const res=await Promise.all(STOPS.map(async st=>{
    try{
      let id=null; try{ id=localStorage.getItem(stopKey(st)); }catch(e){}
      if(!id) id=await findStop(st);
      const j=await grab(url(id,60,d.toISOString()));
      return (j.stopTimes||[]).filter(s=>s.place).map(s=>({...s, stop:st.name}));
    }catch(e){ return []; }
  }));
  const rows=res.flat()
    .filter(s=>s.routeShortName===line && s.headsign===dir && !s.cancelled && !s.tripCancelled)
    .map(s=>({when:new Date(s.place.departure||s.place.scheduledDeparture)}))
    .sort((a,b)=>a.when-b.when);
  lastRuns = rows.length ? [rows[rows.length-1]] : [];
  drawRows(runsFor(line,dir));
}

function clearPin(){
  localStorage.removeItem('kvb');
  $('pinBtn').dataset.on='false'; $('pinTxt').textContent='Set default';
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
  try{ localStorage.setItem('kvb', JSON.stringify({line,dir})); }catch(e){}
  $('pinBtn').dataset.on='true'; $('pinTxt').textContent='Default set';
};
document.addEventListener('visibilitychange',()=>{ if(!document.hidden) load(); });
setInterval(load,30000);
readParams();
load();
