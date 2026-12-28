'use strict';
const $=id=>document.getElementById(id),id=location.pathname.split('/')[2]||'',prefix='janmat.spoc.key.',storage=prefix+id;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const valid=v=>/^[a-f0-9]{64}$/.test(v||'');
const validId=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
function savedAssignments(){
 try{return Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&validId(k.slice(prefix.length))&&valid(localStorage.getItem(k))).map(k=>k.slice(prefix.length))}catch{return []}
}
function showPicker(){
 const known=savedAssignments(),picker=$('spocPicker');
 picker.replaceChildren(new Option('Choose a saved assignment…',''));
 for(const uid of known){
  const booth=localStorage.getItem('janmat.spoc.booth.'+uid);
  picker.add(new Option((/^\d{1,6}$/.test(booth)?'Booth '+booth:'SPOC')+' · '+uid.slice(0,8),uid))
 }
 picker.value=known.includes(id)?id:'';
 $('spocPickerWrap').hidden=!known.length||(known.length===1&&known[0]===id);
 picker.onchange=()=>{if(known.includes(picker.value)&&picker.value!==id)location.assign('/spoc/'+picker.value)}
}
showPicker();
function openAssignment(){
 const q=new URLSearchParams(location.search);
 let target=q.get('spoc_id');
 if(!target&&q.has('data')&&q.get('data').length<=8192){
  try{target=JSON.parse(atob(q.get('data').replaceAll(' ','+')))?.id}catch{}
 }
 // These legacy parameters are selection hints. The server validates every device secret.
 history.replaceState(null,'','/spoc');
 if(validId(target)&&savedAssignments().includes(target)){location.replace('/spoc/'+target);return}
 $('status').textContent='Select a saved booth or paste the private link from your Candidate. · निजी लिंक डालें।';
 $('connect').hidden=false;$('manual').hidden=false;$('install').hidden=true;$('forget').hidden=true;
 $('connectBtn').textContent='Open private link';
 $('connectBtn').onclick=()=>{
  try{
   const u=new URL($('invite').value.trim()),uid=u.pathname.slice(6);
   if(u.origin!==location.origin||u.username||u.password||u.search||!u.pathname.startsWith('/spoc/')||!validId(uid)||!valid(u.hash.slice(1)))throw Error();
   $('invite').value='';location.replace(u.pathname+u.hash)
  }catch{$('status').textContent='Use the complete private link issued by this server. · पूरा निजी लिंक डालें।'}
 }
}
if(!validId(id))openAssignment();
else startField();
function startField(){
let incoming=location.hash.slice(1),key='',data=null,areaId='',tab='families',busy=false,chatCursor=0,chatRows=[],pendingMessage=null,installPrompt=null;
if(location.search||location.hash)history.replaceState(null,'',location.pathname);
try{key=localStorage.getItem(storage)||''}catch{}
if(valid(incoming)){history.replaceState(null,'',location.pathname);if(incoming!==key){key='';$('connect').hidden=false;$('status').textContent='Confirm this private link to connect.'}}
else incoming='';
$('manifest').href=location.pathname+'/manifest.webmanifest';
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null}else alert('Browser menu → Install app or Add to Home Screen. On iPhone, open in Safari and use Share → Add to Home Screen.')};
const status=m=>$('status').textContent=m;

let recent=false,q='',offset=0,requestId=0,searchTimer,chatBusy=false,draft='';
const fmt=n=>n.toLocaleString('en-IN');
const activeArea=()=>data.areas.find(a=>a.id===areaId);
function disconnectDevice(message){
 requestId++;clearTimeout(searchTimer);
 try{localStorage.removeItem(storage);localStorage.removeItem('janmat.spoc.booth.'+id)}catch{}
 showPicker();$('identity').replaceChildren();
 key='';incoming='';data=null;areaId='';chatRows=[];chatCursor=0;pendingMessage=null;draft='';tab='families';offset=0;q='';
 $('workspace').hidden=true;$('connect').hidden=false;$('manual').hidden=false;$('invite').value='';
 $('who').textContent='Booth SPOC';$('assigned').textContent='Private polling-area workspace';
 $('editor').close();for(const name of ['editor','content','area','totals','capacity','areaDetails'])$(name).replaceChildren();
 status(message)
}
async function api(op,extra={}){
 const current=key;
 const r=await fetch('/api/spoc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'field',id,key,op,...extra})});
 const d=await r.json();
 if(!current||current!==key)throw Error('Device disconnected');
 if(!r.ok){
  if(r.status===403&&(op==='load'||op==='chat'))disconnectDevice(d.error);
  throw Error(d.error||'Request rejected')
 }
 return d
}
$('connectBtn').onclick=async()=>{
 if(!valid(incoming)){
  try{
   const u=new URL($('invite').value.trim());
   if(u.origin!==location.origin||u.pathname!==location.pathname||!valid(u.hash.slice(1)))throw Error();
   incoming=u.hash.slice(1);$('invite').value=''
  }catch{status('Paste the full private link for this assignment or open it again.');return}
 }
 $('connectBtn').disabled=true;key=incoming;
 try{
  if(await refresh(true)){
   try{localStorage.setItem(storage,key);localStorage.setItem('janmat.spoc.booth.'+id,String(data.booth));showPicker();status('Connected · changes sync on save.')}catch{status('Device storage unavailable. Reopen the private link next time.')}
   incoming=''
  }else key=''
 }finally{$('connectBtn').disabled=false}
};
$('forget').onclick=()=>disconnectDevice('Device disconnected. Reopen the private link.');
$('area').onchange=()=>{areaId=$('area').value;offset=0;q='';refresh(true)};
$('sync').onclick=()=>refresh(true);
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
 if(tab===b.dataset.tab)return;
 tab=b.dataset.tab;offset=0;q='';clearTimeout(searchTimer);refresh(true)
});
async function refresh(manual=false,searching=false){
 if(!valid(key)||$('editor').open||busy&&!manual)return false;
 const ticket=++requestId;
 busy=true;
 if(manual&&!searching){$('content').inert=true;status('Syncing…')}
 try{
  const next=await api('load',{paged:true,area:areaId,kind:tab==='notes'?'note':'family',q,offset});
  if(ticket!==requestId||$('editor').open)return false;
  if(offset&&next.total<=offset){offset=0;return refresh(true,searching)}
  const changed=!data||JSON.stringify(data)!==JSON.stringify(next);
  data=next;areaId=data.area;
  if(manual||changed)renderAll(searching);
  status('Synced · '+new Date().toLocaleTimeString());return true
 }catch(e){
  if(ticket===requestId){
   status(e.message+(data?' · Refresh to reconnect.':''));
   if(!data){$('connect').hidden=false;$('manual').hidden=valid(incoming)}
   if(data&&manual){$('content').innerHTML='<p>Unable to load this selection. Tap Refresh.</p>';$('areaDetails').replaceChildren();$('totals').replaceChildren()}
  }
  return false
 }finally{if(ticket===requestId||!key){busy=false;$('content').inert=false}}
}
function renderAll(searching=false){
 const a=activeArea();
 $('workspace').hidden=false;$('connect').hidden=true;
 $('who').textContent=data.profile.name+' · Booth '+data.booth;
 $('assigned').textContent='Area '+a.serial+' · '+a.area+' ('+data.areas.length+' assigned)';
 $('identity').innerHTML=`<div><small>SPOC ID</small><b>${esc(id)}</b></div><div><small>Mobile</small><b>${esc(data.profile.phone||'—')}</b></div><div><small>Date of birth</small><b>${esc(data.profile.dob||'—')}</b></div>`;
 $('area').innerHTML=data.areas.map(r=>`<option value="${r.id}" ${areaId===r.id?'selected':''}>${r.serial} · ${esc(r.area)}</option>`).join('');
 $('areaDetails').innerHTML=`<b>Booth ${a.booth} · Area Sr No ${a.serial}</b><p>${esc(a.area)}</p><small>${esc(a.station)} · ${esc(a.building)}</small>`;
 $('capacity').innerHTML=`<span>Workspace capacity · ${fmt(data.familyCount)} / ${fmt(data.capacity)} families</span><progress max="${data.capacity}" value="${data.familyCount}"></progress>`;
 $('totals').innerHTML=[['Families',data.totals.families],['Members',data.totals.members],['Open issues',data.totals.issues]].map(([k,v])=>`<div><small>${k}</small><b>${fmt(v)}</b></div>`).join('');
 document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===tab)));
 const c=$('content');
 if(tab==='families'||tab==='notes'){
  const family=tab==='families',limited=family&&recent,visible=limited?data.entries.slice(0,10):data.entries;
  const focus=searching&&document.activeElement===$('find'),cursor=$('find')?.selectionStart;
  c.innerHTML=`<div class="jmSpocActions"><button id="add" class="p" ${family&&data.familyCount>=data.capacity?'disabled':''}>${family?'＋ Add Family':'＋ Local issue / note / task'}</button>
  ${family?'<button id="recent" type="button" aria-pressed="'+recent+'">'+(recent?'Show all families':'Latest 10')+'</button>':''}
  <input id="find" type="search" placeholder="${family?'Search families':'Search reports'}" maxlength="100" value="${esc(q)}"></div>
  <div>${visible.map((e,i)=>{
   const v=e.body,reported=v.type==='issue';
   return `<article class="jmSpocRecord">
   ${family?`<b>${esc(v.head)}</b><small>House ${esc(v.house||'—')} · ${v.members.length} members · ${esc(v.phone)}</small><small>${esc(v.members[0]?.gender||'')}${v.members[0]?.partyConsent?' · '+esc(v.members[0].party):''}</small><p>${esc(v.notes)}</p>${v.noMessages?'<small>Do not contact</small>':profileLink(v.members[0]?.social)}`:`<div class="jmSpocHead"><b>${esc(v.type)} · ${esc(v.day)}</b><span class="jmSpocTag">${esc(v.status||(v.done?(reported?'Resolved':'Done'):(reported?'Pending':'Open')))}</span></div><p class="jmSpocText">${esc(v.text)}</p>`}
   <button type="button" data-edit="${i}">View / Edit</button></article>`
  }).join('')||'<p class="spocEmpty">No records in this selection.</p>'}</div>
  <div class="jmSpocActions"><small>${data.total?offset+1:0}–${offset+visible.length} of ${fmt(data.total)}</small>${offset?'<button id="prev">Previous</button>':''}${!limited&&data.more?'<button id="next">Next</button>':''}</div>`;
  const editor=family?editFamily:editNote;
  if($('recent'))$('recent').onclick=()=>{recent=!recent;offset=0;refresh(true)};
  $('add').onclick=()=>editor(null);
  c.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editor(data.entries[+b.dataset.edit]));
  if($('prev'))$('prev').onclick=()=>{offset=Math.max(0,offset-50);refresh(true)};
  if($('next'))$('next').onclick=()=>{offset+=50;refresh(true)};
  if(focus){$('find').focus({preventScroll:true});$('find').setSelectionRange(cursor,cursor)}
  $('find').oninput=e=>{q=e.target.value;offset=0;clearTimeout(searchTimer);searchTimer=setTimeout(()=>refresh(true,true),240)}
 }else if(tab==='chat'){
  c.innerHTML=`<small>Office announcements and your private replies</small><div class="jmSpocChat" id="chatRows"></div><form id="chatForm" class="jmSpocActions"><input name="message" required maxlength="2000" placeholder="Message main office" value="${esc(draft)}"><button class="p">Send</button></form><small id="chatStatus"></small>`;
  drawChat();chatFetch();
  $('chatForm').elements.message.oninput=e=>draft=e.target.value;
  $('chatForm').onsubmit=async e=>{
   e.preventDefault();const f=e.target,v=f.elements.message.value.trim();if(!v||chatBusy)return;
   pendingMessage=pendingMessage?.text===v?pendingMessage:{text:v,id:crypto.randomUUID()};
   f.querySelector('button').disabled=true;
   if(await chatFetch(pendingMessage)){if(f.elements.message.value.trim()===v){f.reset();f.elements.message.value='';draft=''}pendingMessage=null}
   f.querySelector('button').disabled=false
  }
 }else{
  c.innerHTML=`<article class="jmSpocRecord"><h2>SPOC biodata</h2>${Object.entries(data.profile).filter(([,v])=>v).map(([k,v])=>`<p><b>${esc(k)}</b> · ${esc(v)}</p>`).join('')}<p>Assigned areas · ${data.areas.map(r=>r.serial).join(', ')}</p><button id="disconnect">Forget device / sign out</button></article>`;
  $('disconnect').onclick=$('forget').onclick
 }
}
function profileLink(value){
 try{const url=new URL(value);if(url.protocol==='https:'&&!url.username&&!url.password)return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">Social profile ↗</a> `}catch{}
 return ''
}
function field(k,label,value='',type='text',required=false,max=120){
 return `<label>${label}${required?' *':''}<input name="${k}" type="${type}" value="${esc(value)}" ${required?'required':''} maxlength="${max}" ${type==='number'?'min="0" max="120" step="1"':''}></label>`
}
function dropdown(k,label,options,value=''){
 return `<label>${label}<select name="${k}">${[...new Set(['',...options,value||''])].map(v=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(v||'Not provided')}</option>`).join('')}</select></label>`
}
function memberForm(m={},i=0){
 const head=i===0;
 return `<fieldset data-member><legend>${head?'Family head':'Family member '+i}</legend>
 <div class="spocForms">${field('name','Full name',m.name,'text',true)}${field('relation','Relation',m.relation||(head?'Head':''),'text',false,60)}
 ${field('dob','Date of birth',m.dob,'date',true)}${field('age','Age',m.age,'number')}
 ${field('phone','Mobile',m.phone,'tel',head,30)}${dropdown('gender','Gender',['Male','Female','Other'],m.gender)}
 ${field('education','Education',m.education)}${field('occupation','Occupation',m.occupation)}
 ${field('social','Social profile · https://',m.social,'url',false,500)}${dropdown('party','Party preference · optional',['BJP','Congress','AAP','JJP','INLD','Other/Undecided'],m.party)}
 </div><label class="checkLine"><input type="checkbox" name="partyConsent" ${m.partyConsent?'checked':''}>This person voluntarily shared a preference and agreed to record it.</label>
 ${head?'':'<button type="button" data-remove>Remove member</button>'}</fieldset>`
}
function editFamily(entry){
 const d=$('editor'),v=entry?.body||{members:[{}]},selected=areaId,entryId=entry?.id||crypto.randomUUID();
 const people=v.members.map((m,i)=>i?m:{...m,name:v.head||m.name,phone:v.phone||m.phone});
 const legacy=entry&&!v.headFirst&&(v.head!==v.members[0].name||v.phone&&v.members[0].phone&&v.phone!==v.members[0].phone);
 d.innerHTML=`<div class="jmSpocActions"><h2>${entry?'Edit':'Add'} family · Area ${activeArea().serial}</h2><button type="button" data-close>Close</button></div>
 <form id="entryForm"><div class="spocForms">${field('house','House no.',v.house,'text',false,100)}${field('address','Address',v.address,'text',false,500)}
 ${legacy?field('oldHead','Existing family label',v.head,'text',true)+field('oldPhone','Existing household contact',v.phone,'tel',false,30):''}</div>
 <div id="members">${(legacy?v.members:people).map(memberForm).join('')}</div>
 <button type="button" id="newMember">＋ Add family member</button>
 <label>Notes<textarea name="notes" maxlength="3000">${esc(v.notes)}</textarea></label>
 <label class="checkLine"><input type="checkbox" name="consent" required ${v.consent?'checked':''}>The family agreed to record and share these details with the Candidate.</label>
 <label class="checkLine"><input type="checkbox" name="noMessages" ${v.noMessages?'checked':''}>Do not contact</label>
 <p class="danger" role="alert" data-error></p><button class="p" type="submit">Save family & sync</button></form>`;
 const f=$('entryForm'),members=$('members');
 function bind(){
  $('newMember').disabled=members.children.length>=40;
  [...members.children].forEach((fs,i)=>{
   if(i){fs.querySelector('legend').textContent='Family member '+i;fs.querySelector('[data-remove]').onclick=()=>{fs.remove();bind()}}
   const party=fs.querySelector('[name=party]'),consent=fs.querySelector('[name=partyConsent]');
   party.onchange=()=>{consent.required=!!party.value;if(!party.value)consent.checked=false};
   party.onchange()
  })
 }
 bind();$('newMember').onclick=()=>{if(members.children.length>=40)return;members.insertAdjacentHTML('beforeend',memberForm({},members.children.length));bind();members.lastElementChild.querySelector('input').focus()};
 d.querySelector('[data-close]').onclick=()=>d.close();
 f.onsubmit=async e=>{
  e.preventDefault();
  const list=[...members.querySelectorAll('[data-member]')].map(fs=>Object.fromEntries([...fs.querySelectorAll('input,select')].map(i=>[i.name,i.type==='checkbox'?i.checked:i.value])));
  const body={headFirst:!legacy,head:legacy?f.elements.oldHead.value:list[0].name,phone:legacy?f.elements.oldPhone.value:list[0].phone,house:f.elements.house.value,address:f.elements.address.value,notes:f.elements.notes.value,consent:f.elements.consent.checked,noMessages:f.elements.noMessages.checked,members:list};
  await saveEntry(f,d,'family',selected,entry,entryId,body)
 };
 d.showModal()
}
function editNote(entry){
 const d=$('editor'),v=entry?.body||{},selected=areaId,entryId=entry?.id||crypto.randomUUID();
 d.innerHTML=`<div class="jmSpocActions"><h2>Local issue / note / task</h2><button type="button" data-close>Close</button></div>
 <form><label>Type<select name="type" ${v.type==='issue'?'disabled':''}>${['issue','note','task'].map(t=>`<option ${v.type===t?'selected':''}>${t}</option>`).join('')}</select></label>
 ${field('day','Date',v.day||new Date(Date.now()+19800000).toISOString().slice(0,10),'date',true)}
 <label>Details<textarea name="text" required maxlength="3000">${esc(v.text)}</textarea></label>
 <label class="checkLine"><input type="checkbox" name="done" ${v.done?'checked':''}>Complete</label><p data-workflow>Office status · ${esc(v.status||(v.done&&v.type==='issue'?'Resolved':'Pending'))}</p>
 <p data-error role="alert" class="danger"></p><button type="submit" class="p">Save & sync</button></form>`;
 d.querySelector('[data-close]').onclick=()=>d.close();const f=d.querySelector('form');
 f.elements.type.onchange=()=>{const issue=f.elements.type.value==='issue';f.elements.done.parentElement.hidden=issue;f.querySelector('[data-workflow]').hidden=!issue;f.querySelector('.p').textContent=issue?'Submit to Pending Issues':'Save & sync'};
 f.elements.type.onchange();
 f.onsubmit=async e=>{e.preventDefault();await saveEntry(f,d,'note',selected,entry,entryId,{type:f.elements.type.value,day:f.elements.day.value,text:f.elements.text.value,done:f.elements.done.checked})};d.showModal()
}
async function saveEntry(f,d,kind,area,entry,entryId,body){
 const b=f.querySelector('button[type=submit]');b.disabled=true;
 try{
  await api('save',{kind,area,entryId,version:entry?.version||0,body});
  d.close();offset=0;q='';
  try{const channel=new BroadcastChannel('janmat.spoc.refresh');channel.postMessage('records');channel.close()}catch{}
  if(await refresh(true))status('Saved and synced · Booth '+data.booth+' · Area '+activeArea().serial);
  else if(key)status('Saved. Refresh to load the updated list.')
 }catch(e){f.querySelector('[data-error]').textContent=e.message+' — your form is still open.';b.disabled=false}
}
function drawChat(){
 const c=$('chatRows');if(!c)return;
 c.innerHTML=chatRows.map(m=>`<div class="jmSpocMessage ${m.side==='spoc'?'mine':''}"><small>${m.side==='spoc'?'You':m.side==='broadcast'?'Office · Broadcast':'Office'} · ${esc(new Date(m.created).toLocaleString())}</small><div>${esc(m.text)}</div></div>`).join('');c.scrollTop=c.scrollHeight
}
async function chatFetch(p){
 if(chatBusy||tab!=='chat'||!valid(key))return false;
 chatBusy=true;
 try{
  const r=await api('chat',{after:chatCursor,...(p?{message:p.text,clientId:p.id}:{})});
  for(const m of r.messages){chatRows.push(m);chatCursor=Math.max(chatCursor,m.seq)}
  if(r.messages.length)drawChat();if($('chatStatus'))$('chatStatus').textContent='Synced';return true
 }catch(e){if($('chatStatus'))$('chatStatus').textContent=e.message;return false}finally{chatBusy=false}
}
if(valid(key)&&(!incoming||incoming===key))refresh(true);else if(!valid(incoming)){status('Private installation link required.');$('connect').hidden=false;$('manual').hidden=false}
setInterval(()=>{if(!document.hidden&&tab==='chat')chatFetch()},4000);
setInterval(()=>{if(data&&!document.hidden&&!$('editor').open&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))refresh(false)},15000);

}
