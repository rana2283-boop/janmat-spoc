// Candidate-only UI. Existing license/lock and server database remain authoritative.
const jmSpocUI={rows:null,filter:['','','','',''],booth:1,q:'',snapshot:null,loading:false,ownerReg:null};
const spocEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const spocMoney=v=>v==='—'?v:Number(v||0).toLocaleString('en-IN');
const spocKeys=BoothDirectory.keys;
const spocLabels=['Booth No','Polling Station','Building','Area Sr No','Polling Area'];
const spocTitle=v=>({home:'Booth SPOC',spoc:'Booth SPOC',analysis:'Polling Area Analysis',issues:'Pending Issues · Booth SPOC',birthday:'Birthday Wish · Booth SPOC',spocChat:'Message Chat Box',constituency:'Constituency Data'})[v];
const jmSpocSetup=new WeakMap();
// Only a CRM-issued replacement for this device and its trusted issuer is accepted.
const spocRenewals=new WeakMap();
async function spocRefreshPermit(reg,code,rejected){
 const current=()=>unlocked&&!locking&&!sample&&S===reg&&freshCode===code&&freshPermit?.token;
 if(!current())throw Error('Workspace changed');
 if(current()!==rejected)return;
 if(spocRenewals.has(reg))return spocRenewals.get(reg);
 const task=(async()=>{
  const res=await fetch('/api/access',{method:'POST',body:code,cache:'no-store',credentials:'omit',redirect:'error',signal:jmDeadline(9000)});
  if(!res.ok)throw Error('Server unavailable');
  const {issuer,token,removed}=await res.json();
  if(!current())throw Error('Workspace changed');
  if(removed)throw Error('revoked_account');
  if(!token||token===rejected)throw Error('refresh_required');
  if(current()!==rejected)return;
  jmPinAuthority(issuer);
  const next=await verifyPermit(token,code);
  if(!current())throw Error('Workspace changed');
  if(current()!==rejected)return;
  const persisted=await idb('put',freshTokenKey,next.token);
  if(!current())throw Error('Workspace changed');
  if(current()!==rejected)return;
  if(!put(freshTokenKey,next.token)&&!persisted)throw Error('Device storage unavailable');
  freshPermit=next;watchPermit();
 })();
 spocRenewals.set(reg,task);
 try{await task}finally{if(spocRenewals.get(reg)===task)spocRenewals.delete(reg)}
}
async function spocRequest(op,extra={},retry=true){
 if(!unlocked||locking||sample||!S||!freshPermit?.token)throw Error('Open an activated Candidate workspace first.');
 const reg=S,code=freshCode;
 if(!/^[a-f0-9]{64}$/.test(reg.spocOwnerKey||'')&&!jmSpocSetup.has(reg)){
  const pending=(async()=>{
   reg.spocOwnerKey=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
   try{if(!await jmSaveNow())throw Error('Save the local workspace before using SPOC.')}
   catch(e){delete reg.spocOwnerKey;throw e}
  })();
  jmSpocSetup.set(reg,pending)
 }
 const setup=jmSpocSetup.get(reg);
 if(setup){try{await setup}finally{if(jmSpocSetup.get(reg)===setup)jmSpocSetup.delete(reg)}}
 if(!unlocked||locking||S!==reg||freshCode!==code)throw Error('Workspace changed');
 const limited=['list','revision','inbox','area','birthdays','issues','create','update','assign','link'].includes(op);
 const permit=freshPermit.token;
 const response=await fetch('/api/spoc',{...(limited&&typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(9000)}:{}),method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'owner',code,key:reg.spocOwnerKey,permit,op,...extra})});
 if(response.status===404&&op!=='link')throw Error('The running JanMat server is out of date. Restart it from this folder.');
 const data=await response.json();
 if(!response.ok&&retry&&response.status===403&&/refresh_required/.test(data.error)){
  await spocRefreshPermit(reg,code,permit);
  if(S!==reg||code!==freshCode||!unlocked||locking)throw Error('Workspace changed');
  // Keep the original requestId so a lost response cannot create a second seat.
  return spocRequest(op,extra,false)
 }
 if(!response.ok&&op==='assign'&&data.error==='Unknown owner operation')throw Error('पुराना सर्वर चल रहा है। उसे बंद करके इसी फ़ोल्डर से Open-Booth-SPOC.bat चलाएँ।');
 if(!response.ok)throw Object.assign(Error(data.error||'Server unavailable'),{status:response.status});
 if(op==='list'&&(!Array.isArray(data.spocs)||!data.summary))throw Error('The assignment server returned incomplete data.');
 if(!unlocked||locking||S!==reg)throw Error('Workspace changed');return data
}
function spocSetRows(rows){
 if(!Array.isArray(rows)||!rows.length)throw Error('No polling areas. Please open the updated Candidate app.');
 jmSpocUI.rows=rows;jmSpocUI.byId=new Map(rows.map(row=>[row.id,row]));return rows
}
async function spocLoadRows(){
 if(jmSpocUI.rows)return jmSpocUI.rows;
 if(!jmSpocUI.catalogueRequest){
  jmSpocUI.catalogueRequest=BoothDirectory.load(spocEmbedded())
   .then(({rows,source})=>{
    jmSpocUI.catalogueSource=source;
    return spocSetRows(rows)
   }).finally(()=>{jmSpocUI.catalogueRequest=null});
 }
 return jmSpocUI.catalogueRequest
}
function spocStatus(root,msg){
 if(!root?.isConnected)return;
 const fallback=jmSpocUI.catalogueSource==='embedded';
 root.dataset.boothSource=jmSpocUI.catalogueSource||'loading';
 root.querySelector('[data-spoc-status]').textContent=msg+(fallback?' · '+spocLabel('Using the saved booth list','सहेजी गई बूथ सूची खुली है','ਸੁਰੱਖਿਅਤ ਬੂਥ ਸੂਚੀ ਖੁੱਲ੍ਹੀ ਹੈ'):'')
}
function spocTotals(rows,snapshot){const s=snapshot?.summary||{};const v=rows.reduce((a,r)=>{const x=s[r.id]||{};for(const k of ['families','members','notes','openIssues'])a[k]+=(x[k]||0);if(x.spocs)a.assigned++;return a},{families:0,members:0,notes:0,openIssues:0,assigned:0});
 const ids=new Set(rows.map(r=>r.id)),total=snapshot?.spocs.filter(s=>s.active&&s.areas.some(id=>ids.has(id))).length;
 return `<div class="jmSpocMetrics">${[['Booths',new Set(rows.map(r=>r.booth)).size],['Polling areas',rows.length],['Assigned areas',snapshot?v.assigned:'—'],['Active SPOCs',snapshot?total:'—'],['Families',snapshot?v.families:'—'],['Members',snapshot?v.members:'—'],['Open issues',snapshot?v.openIssues:'—']].map(([k,n])=>`<div><small>${k}</small><b>${spocMoney(n)}</b></div>`).join('')}</div>`}
function spocFilterRows(rows,filters=jmSpocUI.filter,query=jmSpocUI.q){
 const scoped=BoothDirectory.choices(rows,filters,4)
  .filter(row=>!filters[4]||filters[4]===row.id);
 return BoothDirectory.search(scoped,query)
}
function spocBrowse(root,mode,rows){
 const content=root.querySelector('[data-spoc-content]');
 // Keep the search input, keyboard and current cursor in place while results change.
 if(root.boothBrowser?.rows===rows){root.boothBrowser.refresh();return}
 const filters=['','','','',''];
 const title=spocLabel('Search by booth number, station, building or area','बूथ नंबर, केंद्र, भवन या क्षेत्र खोजें','ਬੂਥ ਨੰਬਰ, ਕੇਂਦਰ, ਇਮਾਰਤ ਜਾਂ ਇਲਾਕਾ ਲੱਭੋ');
 content.innerHTML=`<div data-booth-totals></div>
  <div class="jmSpocFilters jmDirFilters">${spocLabels.map((label,i)=>`<label>${label}<select data-spoc-filter="${i}"></select></label>`).join('')}</div>
  <div class="jmSpocActions jmBoothSearch">
   <input data-spoc-search type="search" maxlength="160" aria-label="${spocEsc(title)}" placeholder="${spocEsc(title)}">
   <button class="soft" type="button" data-spoc-clear>Clear filters</button>
   <button class="soft" type="button" data-spoc-csv>Export CSV</button>
   <span data-booth-count role="status"></span>
  </div>
  <div class="jmSpocTable jmBoothResults" tabindex="0" aria-label="Polling areas">
   <table><thead><tr>${spocLabels.map(k=>'<th scope="col">'+k+'</th>').join('')}<th scope="col">SPOCs</th><th scope="col">Families</th><th scope="col">Members</th><th scope="col">Open issues</th></tr></thead><tbody></tbody></table>
   <p data-no-results hidden>${spocLabel('No matching polling areas. Try clearing the filters.','कोई मतदान क्षेत्र नहीं मिला। फ़िल्टर हटाकर देखें।','ਕੋਈ ਇਲਾਕਾ ਨਹੀਂ ਮਿਲਿਆ। ਫਿਲਟਰ ਹਟਾਓ।')}</p>
  </div>`;
 const search=content.querySelector('[data-spoc-search]');
 const selects=[...content.querySelectorAll('[data-spoc-filter]')];
 const box=content.querySelector('.jmBoothResults'),body=box.querySelector('tbody');
 let visible=[],snapshot=null;
 function rebuild(start){
  for(let i=start;i<5;i++){
   const choices=BoothDirectory.choices(rows,filters,i);
   const options=new Map(choices.map(r=>i===4?[r.id,'B'+r.booth+' · '+r.serial+' · '+r.area]:[String(r[spocKeys[i]]),r[spocKeys[i]]]));
   selects[i].innerHTML=spocOption('',filters[i],spocLabel('All','सभी','ਸਾਰੇ'))+[...options].map(([value,label])=>spocOption(value,filters[i],label)).join('')
  }
 }
 function render(reset=false){
  snapshot=jmSpocUI.snapshot;
  const active=snapshot?.summary||{};
  visible=spocFilterRows(rows,filters,search.value);
  content.querySelector('[data-booth-totals]').innerHTML=spocTotals(visible,snapshot)+(mode==='analysis'&&snapshot?spocCharts(visible,snapshot):'');
  content.querySelector('[data-booth-count]').textContent=visible.length+' / '+rows.length+' '+spocLabel('areas','क्षेत्र','ਇਲਾਕੇ');
  content.querySelector('[data-no-results]').hidden=!!visible.length;
  body.innerHTML=visible.map(r=>{
   const x=active[r.id]||{};
   return `<tr data-area-id="${r.id}">
    <td data-label="Booth No"><button class="text" type="button" data-spoc-booth="${r.booth}">${r.booth} ›</button></td>
    <td data-label="Polling Station">${spocEsc(r.station)}</td><td data-label="Building">${spocEsc(r.building)}</td><td data-label="Area Sr No">${r.serial}</td><td data-label="Polling Area">${spocEsc(r.area)}</td>
    <td data-label="SPOCs">${snapshot?x.spocs||0:'—'}</td><td data-label="Families">${snapshot?x.families||0:'—'}</td><td data-label="Members">${snapshot?x.members||0:'—'}</td>
    <td data-label="Open issues">${snapshot?`<button class="soft" type="button" data-spoc-area="${r.id}">${x.openIssues||0} · Details ›</button>`:'—'}</td></tr>`
  }).join('');
  if(reset)box.scrollTop=0
 }
 function pick(i,value){
  filters[i]=value;filters.fill('',i+1);rebuild(i+1);render(true)
 }
 selects.forEach((select,i)=>select.onchange=()=>pick(i,select.value));
 search.oninput=()=>render(true);
 content.querySelector('[data-spoc-clear]').onclick=()=>{
  search.value='';filters.fill('');rebuild(0);render(true);search.focus({preventScroll:true})
 };
 body.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.spocBooth){selects[0].value=b.dataset.spocBooth;pick(0,b.dataset.spocBooth)}
  if(b.dataset.spocArea)spocAreaDialog(b.dataset.spocArea)
 };
 content.querySelector('[data-spoc-csv]').onclick=()=>{
  const cell=v=>'"'+String(v??'').replace(/"/g,'""').replace(/^[=+@-]/,"'$&")+'"';
  const data=[spocLabels.concat(['SPOCs','Families','Members','Open issues']),...visible.map(r=>{
   const x=snapshot?.summary[r.id]||{};
   return spocKeys.map(k=>r[k]).concat(snapshot?[x.spocs||0,x.families||0,x.members||0,x.openIssues||0]:['','','',''])
  })].map(row=>row.map(cell).join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\ufeff'+data],{type:'text/csv'}));
  a.download='Kalka-Polling-Areas.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
 };
 root.boothBrowser={rows,refresh(){if(snapshot!==jmSpocUI.snapshot)render()}};
 rebuild(0);render()
}
async function spocAreaDialog(id,offset=0){
 try{const row=jmSpocUI.rows.find(r=>r.id===id),data=await spocRequest('area',{area:id,offset});const who=i=>data.spocs.find(s=>s.id===i)?.profile.name||'Archived SPOC';
 const list=data.entries.map(e=>{const b=e.body;return `<section class="jmSpocRecord"><b>${spocEsc(e.kind==='family'?b.head:b.type)} · ${spocEsc(who(e.spoc))}</b><small>${spocEsc(new Date(e.updated).toLocaleString())}</small>${e.kind==='family'?`<p>House: ${spocEsc(b.house)} · ${spocEsc(b.phone)} · ${b.members.length} members ${b.noMessages?' · Do not contact':''}</p><p>${spocEsc(b.address)}</p><details><summary>Family members</summary>${b.members.map(m=>`<p>${spocEsc(m.name)} · ${spocEsc(m.relation)} · Age ${spocEsc(m.age)} · ${spocEsc(m.gender)} · ${spocEsc(m.phone)} · ${spocEsc(m.education)} · ${spocEsc(m.occupation)} · ${spocEsc(m.dob)} ${b.noMessages?"":spocSocial(m.social)}</p>`).join('')}</details><p>${spocEsc(b.notes)}</p>`:`<p>${spocEsc(b.text)} · ${spocEsc(b.status||(b.done?'Done':'Open'))}</p>`}</section>`}).join('');
 const assigned=data.spocs.filter(s=>s.active&&s.areas.includes(id));const d=modal('Booth '+row.booth+' · Area '+row.serial,`<div class="stack"><b>${spocEsc(row.area)}</b><small>${spocEsc(row.station)} · ${spocEsc(row.building)}</small><p>Assigned SPOCs: ${spocEsc(data.spocs.filter(s=>s.active&&s.areas.includes(id)).map(s=>s.profile.name).join(', ')||'None')}</p><button type="button" class="p" data-area-assign ${data.spocs.filter(s=>s.active).length>=20?'disabled':''}>＋ Assign SPOC to this area</button><div class="stack">${assigned.map(s=>`<div class="jmSpocActions"><b>${spocEsc(s.profile.name)}</b><button type="button" class="soft" data-area-link="${s.id}">${s.linkPending?generateLabel():viewLabel()}</button><button type="button" class="soft" data-area-chat="${s.id}">Chat</button></div>`).join('')}</div>${list||'<p>No submitted entries yet.</p>'}<div class="jmSpocActions">${offset?'<button data-prev>Previous</button>':''}${data.more?'<button data-next>Next</button>':''}</div></div>`,'',true);d.querySelector('[data-area-assign]').onclick=()=>{
  const root=document.querySelector('[data-spoc-mode]');if(!root||!jmSpocUI.snapshot)return;
  d.close();spocEditDialog(null,root,jmSpocUI.rows.filter(r=>r.booth===row.booth),row)
 };
 for(const b of d.querySelectorAll("[data-area-link]"))b.onclick=()=>spocGetLink(b.dataset.areaLink,b,document.querySelector('[data-spoc-mode="spoc"]'));
 for(const btn of d.querySelectorAll('[data-prev],[data-next]'))btn.onclick=()=>{d.close();spocAreaDialog(id,offset+(btn.hasAttribute('data-next')?250:-250))};
 for(const b of d.querySelectorAll("[data-area-chat]"))b.onclick=()=>spocChatDialog(assigned.find(s=>s.id===b.dataset.areaChat))
 }catch(e){toast(e.message)}
}
function spocChatDialog(spoc){const d=modal('Chat · '+spoc.profile.name+' · Booth '+spoc.booth,`<div class="stack"><div class="jmSpocChat" data-messages></div><form class="jmSpocActions"><input name="message" maxlength="2000" required placeholder="Message"><button type="submit" class="p">Send</button></form><small role="status" data-chatstatus></small></div>`,'',true);
 const box=d.querySelector('[data-messages]'),form=d.querySelector('form'),status=d.querySelector('[data-chatstatus]');let busy=false,after=0;async function refresh(message,clientId){if(busy||!d.open)return;busy=true;try{const data=await spocRequest('chat',{id:spoc.id,after,...(message?{message,clientId}:{})});for(const m of data.messages){const item=document.createElement('div');item.className='jmSpocMessage '+(m.side!=='spoc'?'mine':'');item.textContent=(m.side==='candidate'?'You':m.side==='broadcast'?'Broadcast':spoc.profile.name)+' · '+new Date(m.created).toLocaleString()+'\n'+m.text;box.append(item);after=Math.max(after,m.seq)}box.scrollTop=box.scrollHeight;status.textContent='Synced';return true}catch(e){status.textContent=e.message;return false}finally{busy=false}}
 let pending=null;form.onsubmit=async ev=>{ev.preventDefault();const message=form.elements.message.value;if(busy)return;pending=pending?.message===message?pending:{message,id:crypto.randomUUID()};if(await refresh(message,pending.id)){form.reset();pending=null}};refresh();const timer=setInterval(()=>{if(!d.open||!unlocked||locking){clearInterval(timer);return}refresh()},4000)
}

const spocRow=id=>jmSpocUI.byId?.get(id)??jmSpocUI.rows.find(r=>r.id===id);
const spocAreas=ids=>ids.map(id=>{const r=spocRow(id);return r?'Sr '+r.serial+' · '+r.area:id}).join(' / ');
const spocStamp=ts=>new Date(ts).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
const spocOption=(value,current,label=value)=>`<option value="${spocEsc(value)}" ${String(current)===String(value)?'selected':''}>${spocEsc(label)}</option>`;
function spocSocial(value){
 try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password)return `<a href="${spocEsc(url.href)}" target="_blank" rel="noreferrer noopener">Social profile ↗</a>`}catch{}
 return ''
}
function spocCharts(rows,snapshot){
 const palette=['#d47b30','#326dc9','#239782','#c99a20','#805ac5','#577082','#a5b3bc'];
 function chart(key,title,names){
  const values=names.map(name=>rows.reduce((n,r)=>n+(snapshot.summary[r.id]?.[key]?.[name]||0),0));
  const total=values.reduce((a,b)=>a+b,0);
  let angle=0;
  const stops=values.map((v,i)=>{const start=angle;angle+=total?v/total*360:0;return palette[i]+' '+start+'deg '+angle+'deg'}).join(',');
  const list=names.map((name,i)=>`<div class="jmSpocStat"><i style="background:${palette[i]}"></i><span>${name}</span><b>${spocMoney(values[i])}</b><small>${total?Math.round(values[i]*100/total):0}%</small>${key==='gender'?`<meter value="${values[i]}" max="${total||1}"></meter>`:''}</div>`).join('');
  return `<section class="jmSpocRecord"><h3>${title}</h3>${total?`<div class="jmSpocPlot">${key==='party'?`<div class="jmSpocRing" aria-hidden="true" style="background:conic-gradient(${stops})"><b>${spocMoney(total)}</b></div>`:''}<div>${list}</div></div>`:'<p>No family members in this selection.</p>'}</section>`
 }
 return `<div class="jmSpocCards">${chart('party','Party preference',['BJP','Congress','AAP','JJP','INLD','Other/Undecided','Not provided'])}${chart('gender','Gender',['Male','Female','Other','Not provided'])}</div><small>Members include family heads. Preferences are voluntary, self-reported responses. These figures are separate from election results.</small>`
}
// Public booth directory and private assignments have independent load states.
const spocLabel=(en,hi,pa)=>typeof jmTexts==='function'?jmTexts(en,hi,pa):typeof t==='function'?t(en,hi):en;
const assignLabel=()=>spocLabel('Assign Booth','बूथ सौंपें','ਬੂਥ ਸੌਂਪੋ');
const generateLabel=()=>spocLabel('Generate App Link','ऐप लिंक बनाएँ','ਐਪ ਲਿੰਕ ਬਣਾਓ');
const viewLabel=()=>spocLabel('View App Link','ऐप लिंक देखें','ਐਪ ਲਿੰਕ ਵੇਖੋ');
function spocMenu(mode){
 if(mode==='home')return `<div class="jmSpocQuick"><button class="p" type="button" onclick="nav('spoc')">Booth SPOC →</button><button class="soft" type="button" onclick="nav('constituency')">Constituency Data</button></div>`;
 if(mode!=='spoc')return '';
 return `<nav class="jmSpocMenu" aria-label="Booth SPOC menu">
  <button class="p" type="button" data-show-profile>SPOC Profile</button>
  <button class="soft" type="button" data-generate-menu><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7 .2l4-4a5 5 0 0 0-7-7L12 4M14 11a5 5 0 0 0-7-.2l-4 4a5 5 0 0 0 7 7l2-2"/></svg>${generateLabel()}</button>
  <button class="soft" type="button" data-directory>Booth & area list</button>
  <button class="soft" type="button" data-assigned>Assigned SPOCs & links</button>
  <button class="soft" type="button" onclick="nav('issues')">Pending Issues</button>
  <button class="soft" type="button" onclick="nav('spocChat')">Message Chat Box</button>
  <button class="soft" type="button" onclick="nav('birthday')">Birthday Wish</button>
  <button class="soft" type="button" onclick="nav('analysis');spocAnalysis()">Analysis</button>
  <button class="soft" type="button" onclick="nav('constituency')">Constituency Data</button>
 </nav>`
}
function spocEmbedded(){
 if(typeof jmSpocCatalogue==='undefined'||!Array.isArray(jmSpocCatalogue)||!jmSpocCatalogue.length)return null;
 return jmSpocCatalogue
}
function spocShell(mode){
 const rows=jmSpocUI.rows||spocEmbedded();
 const quick=mode==='home'?spocMenu(mode):'';
 const prefill=mode==='spoc'&&rows?spocDirectory(rows,{},null):'';
 return `<section class="card stack jmSpoc" data-spoc-mode="${mode}"><div class="jmSpocHead"><div><small>Kalka · AC 01 · 2026</small><h2>${spocTitle(mode)}</h2></div>${quick}<button type="button" class="soft" data-spoc-refresh>↻ Refresh</button></div>${mode==='spoc'?spocMenu(mode):''}<div data-spoc-status role="status">${prefill?'Booth list ready · Connecting to assignments…':'Loading polling-area data…'}</div>${mode==='spoc'?spocProfileMarkup(null,true)+'<section data-profile-drafts hidden></section>':''}<div data-spoc-content>${prefill}</div></section>`
}
function spocDirectory(rows,root,snap){
 const f=root.areaFilters??=['','','','',''];
 const matches=(r,n=5)=>f.slice(0,n).every((v,i)=>!v||(i===4?r.id:String(r[spocKeys[i]]))===v);
 const filtered=BoothDirectory.search(rows.filter(r=>matches(r)),root.areaQuery);
 const booths=new Set(rows.map(r=>r.booth));
 const chosen=f[0]?Number(f[0]):null;
 const drops=spocKeys.map((k,i)=>{
  // Area names disambiguate repeated station/serial values using the stable row id.
  const choices=rows.filter(r=>matches(r,i));
  const unique=new Map(choices.map(r=>[i===4?r.id:String(r[k]),i===4?(chosen?'':'B'+r.booth+' · ')+r.serial+' · '+r.area:String(r[k])]));
  const first=i===0?'All '+booths.size+' booths':spocLabel('All','सभी','ਸਾਰੇ');
  return `<label>${spocLabels[i]}<select data-dir-filter="${i}">${spocOption('',f[i],first)}${[...unique].map(([v,name])=>spocOption(v,f[i],name)).join('')}</select></label>`
 }).join('');
 const live=snap!==null,people=new Map(),counts=new Map();
 for(const s of snap?.spocs||[]){
  if(!s.active)continue;
  counts.set(s.booth,(counts.get(s.booth)||0)+1);
  for(const id of s.areas){if(!people.has(id))people.set(id,[]);people.get(id).push(s.profile.name)}
 }
 const count=chosen&&live?counts.get(chosen)||0:0,quota=chosen&&live?count+' / 20 active SPOCs in Booth '+chosen:'Up to 20 active SPOCs per booth';
 const start=root.areaStart&&root.areaStart<filtered.length?root.areaStart:0;
 const shown=filtered.slice(start,start+25);
 const cols=[...spocLabels,'Assigned SPOCs','Families / Members','Open issues','Actions'];
 const body=shown.map(r=>{
  const stats=snap?.summary[r.id],members=people.get(r.id)||[],full=(counts.get(r.booth)||0)>=20;
  const values=[`<button class="text" type="button" data-pick-booth="${r.booth}">${r.booth} ›</button>`,spocEsc(r.station),spocEsc(r.building),r.serial,spocEsc(r.area),!live?'—':spocEsc(members.join(', ')||'Unassigned'),live?(stats?.families||0)+' / '+(stats?.members||0):'—',live?stats?.openIssues||0:'—',
  `<div class="jmDirButtons"><button class="soft" type="button" data-pick-area="${r.id}">${live?'Details':'View area'}</button><button type="button" class="p" data-assign-row="${r.id}">${full?'View quota':assignLabel()}</button></div>`];
  return `<tr>${values.map((v,i)=>`<td data-label="${cols[i]}">${v}</td>`).join('')}</tr>`
 }).join('');
 root.directoryRows=filtered;
 return `<div class="jmDir" data-dir>
  <div class="jmSpocHead"><div><h3>${booths.size} booths · ${rows.length} polling areas</h3><small>${quota}</small></div>
   <button type="button" class="p" data-spoc-add>＋ ${assignLabel()}</button>
  </div>
  <div class="jmSpocFilters jmDirFilters">${drops}</div>
  <div class="jmSpocActions"><input type="search" maxlength="120" aria-label="Search polling areas" data-dir-search value="${spocEsc(root.areaQuery||'')}" placeholder="Search booth, station, building or area"><button class="soft" type="button" data-dir-clear>Show all booths</button><b>${filtered.length} ${filtered.length===1?'area':'areas'}</b></div>
  <div class="jmSpocTable jmDirTable"><table><thead><tr>${cols.map(v=>`<th>${v}</th>`).join('')}</tr></thead><tbody>${body||'<tr><td colspan="9">No matching area. Clear the filters to show all booths.</td></tr>'}</tbody></table></div>
  <div data-dir-page class="jmSpocActions"></div>
 </div>`
}
function spocDirSelect(root,rows,index,value){
 const f=root.areaFilters??=['','','','',''];
 f[index]=value;f.fill('',index+1);
 if(index===0){root.all=!value;root.start=0;root.findValue='';root.areaQuery=''}
 if(index===4&&value){
  const r=rows.find(r=>r.id===value);if(r){root.areaFilters=[String(r.booth),r.station,r.building,String(r.serial),r.id];root.all=false;root.start=0}
 }else if(value){
  const match=rows.filter(r=>f.slice(0,index+1).every((v,i)=>!v||String(r[spocKeys[i]])===v));
  for(let i=index+1;i<5&&match.length;i++){
   const first=match[0][spocKeys[i]];
   if(i===4?match.length>1:match.some(row=>row[spocKeys[i]]!==first))break;
   f[i]=i===4?match[0].id:String(first)
  }
 }
 root.areaStart=0;
 if(root.areaFilters[0])jmSpocUI.booth=+root.areaFilters[0]
}
function spocRoster(root,rows){
 const content=root.querySelector('[data-spoc-content]'),snapshot=jmSpocUI.snapshot;
 content.innerHTML=spocDirectory(rows,root,snapshot)+`<section class="jmDirRoster" data-links><h3>Assigned SPOCs & app links</h3>
 ${snapshot?`<div class="jmSpocActions"><select data-scope aria-label="Assignment list">${root.areaFilters[0]?'<option value="booth">Booth '+Number(root.areaFilters[0])+'</option>':''}<option value="all">All booths</option></select><input type="search" data-find placeholder="Find name, number or area" maxlength="100"></div><div data-roster class="jmSpocCards"></div><div data-rosterpage class="jmSpocActions"></div>`:'<p>Live assignments are unavailable. The booth list above remains available.</p>'}
 </section>`;
 const focus=selector=>content.querySelector(selector)?.scrollIntoView({behavior:'smooth',block:'start'});
 root.querySelector('[data-directory]').onclick=()=>focus('[data-dir]');
 root.querySelector('[data-assigned]').onclick=()=>focus('[data-links]');
 const choose=(i,v)=>{spocDirSelect(root,rows,i,v);spocRoster(root,rows)};
 for(const el of content.querySelectorAll('[data-dir-filter]'))el.onchange=()=>choose(+el.dataset.dirFilter,el.value);
 content.querySelector('[data-dir-clear]').onclick=()=>choose(0,'');
 const input=content.querySelector('[data-dir-search]');
 input.oninput=()=>{
  clearTimeout(root.searchTimer);
  root.searchTimer=setTimeout(()=>{
   if(!input.isConnected)return;
   const cursor=input.selectionStart,focused=document.activeElement===input;
   root.areaStart=0;root.areaQuery=input.value.trimStart();spocRoster(root,rows);
   if(focused){const next=content.querySelector('[data-dir-search]');next.focus({preventScroll:true});next.setSelectionRange(cursor,cursor)}
  },180)
 };
 const assign=r=>{
  if(!r){toast('Select a polling area first.');return}
  root.profileController?.assignRow(r)
 };
 content.querySelector('[data-spoc-add]').onclick=()=>assign(root.directoryRows[0]);
 for(const b of content.querySelectorAll('[data-pick-booth]'))b.onclick=()=>{choose(0,b.dataset.pickBooth);focus('[data-dir]')};
 for(const b of content.querySelectorAll('[data-assign-row]'))b.onclick=()=>assign(spocRow(b.dataset.assignRow));
 for(const b of content.querySelectorAll('[data-pick-area]'))b.onclick=()=>{
  const id=b.dataset.pickArea;
  if(snapshot)return spocAreaDialog(id);
  const r=spocRow(id);modal('Booth '+r.booth+' · Sr '+r.serial,`<div class="stack">${spocKeys.map((k,i)=>`<div><b>${spocLabels[i]}</b><p>${spocEsc(r[k])}</p></div>`).join('')}</div>`)
 };
 const offset=root.areaStart||0;
 spocPager(content.querySelector('[data-dir-page]'),offset,25,root.directoryRows.length,start=>{root.areaStart=start;spocRoster(root,rows);focus('[data-dir]')});
 if(!snapshot)return;
 const spocs=snapshot.spocs.filter(s=>s.booth===Number(root.areaFilters[0]));

 const list=content.querySelector('[data-roster]'),find=content.querySelector('[data-find]'),scope=content.querySelector('[data-scope]'),page=content.querySelector('[data-rosterpage]');
 scope.value=root.all||!root.areaFilters[0]?'all':'booth';find.value=root.findValue||'';
 function draw(start=0){
  root.all=scope.value==='all';root.findValue=find.value;root.start=start;
  const q=find.value.trim().toLowerCase(),filtered=(root.all?snapshot.spocs:spocs).filter(s=>!q||[s.profile.name,s.profile.phone,s.booth,spocAreas(s.areas)].join(' ').toLowerCase().includes(q));
  list.innerHTML=filtered.slice(start,start+30).map(s=>`<article class="jmSpocRecord"><div class="jmSpocHead"><b>${spocEsc(s.profile.name)}</b><span class="jmSpocTag">${s.active?'Active':'Revoked'}</span></div>
   <small>${spocEsc(s.profile.phone)} · DOB ${spocEsc(s.profile.dob||'—')}</small>
   <p><b>Booth ${s.booth} · ${spocEsc(spocRow(s.areas[0]).station)}</b><br>${spocEsc(spocAreas(s.areas))}</p>
   <small>${s.linkPending?spocLabel('Booth assigned · Link pending','बूथ सौंपा गया · लिंक बनाना बाकी है','ਬੂਥ ਸੌਂਪਿਆ · ਲਿੰਕ ਬਾਕੀ ਹੈ'):s.lastSeen?'Last seen '+spocEsc(spocStamp(s.lastSeen)):'Not opened yet'}</small>
   <button type="button" class="soft" data-view="${s.id}">View SPOC Profile</button>
   ${s.active?`<div class="jmSpocActions"><button type="button" class="p" data-link="${s.id}">${s.linkPending?generateLabel():viewLabel()}</button><button class="soft" data-chat="${s.id}">Chat</button><button class="soft" data-edit="${s.id}">Edit profile / areas</button>${s.linkPending?'':`<button class="text" data-rotate="${s.id}">Replace link</button>`}<button class="text" data-revoke="${s.id}">Revoke</button></div>`:''}</article>`).join('')||(snapshot.spocs.length?'<p>No matching SPOCs in this selection.</p>':'<p>No SPOCs assigned yet. Select a polling area above and press Assign Booth.</p>');
  spocPager(page,start,30,filtered.length,draw)
 }
 find.oninput=scope.onchange=()=>draw();draw(root.start||0);
 list.onclick=async ev=>{
  const b=ev.target.closest('button');if(!b)return;
  const [key,id]=Object.entries(b.dataset)[0],s=snapshot.spocs.find(s=>s.id===id);
  if(key==='view')return spocViewProfile(s);
  if(key==='link')return spocGetLink(id,b,root);
  if(key==='chat')return spocChatDialog(s);
  if(key==='edit')return spocEditDialog(s,root,rows.filter(r=>r.booth===s.booth));
  if(!confirm(key==='rotate'?'Replace this link? The previous link and connected devices will lose access.':'Revoke access for '+s.profile.name+'? Existing records will remain.'))return;
  try{const result=await spocRequest(key,{id});if(result.key)spocLinkDialog(result);spocMount(root)}catch(e){toast(e.message)}
 }
}
// The editor is a persistent sibling of the directory. A refresh must never replace a partially filled form.
const spocFields=[
 ['name','SPOC Name','text',120,true],['dob','Date of Birth','date',10,true],['phone','WhatsApp Mobile No','tel',30,true],
 ['gender','Gender','text',30],['address','Full address','text',500],['education','Education','text',120],
 ['occupation','Occupation','text',120],['email','Email','email',180],['notes','Other biodata / notes','text',1000]
];
function spocProfileMarkup(person,embedded=false){
 const p=person?.profile||{};
 const fields=spocFields.map(([k,label,type,max,required])=>`<label>${label}${required?' *':''}<input type="${type}" name="${k}" value="${spocEsc(p[k])}" maxlength="${max}" ${required?'required':''} ${k==='phone'?'inputmode="tel" placeholder="10-digit number"':k==='dob'?'min="1900-01-01" max="'+new Date(Date.now()+19800000).toISOString().slice(0,10)+'"':''}></label>`).join('');
 const title=person?'Edit SPOC Profile':'SPOC Profile';
 return `<form class="jmSpocEditor jmProfileForm" autocomplete="off" data-profile-form>
  <div class="jmSpocHead"><h3>${title}</h3><small>* Required · ज़रूरी जानकारी</small></div>
  <div class="jmSpocFilters jmBio">${fields}</div>
  <div class="jmSpocHead"><h3>Booth & polling area</h3><b data-quota></b></div>
  <div class="jmSpocFilters jmAssignment">${spocLabels.map((label,i)=>`<label>${label} *<select required data-step="${i}" ${person&&i===0?'disabled':''}></select></label>`).join('')}</div>
  <small>Choose the main area above. Tick more areas below if needed. · एक ही बूथ के कई एरिया चुन सकते हैं।</small>
  <div data-assign class="jmAreaChecks"></div>
  <div class="jmSpocActions">
   <button class="p" type="submit" data-profile-submit>${person?'Save profile changes':assignLabel()}</button>
   ${embedded?'<button type="button" class="soft" data-draft>Save draft</button><button type="button" class="text" data-clear-profile>Clear form</button>':''}
  </div>
  <div role="status" aria-live="polite" data-profile-result></div>
  <p role="alert" data-error></p>
 </form>`
}
function spocReason(msg){
 const s=String(msg||'');
 const suffix=typeof freshCode==='string'&&freshCode?' · Device …'+freshCode.slice(-6):'';
 const guidance={
  empty_office:'इस कार्यालय में लाइसेंस नहीं मिला। पुराना खाता है तो सर्वर बंद करके Repair-Candidate.bat चलाएँ और पुराने कार्यालय का बैकअप चुनें।',
  different_installation:'इस सर्वर पर आपका डिवाइस दर्ज नहीं है। पुराने ब्राउज़र और उसी पते से खोलें। पुराने सर्वर का बैकअप लगाने के लिए Repair-Candidate.bat चलाएँ।',
  pending_approval:'आपका पंजीकरण मिल गया। IT Master CRM से इसी डिवाइस का आवेदन सक्रिय करें।',
  expired_account:'लाइसेंस की अवधि पूरी हो गई है। CRM से नवीनीकरण करें।',
  blocked_account:'इस खाते की पहुँच रोकी गई है। IT Master से खाते की स्थिति जाँचें।',
  revoked_account:'यह लाइसेंस वापस लिया गया है। IT Master से अनुमति लें।',
  refresh_required:'इस डिवाइस का नया लाइसेंस सत्यापित नहीं हुआ। उसी कार्यालय से कनेक्शन जाँचें और फिर प्रयास करें।'
 };
 for(const [code,text] of Object.entries(guidance))if(s.includes(code))return text+suffix;
 if(/licen[cs]e not active|licen[cs]e inactive/i.test(s))return 'इस सर्वर पर Candidate लाइसेंस सक्रिय नहीं मिला। पुराने खाते का सही licenses.sqlite बैकअप और CRM में सक्रिय स्थिति जाँचें।';
 if(/key mismatch/i.test(s))return 'इस खाते की SPOC कुंजी मेल नहीं खाई। उसी ब्राउज़र प्रोफ़ाइल और मूल Candidate रजिस्टर का बैकअप इस्तेमाल करें।';
 if(/initial setup/i.test(s))return 'पहली बार मुख्य कंप्यूटर पर Open-Booth-SPOC.bat से सेटअप करें।';
 if(/failed to fetch|timeout|timed out|network error|fetch failed|cannot reach|server unavailable|unexpected token/i.test(s))return 'सर्वर से संपर्क नहीं हुआ। Open-Booth-SPOC.bat से सर्वर चलाकर Refresh दबाएँ।';
 if(/maximum 20/i.test(s))return 'इस बूथ पर 20 सक्रिय SPOC हैं। कोई दूसरा बूथ चुनें या पहले एक पुराना असाइनमेंट हटाएँ।';
 if(/local workspace|storage/i.test(s))return 'Candidate रजिस्टर सेव नहीं हो सका। डिवाइस स्टोरेज और खुले हुए दूसरे टैब जाँचें।';
 return s||'Please reconnect to the Candidate server.'
}
function spocViewProfile(person){
 const record=person.profile;
 const details=spocFields.map(([k,l])=>`<div><small>${l}</small><b>${spocEsc(record[k]||'—')}</b></div>`).join('');
 const first=spocRow(person.areas[0]);
 modal('SPOC Profile · '+record.name,`<div class="jmProfileView">${details}</div><section class="jmSpocArea"><b>Booth ${person.booth} · ${spocEsc(first.station)}</b><p>${spocEsc(first.building)}</p><p>${spocEsc(spocAreas(person.areas))}</p><small>${person.active?'Active':'Revoked'}</small></section>`,'',true)
}
function spocLocalProfiles(){
 if(typeof S==='undefined'||!S||!unlocked||locking)return [];
 return Array.isArray(S.spocProfileDrafts)?S.spocProfileDrafts:[]
}
async function spocWriteDrafts(next){
 if(!unlocked||locking||!S)throw Error('Unlock the Candidate register first.');
 const reg=S,before=reg.spocProfileDrafts;
 if(!sample&&(!freshPermit?.token||!freshStillActive()))throw Error('Open an active Candidate register.');
 reg.spocProfileDrafts=next;
 try{
  if(!sample&&!(await jmSaveNow()))throw Error('Could not save to local workspace');
  if(S!==reg||!unlocked||locking)throw Error('Workspace changed')
 }catch(e){reg.spocProfileDrafts=before;throw e}
}
async function spocKeepDraft(payload,pending){
 const list=spocLocalProfiles(),row={...payload,pending:!!pending};
 await spocWriteDrafts([row,...list.filter(d=>d.requestId!==row.requestId)])
}
function spocShowDrafts(root){
 const target=root.querySelector('[data-profile-drafts]');if(!target)return;
 const drafts=spocLocalProfiles();
 target.hidden=!drafts.length;
 target.innerHTML=drafts.length?`<h3>${sample?'Practice profiles':'Saved on this device'} · ${drafts.length}</h3><div class="jmSpocCards">${drafts.map((d,i)=>`<article class="jmSpocRecord"><b>${spocEsc(d.profile.name)} · Booth ${spocEsc(d.booth)}</b><small>${spocEsc(spocAreas(d.areas))}</small><p>${sample?'Practice only':d.pending?'Pending confirmation · No verified link yet':'Draft · Not assigned'}</p><div class="jmSpocActions"><button type="button" class="soft" data-load-draft="${i}">Edit profile</button>${sample?'':`<button class="p" type="button" data-sync-draft="${i}">Assign & sync</button>`}<button type="button" class="text" data-drop-draft="${i}">Remove draft</button></div></article>`).join('')}</div>`:'';
 target.onclick=async e=>{
  const b=e.target.closest('button');if(!b)return;
  const d=drafts[Number(b.dataset.loadDraft??b.dataset.syncDraft??b.dataset.dropDraft)];if(!d)return;
  if(b.hasAttribute('data-drop-draft')){
   if(!confirm('Remove this local profile draft? Any confirmed live assignment will remain.'))return;
   try{await spocWriteDrafts(spocLocalProfiles().filter(x=>x.requestId!==d.requestId));spocShowDrafts(root)}
   catch(err){toast(spocReason(err.message))}return
  }
  if(!root.profileController?.load(d))return;
  if(b.hasAttribute('data-sync-draft'))root.profileController.submit()
 }
}
function spocOpenProfile(root,row){
 const ui=root.profileController;if(!ui)return;
 if(row)ui.choose(row);
 ui.focus()
}
function spocInitProfile(root){
 const form=root.querySelector('[data-profile-form]');
 if(!form?.querySelector('[data-step]')||root.profileController)return;
 root.profileController=spocBindProfile(form,root,null,jmSpocUI.rows[0],null);
 root.querySelector('[data-show-profile]').onclick=()=>spocOpenProfile(root);
 root.querySelector('[data-generate-menu]').onclick=()=>spocLinkPicker(root);
 spocShowDrafts(root)
}
function spocEditDialog(spoc,root,rows,preferred=null){
 if(!spoc&&root.profileController)return spocOpenProfile(root,preferred||rows[0]);
 const d=modal(spoc?'Edit SPOC · Booth '+rows[0].booth:'Assign Booth SPOC',spocProfileMarkup(spoc),'',true);
 return spocBindProfile(d.querySelector('form'),root,spoc,spoc?spocRow(spoc.areas[0]):preferred||rows[0],d)
}
function spocBindProfile(form,root,spoc,initial,dialog){
 const steps=[...form.querySelectorAll('[data-step]')],checks=form.querySelector('[data-assign]'),submit=form.querySelector('[type=submit]');
 const error=form.querySelector('[data-error]'),result=form.querySelector('[data-profile-result]'),quota=form.querySelector('[data-quota]');
 let busy=false,requestId='',dirty=false,chosen=initial;
 const ids=()=>[...checks.querySelectorAll('input')].filter(x=>x.checked).map(x=>x.value);
 const active=()=>jmSpocUI.snapshot?.spocs.filter(s=>s.active&&s.booth===chosen.booth).length;
 function refresh(){
  const count=active();
  quota.textContent=count==null?'Booth '+chosen.booth+' · Max 20 active SPOCs':count+' / 20 active'+(count>=20?' · Booth full':'');
  if(!dialog)submit.textContent=sample?assignLabel()+' · Practice':assignLabel()
 }
 function choose(row,selected=[row.id]){
  chosen=row;
  const selectedValues=spocKeys.map(key=>String(row[key]));
  const boothRows=jmSpocUI.rows.filter(r=>r.booth===row.booth);
  steps.forEach((el,i)=>{
   const key=spocKeys[i];
   const allowed=BoothDirectory.choices(jmSpocUI.rows,selectedValues,i);
   const values=new Set(allowed.map(r=>String(r[key])));
   el.innerHTML=[...values].map(value=>spocOption(value,selectedValues[i],i===4?row.serial+' · '+value:value)).join('');
  });
  checks.innerHTML=boothRows.map(r=>`<label class="jmSpocCheck"><input type="checkbox" name="area" value="${r.id}" ${selected.includes(r.id)?'checked':''}><span><b>${r.serial}</b> · ${spocEsc(r.area)}</span></label>`).join('');
  refresh()
 }
 steps.forEach((el,i)=>el.onchange=()=>{
  const next=BoothDirectory.choices(jmSpocUI.rows,steps.map(step=>step.value),i+1)[0];
  if(!next){choose(chosen,ids());return}
  const extra=next.booth===chosen.booth?ids().filter(x=>x!==chosen.id):[];
  choose(next,[...new Set([next.id,...extra])]);dirty=true
 });
 choose(initial,spoc?.areas||[initial.id]);
 const nameField=k=>form.querySelector('[name="'+k+'"]');
 const focus=()=>{form.scrollIntoView({block:'start',behavior:'smooth'});nameField('name').focus({preventScroll:true})};
 const clear=()=>{
  form.reset();dirty=false;requestId='';error.textContent='';result.textContent='';choose(chosen)
 };
 const load=d=>{
  if(busy||dirty&&!confirm('Replace the details in this form with the selected draft?'))return false;
  const row=spocRow(d.areas[0]);if(!row)return false;
  for(const [key] of spocFields)nameField(key).value=d.profile[key]||'';
  requestId=d.requestId;dirty=false;error.textContent='';result.textContent='';choose(row,d.areas);focus();return true
 };
 form.oninput=()=>{dirty=true;error.textContent='';result.textContent=''};
 function payload(){
  const p=Object.fromEntries(spocFields.map(([k])=>[k,nameField(k).value.trim()]));
  if(!p.name)throw Error('Enter the SPOC name.');
  if(!p.dob||p.dob<'1900-01-01'||p.dob>new Date(Date.now()+19800000).toISOString().slice(0,10))throw Error('Check the date of birth.');
  if(!/^(?:(?:\+?91)|0)?\d{10}$/.test(p.phone.replace(/[\s().-]/g,'')))throw Error('Enter a 10-digit WhatsApp mobile number.');
  const areas=ids();
  if(!areas.length)throw Error('Select at least one polling area.');
  if(!requestId)requestId=crypto.randomUUID();
  return {requestId,booth:chosen.booth,areas,profile:p}
 }
 async function save(draftOnly){
  if(busy||!form.reportValidity())return;
  error.textContent='';result.textContent='';
  let body;
  try{body=payload()}catch(e){error.textContent=e.message;return}
  if(!draftOnly&&!spoc&&active()>=20&&!spocLocalProfiles().some(d=>d.pending&&d.requestId===body.requestId)){error.textContent=spocReason('Maximum 20');return}
  busy=true;submit.disabled=true;
  const controls=[...form.querySelectorAll('input,select,button')].filter(el=>!el.disabled);
  for(const el of controls)el.disabled=true;
  try{
   if(draftOnly||sample){
    if(sample&&!draftOnly&&spocLocalProfiles().filter(d=>d.booth===body.booth&&d.requestId!==body.requestId).length>=20)throw Error('Maximum 20');
    await spocKeepDraft(body,false);spocShowDrafts(root);clear();
    result.textContent=sample?'Practice profile saved for this session only.':'Draft saved in your Candidate register. Use Assign & sync to finish.';
    return
   }
   result.textContent='Saving profile…';
   let saved;
   try{
    saved=await spocRequest(spoc?'update':'assign',{...body,id:spoc?.id});
    if(!saved?.spoc?.id||!saved.spoc.active)throw Error('Assignment not confirmed. Retry from the saved draft.');
   }catch(e){
    result.textContent='';
    if(!spoc&&!dialog&&(!e.status||e.status===403||e.status===404||e.status>=500)){
     try{
      await spocKeepDraft(body,true);spocShowDrafts(root);dirty=false;
      result.textContent='Saved locally · सर्वर की पुष्टि बाकी है। Reconnect and use Assign & sync.'
     }catch(localError){result.textContent='Form kept open · '+spocReason(localError.message)}
    }
    error.textContent=spocReason(e.message);return
   }
   const person=saved.spoc;
   let warning='';
   if(spocLocalProfiles().some(d=>d.requestId===body.requestId)){
    try{await spocWriteDrafts(spocLocalProfiles().filter(d=>d.requestId!==body.requestId))}
    catch{warning=' The local draft could not be cleared.'}
   }
   if(!root.isConnected||!unlocked||locking)return;
   jmSpocUI.booth=person.booth;root.start=0;root.findValue='';root.all=false;
   if(root.dataset.spocMode==='spoc')spocDirSelect(root,jmSpocUI.rows,0,String(person.booth));
   if(dialog)dialog.close();else{
    clear();spocShowDrafts(root);
   }
   const receipt=dialog?root.querySelector('[data-profile-result]'):result;
   if(receipt)spocAssigned(root,receipt,person,warning,saved.existing);
   spocMount(root)
  }catch(e){error.textContent=spocReason(e.message)}
  finally{busy=false;submit.disabled=false;for(const el of controls)el.disabled=false;refresh()}
 }
 form.onsubmit=ev=>{ev.preventDefault();return save(false)};
 if(!dialog){
  form.querySelector('[data-draft]').onclick=()=>save(true);
  form.querySelector('[data-clear-profile]').onclick=()=>{if(!busy&&(!dirty||confirm('Clear the current profile form?')))clear()}
 }
 function assignRow(row){
  if(busy||!row)return;
  const complete=['name','dob','phone'].every(k=>nameField(k).value.trim());
  const selected=chosen.booth===row.booth&&ids().includes(row.id);
  if(complete&&!confirm(nameField('name').value+' · Booth '+row.booth+' · '+spocAreas(selected?ids():[row.id])+' — '+assignLabel()+'?'))return;
  if(!selected)choose(row);
  if(complete)return save(false);
  focus();
  result.textContent=spocLabel('Enter name, birth date and mobile, then select Assign Booth.','नाम, जन्मतिथि और मोबाइल भरकर बूथ सौंपें दबाएँ।','ਨਾਮ, ਜਨਮ ਮਿਤੀ ਅਤੇ ਮੋਬਾਈਲ ਭਰ ਕੇ ਬੂਥ ਸੌਂਪੋ।')
 }
 return {choose,focus,refresh,load,assignRow,submit:()=>save(false)}
}
// Only a server-confirmed assignment gets this action. The link is issued on its own click.
function spocAssigned(root,receipt,person,warning='',existing=false){
 const title=existing?spocLabel('Already assigned','बूथ पहले से सौंपा गया है','ਬੂਥ ਪਹਿਲਾਂ ਹੀ ਸੌਂਪਿਆ ਹੈ'):spocLabel('Booth assigned','बूथ सौंप दिया गया','ਬੂਥ ਸੌਂਪ ਦਿੱਤਾ');
 receipt.innerHTML=`<div class="jmAssigned"><div><b>✓ ${title} · ${spocEsc(person.profile.name)}</b><p>Booth ${person.booth} · ${spocEsc(spocAreas(person.areas))}</p><small>${spocEsc(warning)}</small></div>
 <button type="button" class="p" data-next-link="${spocEsc(person.id)}">${person.linkPending?generateLabel():viewLabel()}</button></div><small data-link-error role="alert"></small>`;
 const next=receipt.querySelector('[data-next-link]');
 next.onclick=()=>spocGetLink(person.id,next,root);
 receipt.scrollIntoView({block:'center',behavior:'smooth'});
 next.focus({preventScroll:true})
}
async function spocLinkPicker(root){
 const title=generateLabel();
 const d=modal(title,`<div class="jmAppPicker">
  <label>${spocLabel('Search by name, phone or booth','नाम, मोबाइल या बूथ से खोजें','ਨਾਮ, ਮੋਬਾਈਲ ਜਾਂ ਬੂਥ ਲੱਭੋ')}
  <input data-app-search type="search" maxlength="120" autocomplete="off"></label>
  <div data-app-results></div><div data-app-pages class="jmSpocActions"></div>
  <small role="status" data-picker-status></small>
  <button type="button" class="soft" data-new-assignment>＋ ${assignLabel()}</button>
 </div>`,'',true);
 const search=d.querySelector('[data-app-search]'),results=d.querySelector('[data-app-results]'),status=d.querySelector('[data-picker-status]');
 const same=()=>d.open&&root.isConnected&&unlocked&&!locking;
 d.querySelector('[data-new-assignment]').onclick=()=>{d.close();spocOpenProfile(root)};
 const state=S;
 let records=[];
 function draw(offset=0){
  const q=search.value.trim().toLowerCase();
  const matches=records.filter(s=>!q||[s.profile.name,s.profile.phone,'Booth '+s.booth,spocAreas(s.areas)].join(' ').toLowerCase().includes(q));
  results.innerHTML=matches.slice(offset,offset+10).map(s=>`<article class="jmAssigned">
   <div><b>${spocEsc(s.profile.name)} · Booth ${s.booth}</b><small>${spocEsc(s.profile.phone)}</small>
   <p>${spocEsc(spocAreas(s.areas))}</p></div>
   <button type="button" class="${s.linkPending?'p':'soft'}" data-app-link="${spocEsc(s.id)}">${s.linkPending?generateLabel():viewLabel()}</button>
  </article>`).join('');
  status.textContent=matches.length?'':records.length?spocLabel('No match. Try another name or booth.','कोई मिलान नहीं मिला। दूसरा नाम या बूथ खोजें।','ਕੋਈ ਮੇਲ ਨਹੀਂ ਮਿਲਿਆ।'):spocLabel('Assign a booth first.','पहले किसी व्यक्ति को बूथ सौंपें।','ਪਹਿਲਾਂ ਬੂਥ ਸੌਂਪੋ।');
  spocPager(d.querySelector('[data-app-pages]'),offset,10,matches.length,draw);
  for(const b of results.querySelectorAll('[data-app-link]'))b.onclick=async()=>{
   if(!same()||S!==state)return;
   const id=b.dataset.appLink;
   const item=await spocGetLink(id,b,root);
   if(item&&same()){const rec=records.find(r=>r.id===id);if(rec)rec.linkPending=false;draw(offset)}
  }
 }
 search.disabled=true;
 if(sample){status.textContent=spocLabel('Practice mode only saves drafts.','अभ्यास में केवल ड्राफ़्ट सहेजे जाते हैं।','ਅਭਿਆਸ ਵਿੱਚ ਕੇਵਲ ਡਰਾਫਟ ਸੁਰੱਖਿਅਤ ਹੁੰਦੇ ਹਨ।');return}
 status.textContent=spocLabel('Loading assignments…','बूथ की सूची खुल रही है…','ਸੂਚੀ ਖੁੱਲ੍ਹ ਰਹੀ ਹੈ…');
 try{
  const snapshot=await spocRequest('list');
  if(!same()||S!==state)return;
  records=snapshot.spocs.filter(s=>s.active).sort((a,b)=>Number(b.linkPending)-Number(a.linkPending)||b.updated-a.updated);
  search.disabled=false;search.oninput=()=>draw();draw()
 }catch(e){if(same())status.textContent=spocReason(e.message)}
}
async function spocGetLink(id,button=null,root=null){
 if(button?.disabled)return;
 const old=button?.textContent;
 const status=button?.closest?.('[data-profile-result],.jmAppPicker')?.querySelector('[data-link-error],[data-picker-status]');
 if(status)status.textContent='';
 if(button){button.disabled=true;button.textContent=spocLabel('Please wait…','कृपया प्रतीक्षा करें…','ਕਿਰਪਾ ਕਰਕੇ ਉਡੀਕੋ…')}
 let opened=false;
 try{
  let result=await spocRequest('link',{id});
  if(result.legacy){
   if(!confirm('This older assignment has a one-time link. Replace it? Previously connected devices will need the new link.'))return;
   result=await spocRequest('rotate',{id})
  }
  if(result.spoc?.id!==id||!result.spoc.active||!/^[a-f0-9]{64}$/.test(result.key||''))throw Error('No confirmed app link. Retry from Assigned SPOCs & links.');
  if(!unlocked||locking||root&&!root.isConnected)return;
  if(!button||button.isConnected)spocLinkDialog(result);
  opened=true;
  if(root){
   const next=root.querySelector('[data-next-link]');
   if(next?.dataset.nextLink===id)next.textContent=viewLabel();
   spocMount(root)
  }
  return result.spoc
 }catch(e){
  const message=spocReason(e.message);
  if(status)status.textContent=message;
  else toast(message)
 }finally{if(button){button.disabled=false;button.textContent=opened?viewLabel():old}}
}
function spocLinkDialog(data){
 const s=data.spoc,area=spocAreas(s.areas);
 const d=modal(spocLabel('SPOC app link ready','बूथ ऐप का लिंक तैयार है','ਬੂਥ ਐਪ ਲਿੰਕ ਤਿਆਰ ਹੈ'),`<div class="stack"><b>${spocEsc(s.profile.name)} · Booth ${s.booth}</b><p>${spocEsc(area)}</p><label>Server base URL<input data-base type="url" value="${spocEsc(location.origin)}"></label><label>Private app link<input data-link readonly></label><div class="jmSpocActions"><button type="button" class="p" data-open>${spocLabel('Open App','ऐप खोलें','ਐਪ ਖੋਲ੍ਹੋ')}</button><button type="button" class="soft" data-copy>${spocLabel('Copy Link','लिंक कॉपी करें','ਲਿੰਕ ਕਾਪੀ ਕਰੋ')}</button><button type="button" class="soft" data-wa>WhatsApp invite ↗</button></div><small data-note></small><small>Only share with this SPOC. Anyone with this link can access this assignment. Use a trusted device.</small></div>`,'',true);
 const base=d.querySelector('[data-base]'),link=d.querySelector('[data-link]'),wa=d.querySelector('[data-wa]'),phone=bdPhone(s.profile.phone);
 function update(){
  let remote=false;
  try{const u=new URL(base.value),local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
   if((u.protocol!=='https:'&&!(local&&u.protocol==='http:'))||u.port==='8788'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();
   link.value=u.origin+'/spoc/'+s.id+'#'+data.key;remote=!local
  }catch{link.value=''}
  wa.disabled=!remote||!phone;d.querySelector('[data-copy]').disabled=d.querySelector('[data-open]').disabled=!link.value;
  d.querySelector('[data-note]').textContent=!link.value?'Check the server URL.':!remote?'यह लिंक इसी कंप्यूटर पर खुलेगा। दूसरे फ़ोन के लिए इसी सर्वर का सुरक्षित HTTPS पता भरें।':!phone?'Check the WhatsApp number.':'WhatsApp will open a draft. Review the number and link before sending.'
 }
 base.oninput=update;update();
 d.querySelector('[data-copy]').onclick=async()=>{try{await navigator.clipboard.writeText(link.value);toast('Private link copied')}catch{link.select();toast('Copy the selected link manually')}};
 d.querySelector('[data-open]').onclick=()=>{if(link.value)window.open(link.value,'_blank','noopener,noreferrer')};
 wa.onclick=()=>{if(!wa.disabled&&confirm('Open WhatsApp for '+s.profile.phone+' with this private app link?'))window.open('https://wa.me/'+phone+'?text='+encodeURIComponent('नमस्ते '+s.profile.name+' जी, आपका बूथ '+s.booth+' और क्षेत्र '+area+' है। ऐप खोलने के लिए इस निजी लिंक का उपयोग करें। इसे आगे न भेजें।\n'+link.value),'_blank','noopener,noreferrer')};
}

function spocPager(el,start,size,total,go){
 el.innerHTML=total?`<span>${start+1}–${Math.min(start+size,total)} of ${spocMoney(total)}</span>${start?'<button type="button" class="soft" data-prev>Previous</button>':''}${start+size<total?'<button type="button" class="soft" data-next>Next</button>':''}`:'';
 el.onclick=e=>{if(e.target.hasAttribute('data-prev'))go(Math.max(start-size,0));if(e.target.hasAttribute('data-next'))go(start+size)}
}
function spocQueue(root,mode){
 const birth=mode==='birthday',content=root.querySelector('[data-spoc-content]'),state=root.queue??={q:'',status:birth?'today':'Open',offset:0};
 const filters=birth?[['today','Today'],['week','Next 7 days'],['all','All birthdays']]:[['Open','All open'],['Pending','Pending'],['In Progress','In Progress'],['Resolved','Resolved'],['','All issues']];
 content.innerHTML=`<div class="jmSpocActions"><b data-count></b><select data-status aria-label="Filter list">${filters.map(([k,l])=>spocOption(k,state.status,l)).join('')}</select><input type="search" placeholder="${birth?'Search name, booth or area':'Search report, SPOC or area'}" aria-label="Search" maxlength="100" value="${spocEsc(state.q)}"></div><div data-results></div><div class="jmSpocActions" data-pagebuttons></div>`;
 const results=content.querySelector('[data-results]'),count=content.querySelector('[data-count]'),who=new Map(jmSpocUI.snapshot.spocs.map(s=>[s.id,s.profile.name]));
 let req=0,debounce;
 async function draw(offset=0){
  const n=++req;state.offset=offset;
  try{
   const r=await spocRequest(birth?'birthdays':'issues',{q:state.q,status:state.status,when:state.status,offset});
   if(!results.isConnected||req!==n)return;
   if(offset&&offset>=r.total)return draw(0);
   if(birth){
    count.textContent=r.countToday+' today · India time';
    results.innerHTML=`<div class="jmSpocCards">${r.rows.map(p=>{
     const msg='जन्मदिन की हार्दिक शुभकामनाएँ, '+p.name+' जी! आपका आने वाला वर्ष खुशियों से भरा हो।';
     return `<article class="jmSpocRecord"><div class="jmSpocHead"><b>${spocEsc(p.name)}</b><span class="jmSpocTag">${p.days===0?'Today':spocEsc(new Date(p.next+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'}))}</span></div>
      <small>${p.role} · ${spocEsc(p.dob)}</small><p>Booth ${spocRow(p.ids[0]).booth} · ${spocEsc(spocAreas(p.ids))}</p>
      ${p.phone?`<a class="jmSpocWish" target="_blank" rel="noopener noreferrer" href="https://wa.me/${p.phone}?text=${encodeURIComponent(msg)}">Wish on WhatsApp ↗</a>`:'<small>No mobile number</small>'}</article>`
    }).join('')||'<p>No birthdays in this selection.</p>'}</div><small>Includes active SPOCs and consenting households. Do not contact records are excluded. Wishes open as drafts.</small>`
   }else{
    count.textContent=r.pending+' open';
    results.innerHTML=r.issues.length?`<div class="jmSpocTable"><table><thead><tr><th>Booth / Polling area</th><th>Reported by</th><th>Issue</th><th>Status</th></tr></thead><tbody>${r.issues.map((e,i)=>{
     const a=spocRow(e.area);
     return `<tr><td><button class="text" type="button" data-details="${a.id}">Booth ${a.booth} · Sr ${a.serial} ›</button><br>${spocEsc(a.area)}</td><td>${spocEsc(who.get(e.spoc))}</td><td><small>${spocEsc(e.body.day||spocStamp(e.updated))}</small><div class="jmSpocText">${spocEsc(e.body.text)}</div></td><td><select data-issue="${i}" aria-label="Issue status">${['Pending','In Progress','Resolved'].map(v=>spocOption(v,e.body.status)).join('')}</select></td></tr>`
    }).join('')}</tbody></table></div>`:'<p>No matching issues.</p>';
    for(const b of results.querySelectorAll('[data-details]'))b.onclick=()=>spocAreaDialog(b.dataset.details);
    for(const select of results.querySelectorAll('[data-issue]'))select.onchange=async()=>{
     const e=r.issues[+select.dataset.issue];select.disabled=true;
     try{await spocRequest('issueStatus',{entryId:e.id,version:e.version,status:select.value});toast('Status updated');await spocMount(root)}
     catch(err){select.value=e.body.status;select.disabled=false;toast(err.message);draw(offset)}
    }
   }
   spocPager(content.querySelector('[data-pagebuttons]'),offset,birth?30:40,r.total,draw)
  }catch(e){if(req===n)results.textContent=e.message}
 }
 content.querySelector('[data-status]').onchange=e=>{state.status=e.target.value;draw()};
 content.querySelector('input').oninput=e=>{state.q=e.target.value;clearTimeout(debounce);debounce=setTimeout(()=>draw(),220)};
 draw(state.offset)
}
function spocInbox(root){
 const content=root.querySelector('[data-spoc-content]'),people=new Map(jmSpocUI.snapshot.spocs.filter(s=>s.active).map(s=>[s.id,s]));
 content.innerHTML=`<div class="jmSpocRecord"><h3>Broadcast to ${people.size} active SPOCs</h3><p>Only the office can see individual replies.</p><form class="jmSpocActions"><input name="message" required maxlength="2000" placeholder="Message all active SPOCs" aria-label="Broadcast message" ${people.size?'':'disabled'}><button class="p" ${people.size?'':'disabled'}>Send to all</button></form><small role="status" data-result></small></div>
 <div class="jmSpocActions"><h3>Private conversations</h3><input type="search" placeholder="Find SPOC or booth" aria-label="Find SPOC or booth"></div><div data-threads></div><div data-pages class="jmSpocActions"></div>`;
 const form=content.querySelector('form'),search=content.querySelector('[type=search]'),threads=content.querySelector('[data-threads]'),result=content.querySelector('[data-result]');
 let inbox=[],pending=null,offset=0,loading=false;
 function draw(start=0){
  offset=start;const q=search.value.trim().toLowerCase();
  const selected=inbox.filter(t=>{const s=people.get(t.id);return s&&[s.profile.name,s.booth,s.profile.phone].join(' ').toLowerCase().includes(q)});
  threads.innerHTML=selected.slice(start,start+30).map(t=>{const s=people.get(t.id);
   return `<button type="button" class="jmSpocThread" data-id="${s.id}"><span><b>${spocEsc(s.profile.name)} · Booth ${s.booth}</b><small>${t.side==='broadcast'?'Broadcast · ':t.side==='candidate'?'You · ':''}${spocEsc(t.text?.slice(0,120)||'Start a chat')}</small></span><small>${t.created?spocStamp(t.created):''} ›</small></button>`
  }).join('')||'<p>No matching active SPOCs.</p>';
  threads.querySelectorAll('button').forEach(b=>b.onclick=()=>spocChatDialog(people.get(b.dataset.id)));
  spocPager(content.querySelector('[data-pages]'),start,30,selected.length,draw)
 }
 async function refresh(){
  if(loading||!threads.isConnected||document.hidden||!unlocked||locking)return;
  loading=true;try{const r=await spocRequest('inbox');if(threads.isConnected&&JSON.stringify(inbox)!==JSON.stringify(r.threads)){inbox=r.threads;draw(offset)}else if(!inbox.length)draw()}
  catch(e){result.textContent=e.message}finally{loading=false}
 }
 search.oninput=()=>draw();
 form.onsubmit=async ev=>{
  ev.preventDefault();const message=form.elements.message.value.trim();
  if(!message||!confirm('Send this message to all active SPOCs in this workspace?'))return;
  pending=pending?.message===message?pending:{message,clientId:crypto.randomUUID()};
  form.querySelector('button').disabled=true;
  try{const data=await spocRequest('broadcast',pending);result.textContent='Sent to '+data.recipients+' SPOCs';form.reset();pending=null;refresh()}
  catch(e){result.textContent=e.message}finally{form.querySelector('button').disabled=false}
 };
 refresh();const ticker=setInterval(()=>{if(!threads.isConnected||!unlocked||locking){clearInterval(ticker);return}refresh()},5000)
}
function spocHome(content,rows,snap){
 content.innerHTML=(snap?spocTotals(rows,snap):'')+`<div class="jmSpocActions"><button type="button" class="soft" data-nav="spoc">Assign Booth SPOC</button><button type="button" class="soft" data-nav="issues">Pending Issues</button><button type="button" class="soft" data-nav="spocChat">Message Chat Box</button><button type="button" class="soft" data-nav="birthday">Birthday Wish</button><button type="button" class="soft" data-nav="analysis">Polling Area Analysis</button></div>`;
 for(const b of content.querySelectorAll('[data-nav]'))b.onclick=()=>{nav(b.dataset.nav);if(b.dataset.nav==='analysis')spocAnalysis()}
}
async function spocMount(root=document.querySelector('[data-spoc-mode]')){
 if(!root?.isConnected)return;
 const mode=root.dataset.spocMode,content=root.querySelector('[data-spoc-content]'),stamp=root.jmLoad=Symbol();
 root.querySelector('[data-spoc-refresh]').onclick=()=>spocMount(root);
 try{
  const rows=jmSpocUI.rows||await spocLoadRows();if(!root.isConnected||stamp!==root.jmLoad)return;
  if(jmSpocUI.ownerReg!==S){Object.assign(jmSpocUI,{ownerReg:S,snapshot:null,q:'',filter:['','','','',''],booth:1})}
  let error='',snap=null;
  if(['analysis','constituency'].includes(mode)&&!root.boothBrowser)spocBrowse(root,mode,rows);
  if(mode==='spoc'&&!root.jmBound){
   jmSpocUI.snapshot=null;
   spocInitProfile(root);
   spocRoster(root,rows);root.jmBound=true;
  }
  if(sample)error='Practice mode · केवल अभ्यास। लाइव असाइनमेंट के लिए अभ्यास मोड बंद करें।';
  else if(!unlocked||locking)error='Sign in to load private assignments.';
  else if(typeof location!=='undefined'&&location.protocol==='file:')error='Start Open-Booth-SPOC.bat to save assignments.';
  else if(!S.spocOwnerKey&&['home','birthday','issues','spocChat'].includes(mode))error='Open Booth SPOC to set up this workspace.';
  else try{snap=await spocRequest('list')}catch(e){error=e.name==='TimeoutError'||e.name==='TypeError'?'Cannot reach the assignment server. Start Open-Booth-SPOC.bat and press Refresh.':e.message}
  if(!root.isConnected||stamp!==root.jmLoad)return;
  root.jmDay=bdDay();
  jmSpocUI.snapshot=snap;
  root.profileController?.refresh();
  const retryButton=root.querySelector('[data-spoc-refresh]');
  retryButton.textContent=error&&/licen[cs]e not active|refresh_required|_account|pending_approval/i.test(error)?'↻ Check licence · फिर जाँचें':'↻ Refresh';
  spocStatus(root,error?(mode==='spoc'?(sample?'':'SPOC Profile · Save draft available. ')+spocReason(error):spocReason(error)):'Live server data · '+rows.length+' polling areas · '+new Date().toLocaleTimeString());
  if(mode==='home')spocHome(content,rows,snap);
  else if(['analysis','constituency'].includes(mode))spocBrowse(root,mode,rows);
  else if(mode==='spoc'){
   const input=content.querySelector('[data-dir-search]'),focused=input&&document.activeElement===input;
   const pos=focused?input.selectionStart:0;
   if(input)root.areaQuery=input.value;
   spocRoster(root,rows);
   if(focused){const next=content.querySelector('[data-dir-search]');next.focus({preventScroll:true});next.setSelectionRange(pos,pos)}
  }
  else if(!snap){content.innerHTML='<button class="soft" type="button">Booth SPOC</button>';content.firstChild.onclick=()=>nav('spoc')}
  else if(mode==='spocChat')spocInbox(root);
  else spocQueue(root,mode);
  const badge=document.querySelector('#rail [data-page=issues]');
  if(badge&&snap){
   badge.querySelector('.jmSpocTag')?.remove();
   const count=Object.values(snap.summary).reduce((n,r)=>n+r.openIssues,0);
   if(count)badge.insertAdjacentHTML('beforeend',`<span class="jmSpocTag" title="Open SPOC issues">${count}</span>`)
  }
 }catch(e){
  spocStatus(root,e.message);
  if(mode==='spoc'&&!content.querySelector('[data-dir]')&&spocEmbedded()){
   jmSpocUI.snapshot=null;spocRoster(root,spocSetRows(spocEmbedded()))
  }
 }
}
function spocAnalysis(){
 const pane=$('bvChartPane');if(!pane)return;
 let wrap=$('bvSpocAnalysis');
 if(!wrap){wrap=document.createElement('div');wrap.id='bvSpocAnalysis';wrap.innerHTML=spocShell('analysis');pane.after(wrap)}
 wrap.hidden=false;pane.hidden=true;
 $('bvElection')?.setAttribute('aria-pressed','false');$('bvSpocButton')?.setAttribute('aria-pressed','true');
 spocMount(wrap.querySelector('[data-spoc-mode]'))
}
let jmSpocAutoBusy=false;
async function spocUpdateIfChanged(){
 const root=document.querySelector('[data-spoc-mode]');
 if(jmSpocAutoBusy||!root||!jmSpocUI.rows||root.closest('[hidden]')||document.hidden||!unlocked||locking||sample||!S?.spocOwnerKey||document.querySelector('dialog[open]')||root.contains(document.activeElement)&&['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)||root.querySelector('input[name=message]')?.value)return;
 jmSpocAutoBusy=true;
 try{const now=await spocRequest('revision');if(!root.isConnected)return;
  if(now.revision!==jmSpocUI.snapshot?.revision||root.dataset.spocMode==='birthday'&&root.jmDay!==bdDay()){
   root.jmDay=bdDay();await spocMount(root)
  }else spocStatus(root,'Live server data · '+jmSpocUI.rows.length+' polling areas · '+new Date().toLocaleTimeString())
 }catch(e){spocStatus(root,spocReason(e.message))}finally{jmSpocAutoBusy=false}
}
setInterval(spocUpdateIfChanged,12000);
if(typeof BroadcastChannel==='function'){
 const spocSignal=new BroadcastChannel('janmat.spoc.refresh');
 spocSignal.onmessage=e=>{if(e.data==='records')spocUpdateIfChanged().catch(()=>{})}
}

function jmOpenSpocShortcut(){
 if(location.hash!=='#booth-spoc'||!unlocked||!S||locking)return;
 nav('spoc')
}
if(typeof window!=='undefined')window.addEventListener('hashchange',jmOpenSpocShortcut);
