import {icon} from './icons.mjs';
import {blank,defaults,colors,typeNames,uid,createDeck,saveNote,addNotes,queue,today,settingsFor,steps,weights,deckIds,isDue,gradeCard,undoGrade,summary,scheduler,variants,DAY} from './model.mjs';
import {Store,connection,saveConnection} from './storage.mjs';
import {parseUpload,parseList,verifyBackup,csvCell} from './import.mjs';
import {e,num,button,chrome,home,decksView,filtered,browse,browseResults,statistics,importView,settingsView,study,more,selectDeck,validMedia} from './view.mjs';

const $=(selector,root=document)=>root.querySelector(selector);
const main=$('#main');
const modal=$('#modal');
let data=blank(), view='home', deckId='', statsDeck='', status='local', statusDetail='', toastTimer, installPrompt, pendingFile, pendingImport, session;
let filters={query:'',deck:'',state:'',page:0};
const selected=new Set();
let activeDialogAction, modalTrigger, optimizer;
const pages=new Set(['home','decks','browse','stats','import','settings','more','study']);
const store=new Store((updated,switched)=>{
  data=updated;
  if(switched) {pendingImport=null;selected.clear();if(view==='study'){session=null;view='home';}}
  if(view==='study'&&session) {
    const card=data.cards.find(c=>c.id===session.card);
    if(!card && session.card) advance();
    else if(switched) render();
    else renderChrome();
  } else if(!document.activeElement?.matches('textarea,input,select')) render();
  else renderChrome();
},(next,detail='')=>{status=next;statusDetail=detail;renderChrome();},()=>{
  openDialog('Set a new password','<form id="password-form"><label>New password<input type="password" minlength="8" name="password" autocomplete="new-password" required></label><div class="form-actions"><button class="btn primary">Save password</button></div><p class="form-error" role="alert"></p></form>');
});

function renderChrome() {
  const shell=chrome(data,view,store.user,status);
  if($('#sidebar').innerHTML!==shell.sidebar)$('#sidebar').innerHTML=shell.sidebar;
  if($('#topbar').innerHTML!==shell.top)$('#topbar').innerHTML=shell.top;
  if($('#mobile-nav').innerHTML!==shell.mobile)$('#mobile-nav').innerHTML=shell.mobile;
}
function render() {
  document.documentElement.dataset.theme=data.settings.theme;
  document.body.classList.toggle('study-mode',view==='study');
  renderChrome();
  const views={home:()=>home(data),decks:()=>decksView(data,deckId),browse:()=>browse(data,filters,selected),
    stats:()=>statistics(data,statsDeck),import:()=>importView(data),settings:()=>settingsView(data),more,study:()=>session?study(data,session):home(data)};
  main.innerHTML=(views[view]??views.home)();
  if(view==='import'&&pendingFile) setFileLabel(pendingFile);
  if(view==='import'&&pendingImport)renderImportPreview();
}
function readRoute() {
  const [name,rawId]=location.hash.slice(1).split('/');
  if(name==='main')return;
  const next=pages.has(name)&&name!=='study'?name:'home';
  if(view==='study'&&name==='study')return;
  if(next==='decks') {try {deckId=decodeURIComponent(rawId??'');}catch {deckId='';}}
  view=next;
  render();
}
function go(next,id='') {
  if(!pages.has(next))return;
  if(next==='import'&&view!=='import'){pendingFile=null;pendingImport=null;}
  view=next;
  if(next==='decks')deckId=id;
  if(next==='study')history.replaceState({},'',location.pathname+location.search+'#study');
  else {
    const route='#'+next+(id?'/'+encodeURIComponent(id):'');
    if(location.hash!==route) history.pushState({},'',location.pathname+location.search+route);
  }
  render();
  main.focus({preventScroll:true});
  window.scrollTo({top:0,behavior:'instant'});
}
window.addEventListener('popstate',readRoute);
window.addEventListener('hashchange',readRoute);
function toast(message) {
  const el=$('#toast');
  el.textContent=message;el.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.hidden=true,4400);
}
function save(redraw=true) {
  store.save(data).catch(error=>toast(error.message));
  if(redraw)render();
}
function openDialog(title,content) {
  if(!modal.open)modalTrigger=document.activeElement;
  modal.innerHTML='<div class="modal-head"><h2 id="dialog-title">'+e(title)+'</h2><button class="ico" data-act="close" aria-label="Close">'+icon('close',22)+'</button></div>'+content;
  modal.setAttribute('aria-labelledby','dialog-title');
  if(!modal.open)modal.showModal();
}
function close() {
  if(modal.open)modal.close();
}
modal.addEventListener('close',()=>{optimizer?.terminate();optimizer=null;if(modalTrigger?.isConnected)modalTrigger.focus();});
modal.addEventListener('click',event=>{if(event.target===modal){const box=modal.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)close();}});
function confirmAction(title,text,label,action) {
  activeDialogAction=action;
  openDialog(title,'<p>'+e(text)+'</p><div class="form-actions">'+button('close','Cancel')+button('confirm',label,'','danger')+'</div>');
}
function formError(form,value) {
  const error=$('.form-error',form);
  if(error)error.textContent=value;
  else if(value) toast(value);
}
const errText=error=>error?.message||String(error);
function download(name,text,type) {
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=document.createElement('a');
  link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function exportCsv(id='') {
  const decks=deckIds(data,id);
  const names=new Map(data.decks.map(d=>[d.id,d.name]));
  const rows=data.notes.filter(n=>decks.has(n.deckId)).map(n=>[n.front,n.back,n.tags.join(' '),n.extra,names.get(n.deckId)].map(csvCell).join(','));
  download('recall-shelf-notes.csv','Front,Back,Tags,Extra,Deck\r\n'+rows.join('\r\n'),'text/csv;charset=utf-8');
}
function backup() {
  download('recall-shelf-backup.json',JSON.stringify({kind:'recall-shelf-backup',exported:new Date().toISOString(),collection:data},null,2),'application/json');
}
function deckForm(id='',parent='') {
  const deck=data.decks.find(d=>d.id===id);
  const forbidden=deck?deckIds(data,id):new Set();
  const possible={decks:data.decks.filter(d=>!forbidden.has(d.id))};
  openDialog(deck?'Edit deck':'New deck','<form id="deck-form" data-id="'+e(id)+'"><label>Name<input name="name" maxlength="100" required placeholder="e.g. Japanese vocabulary" value="'+e(deck?.name)+'" autofocus></label><label>Description<input name="description" maxlength="180" placeholder="Optional" value="'+e(deck?.description)+'"></label><label>Parent deck<select name="parent">'+selectDeck(possible,deck?.parent||parent,'Top level')+'</select></label><fieldset><legend>Deck color</legend><div class="swatches">'+colors.map(c=>'<label class="swatch '+c+'" title="'+c+'"><input type="radio" name="color" value="'+c+'" aria-label="'+c+'" '+(c===(deck?.color||'blue')?'checked':'')+'><span></span></label>').join('')+'</div></fieldset><div class="form-actions">'+button('close','Cancel')+'<button class="btn primary" type="submit">'+(deck?'Save deck':'Create deck')+'</button></div><p class="form-error" role="alert"></p></form>');
}
function deckMenu(id) {
  const deck=data.decks.find(d=>d.id===id);
  if(!deck)return;
  const attr='data-id="'+e(id)+'"';
  openDialog(deck.name,'<div class="menu-list">'+button('edit-deck','Edit deck','edit','quiet',attr)+button('schedule','Scheduling options','settings','quiet',attr)+button('custom','Custom study','filter','quiet',attr)+button('browse-deck','Browse cards','cards','quiet',attr)+button('export-deck','Export deck CSV','download','quiet',attr)+button('delete-deck','Delete deck','close','quiet subdued-danger',attr)+'</div>');
}
function optionsForm(id) {
  const deck=data.decks.find(d=>d.id===id);
  if(!deck)return;
  const opts=settingsFor(data,id);
  const field=(key,label,min,max)=>'<label>'+label+'<input type="number" name="'+key+'" min="'+min+'" max="'+max+'" value="'+e(opts[key])+'" required></label>';
  const textField=(key,label)=>'<label>'+label+'<input name="'+key+'" value="'+e(opts[key])+'" placeholder="e.g. 1m 10m"></label>';
  const select=(key,label,pairs)=>'<label>'+label+'<select name="'+key+'">'+pairs.map(([k,l])=>'<option value="'+k+'" '+(opts[key]===k?'selected':'')+'>'+l+'</option>').join('')+'</select></label>';
  const check=(key,label)=>'<label class="check-line"><input type="checkbox" name="'+key+'" '+(opts[key]?'checked':'')+'> '+label+'</label>';
  openDialog('Scheduling options','<form id="options-form" data-id="'+e(id)+'"><p class="muted">'+e(deck.name)+' · FSRS-6</p><div class="form-grid">'+field('newLimit','New cards per day',0,10000)+field('reviewLimit','Reviews per day',0,100000)+field('retention','Desired retention (%)',70,99)+field('maxInterval','Maximum interval (days)',1,36500)+textField('learning','Learning steps')+textField('relearning','Relearning steps')+field('leech','Leech threshold (0 disables)',0,100)+select('leechAction','When a card becomes a leech',[['tag','Tag the note'],['suspend','Tag and suspend']])+select('reviewOrder','Review order',[['due','Oldest due first'],['difficulty','Hardest first'],['interval','Shortest interval first']])+select('newOrder','New card order',[['added','Oldest added first'],['random','Random by day']])+select('newPosition','Show new cards',[['after','After reviews'],['before','Before reviews'],['mix','Mixed with reviews']])+'</div>'+check('bury','Bury related new and review cards until the next study day')+check('fuzz','Spread reviews across nearby days')+check('shortTerm','Use FSRS short-term scheduling')+check('ignoreReviewLimit','Allow new cards when the review limit is reached')+check('autoAudio','Autoplay card audio where supported')+'<details><summary>Advanced FSRS weights</summary><label>Custom FSRS-6 weights<textarea name="weights" rows="3" placeholder="Leave empty to use standard FSRS-6 weights" spellcheck="false">'+e(opts.weights)+'</textarea></label><p class="muted">Paste a compatible 21-value parameter set or train on this deck’s review history. Save options to apply the result.</p>'+button('train-weights','Train FSRS weights','bolt')+'<p class="muted" id="training-status" role="status"></p></details><label class="check-line"><input type="checkbox" name="reschedule"> Recalculate current review due dates with these settings</label><div class="form-actions">'+button('close','Cancel')+'<button class="btn primary" type="submit">Save options</button></div><p class="form-error" role="alert"></p></form>');
}
function trainWeights(control) {
  const form=$('#options-form');
  const feedback=$('#training-status',form);
  const ids=deckIds(data,form.dataset.id);
  const present=new Set(data.cards.filter(c=>ids.has(c.deckId)).map(c=>c.id));
  const ordered=data.reviews.filter(r=>present.has(r.cardId)&&!r.undone).sort((a,b)=>a.at-b.at);
  const histories=[], current=new Map();
  for(const r of ordered) {
    let item=current.get(r.cardId);
    if(!item||+r.before?.state===0){item={key:r.cardId+(item?r.id:''),rows:[],day:null};current.set(r.cardId,item);histories.push(item.rows);}
    const day=Date.parse(today(data,r.at)+'T00:00:00Z');
    item.rows.push([item.day===null?0:Math.max(0,Math.round((day-item.day)/DAY)),r.grade,item.key]);
    item.day=day;
  }
  optimizer?.terminate();
  const worker=new Worker(new URL('./optimizer.mjs',import.meta.url),{type:'module'});
  optimizer=worker;control.disabled=true;feedback.textContent='Training on this device…';
  const finish=text=>{
    worker.terminate();if(optimizer===worker)optimizer=null;
    control.disabled=false;feedback.textContent=text;
  };
  worker.onerror=()=>finish('The training worker could not start in this browser.');
  worker.onmessage=({data:message})=>{
    if(message.error)finish(message.error);
    else if(message.result) {
      const r=message.result;
      if(r.improved) form.elements.weights.value=r.parameters.join(', ');
      finish(r.improved?'Validation improved across held-out cards. Review the new weights and save options to apply them.':'The trained weights did not improve recall predictions on held-out cards. Current weights are unchanged.');
    } else feedback.textContent='Training progress · '+message.progress+'%';
  };
  worker.postMessage({histories,shortTerm:form.elements.shortTerm.checked,relearningSteps:steps(form.elements.relearning.value).length});
}
function noteForm(deck='',cardId='') {
  const card=data.cards.find(c=>c.id===cardId);
  const note=card&&data.notes.find(n=>n.id===card.noteId);
  if(!data.decks.length){deckForm();toast('Create a deck to add a note.');return;}
  const type=note?.type||'basic';
  openDialog(note?'Edit note':'Add note','<form id="note-form" data-id="'+e(note?.id)+'"><div class="form-grid"><label>Deck<select name="deck" required>'+selectDeck(data,note?.deckId||deck||data.decks[0].id,'Select a deck')+'</select></label><label>Note type<select name="type">'+Object.entries(typeNames).map(([t,x])=>'<option value="'+t+'" '+(type===t?'selected':'')+'>'+e(x)+'</option>').join('')+'</select></label></div><p class="form-hint" id="note-hint"></p><label>Front<textarea name="front" rows="3" placeholder="Question, word, or symbol">'+e(note?.front)+'</textarea></label><label>Back<textarea name="back" rows="3" placeholder="Answer, definition, or explanation">'+e(note?.back)+'</textarea></label><div class="form-grid"><label>Tags<input name="tags" value="'+e(note?.tags.join(' '))+'" placeholder="Optional"></label><label>Extra detail<input name="extra" value="'+e(note?.extra)+'" placeholder="Optional"></label></div><details id="media-editor" '+(type==='occlusion'?'open':'')+'><summary>Images and audio</summary><div class="form-grid">'+[['image','Prompt image','image/png,image/jpeg,image/webp,image/gif,image/avif'],['answerImage','Answer image','image/png,image/jpeg,image/webp,image/gif,image/avif'],['audio','Prompt audio or video','audio/*,video/mp4,video/webm'],['answerAudio','Answer audio or video','audio/*,video/mp4,video/webm']].map(([key,name,accept])=>'<label>'+name+'<input name="'+key+'" type="file" accept="'+accept+'">'+(note?.[key]?'<span class="check-line"><input type="checkbox" name="remove-'+key+'"> Remove existing attachment</span>':'')+'</label>').join('')+'</div></details><div id="mask-editor" hidden><p>Drag across the image to cover an area. Each rectangle creates a card.</p><div id="mask-surface" class="mask-surface"></div>'+button('clear-masks','Clear masks','','text')+'</div><div class="form-actions">'+button('close','Cancel')+'<button class="btn primary" type="submit">'+(note?'Save note':'Add note')+'</button></div><p class="form-error" role="alert"></p></form>');
  const form=$('#note-form');
  form.mediaDraft={image:note?.image||''};
  form.masks=structuredClone(note?.masks??[]);
  noteType(form);
  form.elements.type.addEventListener('change',()=>noteType(form));
  form.elements.image.addEventListener('change',async()=>{
    try {
      form.mediaDraft.image=form.elements.image.files[0]?await readMedia(form.elements.image.files[0]):note?.image||'';
      form.masks=[];
      maskSurface(form);
    } catch(error) {formError(form,errText(error));}
  });
}
function noteType(form) {
  const type=form.elements.type.value;
  $('#note-hint',form).textContent={cloze:'Write {{c1::answer}} or {{c1::answer::hint}} in the front. Use c2 for another card.',reverse:'Creates a card for each direction.',typed:'Type your answer before the card reveals the expected text.',occlusion:'Attach an image and draw the areas to cover.',basic:''}[type];
  $('#mask-editor',form).hidden=type!=='occlusion';
  if(type==='occlusion'){$('#media-editor',form).open=true;maskSurface(form);}
}
function maskSurface(form) {
  const surface=$('#mask-surface',form);
  if(!validMedia(form.mediaDraft.image)){surface.innerHTML='<p class="muted">Add a prompt image to draw masks.</p>';return;}
  surface.innerHTML='<img alt="Image to annotate" src="'+e(form.mediaDraft.image)+'">'+form.masks.map(m=>'<span style="left:'+m.x+'%;top:'+m.y+'%;width:'+m.w+'%;height:'+m.h+'%"></span>').join('');
  let start, ghost;
  const point=event=>{
    const b=surface.getBoundingClientRect();
    return [Math.max(0,Math.min(100,(event.clientX-b.left)/b.width*100)),Math.max(0,Math.min(100,(event.clientY-b.top)/b.height*100))];
  };
  surface.onpointerdown=event=>{
    if(event.button!==0)return;
    start=point(event);
    ghost=document.createElement('span');surface.append(ghost);
    surface.setPointerCapture(event.pointerId);
  };
  const move=event=>{
    const at=point(event);
    const mask={x:Math.min(start[0],at[0]),y:Math.min(start[1],at[1]),w:Math.abs(start[0]-at[0]),h:Math.abs(start[1]-at[1])};
    Object.assign(ghost.style,{left:mask.x+'%',top:mask.y+'%',width:mask.w+'%',height:mask.h+'%'});
    return mask;
  };
  surface.onpointermove=event=>{if(start)move(event);};
  surface.onpointercancel=()=>{if(start){start=null;ghost.remove();}};
  surface.onpointerup=event=>{
    if(!start)return;
    const mask=move(event);start=null;
    if(mask.w>=2&&mask.h>=2&&form.masks.length<50)form.masks.push(mask);else ghost.remove();
  };
}
function readMedia(file) {
  if(file.size>950000)return Promise.reject(new Error('Each media attachment must be 950 KB or smaller.'));
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>validMedia(reader.result)?resolve(reader.result):reject(new Error('Use an image, audio clip, or MP4/WebM attachment.'));
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}
function cardMenu(id) {
  const card=data.cards.find(c=>c.id===id);
  if(!card)return;
  const attr='data-id="'+e(id)+'"';
  openDialog('Card options','<div class="menu-list">'+button('edit-card','Edit note','edit','quiet',attr)+button('card-info','Card info and history','info','quiet',attr)+button('flag-card','Set flag','flag','quiet',attr)+button('bury-card',card.buried>=today(data)?'Unbury card':'Bury until next study day','clock','quiet',attr)+button('suspend-card',card.suspended?'Resume card':'Suspend card','pause','quiet',attr)+button('due-card','Set due date','calendar','quiet',attr)+button('reset-card','Reset to new','undo','quiet',attr)+button('delete-note','Delete note and its cards','close','quiet subdued-danger',attr)+'</div>');
}
function cardInfo(id) {
  const c=data.cards.find(x=>x.id===id);
  if(!c)return;
  const opts=settingsFor(data,c.deckId);
  const rows=data.reviews.filter(x=>x.cardId===id&&!x.undone).sort((a,b)=>b.at-a.at).slice(0,50);
  const f=(v,d=2)=>Number.isFinite(Number(v))?Number(v).toFixed(d):'—';
  openDialog('Card info','<dl class="info-grid"><div><dt>Next due</dt><dd>'+e(+c.state.state===0?'New card':new Date(c.state.due).toLocaleString())+'</dd></div><div><dt>Interval</dt><dd>'+e(c.state.scheduled_days)+' days</dd></div><div><dt>Difficulty</dt><dd>'+f(c.state.difficulty)+'</dd></div><div><dt>Stability</dt><dd>'+f(c.state.stability)+' days</dd></div><div><dt>Retrievability</dt><dd>'+e(+c.state.state===0?'—':scheduler(opts).get_retrievability(c.state))+'</dd></div><div><dt>Lapses</dt><dd>'+e(c.state.lapses)+'</dd></div></dl><h3>Review history</h3>'+(rows.length?'<div class="history-list">'+rows.map(r=>'<div><span>'+e(new Date(r.at).toLocaleString())+'</span><strong>'+['Again','Hard','Good','Easy'][r.grade-1]+'</strong></div>').join('')+'</div>':'<p class="muted">This card has no review history.</p>'));
}
function updateCard(id,change,message) {
  const c=data.cards.find(x=>x.id===id);
  if(!c)return;
  change(c);
  close();
  save(false);
  if(view==='study'){if(c.suspended||c.buried>=today(data)) {if(session.custom)session.queue=session.queue.filter(x=>x!==c.id);advance();}else render();}
  else render();
  toast(message);
}
function bulkDialog() {
  if(!selected.size)return;
  openDialog('Manage selected cards','<form id="bulk-form"><label>Action<select name="action"><option value="suspend">Suspend selected cards</option><option value="resume">Resume selected cards</option><option value="bury">Bury until next study day</option><option value="unbury">Unbury selected cards</option><option value="move">Move selected notes to this deck</option><option value="tag">Add tags to selected notes</option><option value="untag">Remove tags from selected notes</option></select></label><label>Destination deck<select name="deck">'+selectDeck(data,'','Select a deck')+'</select></label><label>Tags<input name="tags" placeholder="Separate tags with spaces"></label><div class="form-actions">'+button('close','Cancel')+'<button class="btn primary">Apply</button></div><p class="form-error" role="alert"></p></form>');
}
function customDialog(id) {
  openDialog('Custom study','<form id="custom-form"><div class="form-grid"><label>Deck<select name="deck">'+selectDeck(data,id)+'</select></label><label>Include<select name="mode"><option value="query">All matching cards</option><option value="due">Due now</option><option value="new">New cards</option><option value="ahead">Due within the next 7 days</option><option value="again">Forgotten in the last 7 days</option></select></label><label>Card limit<input name="limit" type="number" min="1" max="10000" value="30" required></label><label>Order<select name="order"><option value="due">Earliest due first</option><option value="random">Random</option><option value="hard">Hardest first</option></select></label></div><label>Search filter<input name="query" placeholder="e.g. tag:vocabulary"></label><label class="check-line"><input name="reschedule" type="checkbox"> Update scheduling and review history</label><div class="form-actions">'+button('close','Cancel')+'<button class="btn primary">Start custom study</button></div><p class="form-error" role="alert"></p></form>');
}
function startStudy(root='',custom=null) {
  session={root,custom:!!custom,reschedule:!!custom?.reschedule,queue:custom?.ids??[],done:0,attempts:{},last:null,card:null,started:Date.now()};
  go('study');
  advance();
}
function advance(preferred) {
  if(!session)return;
  const list=session.custom?session.queue:queue(data,session.root).all.map(c=>c.id);
  session.card=preferred??list[0]??null;
  session.revealed=false;
  session.typed='';
  session.started=Date.now();
  render();
  if(session.card&&$('#typed-answer')&&matchMedia('(pointer:fine)').matches)$('#typed-answer').focus({preventScroll:true});
  if(session.card&&settingsFor(data,data.cards.find(c=>c.id===session.card)?.deckId).autoAudio)$('.card-face audio')?.play().catch(()=>{});
}
function reveal() {
  if(!session?.card||session.revealed)return;
  session.typed=$('#typed-answer')?.value||'';
  session.revealed=true;session.revealedAt=Date.now();render();
  const card=data.cards.find(c=>c.id===session.card);
  if(card&&settingsFor(data,card.deckId).autoAudio) $('.answer-area audio')?.play().catch(()=>{});
  $('.grade[data-grade="3"]')?.focus({preventScroll:true});
}
function rate(grade) {
  if(!session?.revealed||grade<1||grade>4)return;
  const card=data.cards.find(c=>c.id===session.card);
  if(!card)return advance();
  const last={id:card.id,queue:[...session.queue],attempts:{...session.attempts}};
  if(!session.custom||session.reschedule) {
    const now=session.revealedAt;
    const log=gradeCard(data,card,grade,now,Math.max(0,Math.min(10*60000,Date.now()-session.started)));
    last.log=log.id;
    save(false);
  }
  if(session.custom) {
    session.queue=session.queue.filter(x=>x!==card.id);
    if(grade===1&&!session.reschedule&&(session.attempts[card.id]??0)<3) {
      session.attempts[card.id]=(session.attempts[card.id]??0)+1;
      session.queue.push(card.id);
    }
    session.queue=session.queue.filter(id=>{
      const c=data.cards.find(x=>x.id===id);
      return c&&!c.suspended&&c.buried<today(data);
    });
  }
  session.last=last;
  session.done++;
  advance();
}
function undo() {
  if(!session?.last)return;
  const last=session.last;
  if(last.log&&!undoGrade(data,last.log)) {toast('This answer could not be undone.');return;}
  if(last.log) save(false);
  session.queue=last.queue;session.attempts=last.attempts;
  session.last=null;session.done=Math.max(0,session.done-1);
  advance(last.id);
  toast('Last answer undone.');
}
function account() {
  const cloud=connection();
  const details=statusDetail?'<p class="form-error" role="status">'+e(statusDetail)+'</p>':'';
  if(store.user) {
    openDialog('Account & sync','<p>Signed in as <strong>'+e(store.user.email)+'</strong></p><p class="muted">'+e({synced:'Your workspace is synced.',syncing:'Sync is in progress.',offline:'Changes are saved on this device.',error:'Sync needs attention.'}[status]??'Your workspace is saved on this device.')+'</p>'+details+'<div class="menu-list">'+button('sync-now','Sync now','cloud','quiet')+button('transfer','Copy this device’s guest decks','layers','quiet')+button('signout','Sign out','user','quiet')+'</div>');
  } else if(cloud.url&&cloud.publishableKey) {
    openDialog('Account & sync','<form id="auth-form"><p>Sign in to keep your decks and review history in sync.</p><label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="current-password" minlength="8"></label><div class="form-actions"><button class="btn secondary" name="mode" value="signup" type="submit">Create account</button><button class="btn primary" name="mode" value="signin" type="submit">Sign in</button></div><div class="actions auth-extra"><button class="inline" name="mode" value="reset" type="submit">Send password reset email</button><button class="inline" data-act="connect" type="button">Connection settings</button></div><p class="form-error" role="alert"></p></form>'+details);
  } else connect();
}
function connect() {
  const cloud=connection();
  openDialog('Connect to Supabase','<p>Run the included <code>supabase/schema.sql</code> in your project’s SQL Editor. Then enter your project URL and publishable key.</p><form id="connect-form"><label>Supabase project URL<input name="url" type="url" autocomplete="off" placeholder="https://your-project.supabase.co" value="'+e(cloud.url)+'" required></label><label>Publishable key<input name="key" autocomplete="off" spellcheck="false" value="'+e(cloud.publishableKey)+'" placeholder="sb_publishable_…" required></label><p class="muted">For password reset and email confirmation, allow <code>'+e(location.origin+location.pathname)+'</code> in your project’s Auth URL configuration.</p><div class="form-actions">'+(cloud.url?button('disconnect','Reset connection','','quiet'):'')+button('close','Cancel')+'<button type="submit" class="btn primary">Save connection</button></div><p class="form-error" role="alert"></p></form>');
}
function setFileLabel(file) {
  const el=$('#file-name');
  if(!el)return;
  el.hidden=!file;el.textContent=file?file.name:'';
}
function renderImportPreview() {
  const target=$('#import-result');
  if(!target||!pendingImport)return;
  if(pendingImport.backup) {
    target.innerHTML='<div class="import-preview"><h3>Recall Shelf backup</h3><p>'+e(num(pendingImport.collection.cards.length))+' cards and '+e(num(pendingImport.collection.reviews.length))+' review records.</p>'+button('restore','Restore backup','upload','primary')+'</div>';
    return;
  }
  const rows=pendingImport.rows;
  target.innerHTML='<div class="import-preview"><h3>'+num(rows.length)+' '+(rows.length===1?'note':'notes')+' found</h3>'+
    (rows.some(x=>x.missingMedia)?'<p class="muted">Some package attachments exceed the media limit or use an unsupported format.</p>':'')+
    '<div class="table-scroll"><table><thead><tr><th>Front</th><th>Back</th><th>Tags</th></tr></thead><tbody>'+rows.slice(0,8).map(r=>'<tr><td>'+e(r.front||'(Media)')+'</td><td>'+e(r.back||'—')+'</td><td>'+e(r.tags?.join(', ')||'—')+'</td></tr>').join('')+'</tbody></table></div>'+
    (rows.length>8?'<p class="muted">Previewing 8 of '+num(rows.length)+' notes.</p>':'')+button('apply-import','Import '+num(rows.length)+' notes','upload','primary')+'</div>';
}
function applyImport() {
  if(!pendingImport?.rows?.length)return;
  const {rows,deck,deckName,type,dedupe}=pendingImport;
  const findDeck=name=>{
    const parts=String(name||deckName||'Imported cards').split('::').map(x=>x.trim()).filter(Boolean);
    let parent='', found;
    for(const part of parts.length?parts:['Imported cards']) {
      found=data.decks.find(d=>d.parent===parent&&d.name.toLowerCase()===part.toLowerCase());
      if(!found) {found=createDeck(part,'blue','',parent);data.decks.push(found);}
      parent=found.id;
    }
    return found;
  };
  const key=n=>[n.deckId,n.type,n.front.trim().toLowerCase(),n.image?.slice(-130)||''].join('\x1f');
  const known=new Set(data.notes.map(key));
  const newNotes=[];
  for(const row of rows) {
    const kind=type==='auto'?(row.type&&row.type!=='occlusion'?row.type:/{{c\d+::/i.test(row.front)?'cloze':'basic'):type;
    const entry={id:uid(),deckId:'',type:kind,front:row.front,back:row.back,extra:row.extra||'',tags:row.tags??[],created:Date.now()};
    for(const field of ['image','answerImage','audio','answerAudio'])if(validMedia(row[field]))entry[field]=row[field];
    if(!variants(entry).length)continue;
    const dest=data.decks.find(d=>d.id===deck)||findDeck(row.deck);
    entry.deckId=dest.id;
    const k=key(entry);
    if(dedupe&&known.has(k))continue;
    known.add(k);newNotes.push(entry);
  }
  const count=addNotes(data,newNotes);
  pendingImport=null;pendingFile=null;save(false);
  go('decks');
  toast(num(count)+' '+(count===1?'card':'cards')+' imported.');
}

const actions={
  decks:()=>go('decks'),stats:()=>go('stats'),import:()=>go('import'),settings:()=>go('settings'),
  search:()=>{go('browse');$('#browse-search')?.focus();},
  'open-deck':id=>go('decks',id),
  'browse-deck':id=>{close();filters={query:'',deck:id,state:'',page:0};selected.clear();go('browse');},
  'new-deck':id=>deckForm('',id),'edit-deck':id=>deckForm(id),'deck-menu':deckMenu,'schedule':optionsForm,
  'new-card':id=>noteForm(id),'edit-card':id=>noteForm('',id),'card-menu':cardMenu,'card-info':cardInfo,'export-deck':exportCsv,
  'delete-deck':id=>confirmAction('Delete this deck?','This removes its cards and subdecks. A downloaded backup can restore them.','Delete deck',()=>{
    const remove=deckIds(data,id);
    data.decks=data.decks.filter(d=>!remove.has(d.id));
    data.notes=data.notes.filter(n=>!remove.has(n.deckId));
    data.cards=data.cards.filter(c=>!remove.has(c.deckId));
    save(false);go('decks');toast('Deck deleted.');
  }),
  'delete-note':id=>confirmAction('Delete this note?','This removes all cards generated by the note. Review history stays in your collection.','Delete note',()=>{
    const c=data.cards.find(x=>x.id===id);if(!c)return;
    data.notes=data.notes.filter(n=>n.id!==c.noteId);data.cards=data.cards.filter(x=>x.noteId!==c.noteId);
    if(session?.custom)session.queue=session.queue.filter(x=>data.cards.some(c=>c.id===x));
    save(false);if(view==='study')advance();else render();toast('Note deleted.');
  }),
  'reset-card':id=>confirmAction('Reset this card?','The card returns to the new queue. Its review history stays in your collection.','Reset card',()=>updateCard(id,c=>{
    c.state={due:new Date(),stability:0,difficulty:0,elapsed_days:0,scheduled_days:0,learning_steps:0,reps:0,lapses:0,state:0};c.buried='';
  },'Card reset to new.')),
  'flag-card':id=>openDialog('Flag card','<div class="menu-list">'+['Clear flag','Red','Orange','Green','Blue','Purple'].map((s,i)=>button('apply-flag',s,'flag','quiet flag-'+i,'data-id="'+e(id)+'" data-value="'+i+'"')).join('')+'</div>'),
  'apply-flag':(id,b)=>updateCard(id,c=>c.flag=Number(b.dataset.value),'Card flag updated.'),
  'bury-card':id=>updateCard(id,c=>c.buried=c.buried>=today(data)?'':today(data),'Card queue updated.'),
  'suspend-card':id=>updateCard(id,c=>c.suspended=!c.suspended,'Card queue updated.'),
  'due-card':id=>openDialog('Set due date','<form id="due-form" data-id="'+e(id)+'"><label>Review in how many days?<input name="days" type="number" min="0" max="36500" value="0" required></label><div class="form-actions">'+button('close','Cancel')+'<button class="btn primary">Set due date</button></div></form>'),
  'train-weights':(_,control)=>trainWeights(control),
  'clear-masks':()=>{const form=$('#note-form');form.masks=[];maskSurface(form);},
  study:id=>startStudy(id),custom:customDialog,reveal,rate:(_,b)=>rate(Number(b.dataset.grade)),undo,
  'exit-study':()=>{const root=session?.root;session=null;go(root?'decks':'home',root);},
  bulk:bulkDialog,
  'prev-page':()=>{filters.page=Math.max(0,filters.page-1);refreshBrowse();},
  'next-page':()=>{filters.page++;refreshBrowse();},
  'sample-csv':()=>download('recall-shelf-sample.csv','Front,Back,Tags\r\nCapital of Japan?,Tokyo,geography\r\nΩ,Ohm,symbols\r\n','text/csv'),
  'apply-import':applyImport,
  restore:()=>{if(pendingImport?.collection)confirmAction('Restore this backup?','This replaces the current collection and review history. Export your current workspace first if you want to keep a copy.','Restore backup',()=>{data=pendingImport.collection;pendingImport=null;pendingFile=null;save(false);go('home');toast('Backup restored.');});},
  'clear-demo':()=>confirmAction('Start with an empty collection?','This clears this guest workspace, including any notes you added. You can export it from Settings first.','Clear guest workspace',()=>{data=blank();save();toast('Guest workspace cleared.');}),
  backup,'export-csv':()=>exportCsv(),
  'export-reviews':()=>{
    const rows=summary(data,Date.now(),statsDeck).all.map(r=>[new Date(r.at).toISOString(),r.cardId,r.deckId,r.grade,r.duration||0,r.before?.state??''].map(csvCell).join(','));
    download('recall-shelf-reviews.csv','Reviewed at,Card ID,Deck ID,Rating,Duration (ms),Prior state\r\n'+rows.join('\r\n'),'text/csv');
  },
  install:async()=>{
    if(installPrompt){await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;return;}
    openDialog('Install Recall Shelf','<p>On iPhone, open Recall Shelf in Safari, tap Share, then choose <strong>Add to Home Screen</strong>. On desktop, look for the install option in your browser’s address bar or app menu.</p><div class="form-actions">'+button('close','Done','','primary')+'</div>');
  },
  account,connect,
  'sync-now':()=>{close();store.sync();toast('Sync requested.');},
  signout:async()=>{const {error}=await store.client.auth.signOut({scope:'local'});if(error)toast(error.message);else{close();toast('Signed out on this device.');}},
  disconnect:()=>{localStorage.removeItem('recall-supabase');location.reload();},
  transfer:()=>confirmAction('Copy guest decks to this account?','Copies cards you created while signed out on this device. Sample decks are skipped.','Copy guest decks',async()=>{
    try {
      const db=await new Promise((res,rej)=>{const request=indexedDB.open('recall-shelf',1);request.onsuccess=()=>res(request.result);request.onerror=()=>rej(request.error);});
      const guest=await new Promise((res,rej)=>{const request=db.transaction('workspaces').objectStore('workspaces').get('guest');request.onsuccess=()=>res(request.result?.data);request.onerror=()=>rej(request.error);});
      db.close();
      if(!guest) return toast('No guest cards on this device.');
      const notes=guest.notes.filter(n=>!guest.demo||!n.tags.includes('sample')).filter(n=>!data.notes.some(old=>old.id===n.id));
      const relevant=new Set(notes.map(n=>n.deckId));
      for (const id of relevant) {const parent=guest.decks.find(d=>d.id===id)?.parent;if(parent)relevant.add(parent);}
      const present=new Set(data.decks.map(d=>d.id));
      data.decks.push(...guest.decks.filter(d=>relevant.has(d.id)&&!present.has(d.id)));
      const noteIds=new Set(notes.map(n=>n.id));
      const cards=guest.cards.filter(c=>noteIds.has(c.noteId));
      const cardIds=new Set(cards.map(c=>c.id));
      data.notes.push(...notes);data.cards.push(...cards);
      data.reviews.push(...guest.reviews.filter(r=>cardIds.has(r.cardId)));
      save();toast(num(cards.length)+' guest cards copied.');
    } catch(error) {toast(errText(error));}
  }),
  close,confirm:()=>{const fn=activeDialogAction;activeDialogAction=null;close();fn?.();}
};
document.addEventListener('click',event=>{
  const control=event.target.closest('[data-nav],[data-act]');
  if(!control)return;
  if(control.dataset.nav){go(control.dataset.nav);return;}
  const action=actions[control.dataset.act];
  if(action) {event.preventDefault();try{Promise.resolve(action(control.dataset.id??'',control)).catch(error=>toast(errText(error)));}catch(error){toast(errText(error));}}
});
function refreshBrowse() {if(view==='browse'&&$('#browse-results'))$('#browse-results').innerHTML=browseResults(data,filters,selected);}
main.addEventListener('input',event=>{
  if(event.target.id==='browse-search'){filters.query=event.target.value;filters.page=0;refreshBrowse();}
});
main.addEventListener('change',event=>{
  const el=event.target;
  if(el.id==='upload-file'){pendingFile=el.files[0];pendingImport=null;setFileLabel(pendingFile);$('#import-result').innerHTML='';}
  if(el.id==='browse-deck'){filters.deck=el.value;filters.page=0;refreshBrowse();}
  if(el.id==='browse-state'){filters.state=el.value;filters.page=0;refreshBrowse();}
  if(el.id==='stats-deck'){statsDeck=el.value;render();$('#stats-deck').focus();}
  if(el.matches('.row-select')){if(el.checked)selected.add(el.value);else selected.delete(el.value);refreshBrowse();const replacement=[...document.querySelectorAll('.row-select')].find(c=>c.value===el.value);replacement?.focus();}
  if(el.id==='select-visible'){for(const c of document.querySelectorAll('.row-select')){if(el.checked)selected.add(c.value);else selected.delete(c.value);}refreshBrowse();$('#select-visible')?.focus();}
});
main.addEventListener('dragover',event=>{
  const zone=event.target.closest('#dropzone');if(zone){event.preventDefault();zone.classList.add('dragging');}
});
main.addEventListener('dragleave',event=>event.target.closest('#dropzone')?.classList.remove('dragging'));
main.addEventListener('drop',event=>{
  const zone=event.target.closest('#dropzone');if(!zone)return;
  event.preventDefault();zone.classList.remove('dragging');
  pendingFile=event.dataTransfer.files[0];pendingImport=null;setFileLabel(pendingFile);$('#import-result').innerHTML='';
});
document.addEventListener('keydown',event=>{
  if(modal.open||event.repeat)return;
  if(view==='study'&&session?.card) {
    if($('#typed-answer')===event.target&&event.key==='Enter'){event.preventDefault();reveal();return;}
    if(event.target.matches('input,textarea,select,audio,video'))return;
    if(event.key===' '&&(!session.revealed||!event.target.closest('button'))){event.preventDefault();if(!session.revealed)reveal();else rate(3);}
    if(session.revealed&&/^[1-4]$/.test(event.key)){event.preventDefault();rate(Number(event.key));}
    if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'){event.preventDefault();undo();}
  }
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();actions.search();}
});
const formHandlers={
  'deck-form':(form,f)=>{
    const name=f.get('name').trim();if(!name)throw new Error('Enter a deck name.');
    const parent=f.get('parent');
    if(data.decks.some(d=>d.parent===parent&&d.name.toLowerCase()===name.toLowerCase()&&d.id!==form.dataset.id))throw new Error('That name is already in use here.');
    let deck=data.decks.find(d=>d.id===form.dataset.id);
    if(deck){Object.assign(deck,{name,color:f.get('color'),description:f.get('description').trim(),parent});}
    else {deck=createDeck(name,f.get('color'),f.get('description').trim(),parent);data.decks.push(deck);}
    close(); save(false);go('decks',deck.id);toast('Deck saved.');
  },
  'options-form':(form,f)=>{
    const deck=data.decks.find(x=>x.id===form.dataset.id);
    if(!deck)return;
    const opts={};
    for(const [key,val] of Object.entries(defaults)) {
      const raw=f.get(key);
      opts[key]=typeof val==='number'?Number(raw):typeof val==='boolean'?f.has(key):String(raw??'').trim();
    }
    for (const key of ['learning','relearning']) if(opts[key]&&steps(opts[key]).join(' ')!==opts[key].split(/\s+/).join(' '))throw new Error('Use steps such as 1m, 10m, or 2h.');
    weights(opts.weights);
    const engine=scheduler(opts);
    deck.options=opts;
    if(f.has('reschedule')) {
      const latest=new Map();
      for(const r of data.reviews) if(!r.undone&&r.deckId===deck.id&&(!latest.has(r.cardId)||latest.get(r.cardId).at<r.at))latest.set(r.cardId,r);
      for(const c of data.cards) {
        const r=latest.get(c.id);
        if(c.deckId===deck.id && +c.state.state===2 && r?.before && +new Date(c.state.last_review)===r.at)c.state=engine.next(r.before,new Date(r.at),r.grade).card;
      }
    }
    close();save();toast('Scheduling options saved.');
  },
  'note-form':async(form,f)=>{
    const prior=data.notes.find(x=>x.id===form.dataset.id);
    const note={id:prior?.id??uid(),deckId:f.get('deck'),type:f.get('type'),front:f.get('front').trim(),back:f.get('back').trim(),extra:f.get('extra').trim(),tags:[...new Set(f.get('tags').split(/[\s,;]+/).filter(Boolean))],created:prior?.created??Date.now()};
    for(const key of ['image','audio','answerImage','answerAudio']) {
      const file=f.get(key);
      if(file?.size)note[key]=await readMedia(file);
      else if(prior?.[key]&&!f.has('remove-'+key))note[key]=prior[key];
    }
    if(note.type==='occlusion') {
      if(!note.image||!form.masks.length)throw new Error('Attach a prompt image and draw at least one mask.');
      note.masks=form.masks;
    }
    if(note.type==='cloze'&&!variants(note).length)throw new Error('Add a blank such as {{c1::answer}} to the front.');
    if(!note.front&&!note.image&&!note.audio)throw new Error('Enter a front prompt or attach media.');
    if(['reverse','typed'].includes(note.type)&&!note.back&&!note.answerImage&&!note.answerAudio)throw new Error('This note type also needs a back.');
    if(note.type==='typed'&&!note.back)throw new Error('Enter the expected answer as text.');
    saveNote(data,note);close();save();toast(prior?'Note updated.':'Note added.');
  },
  'due-form':(form,f)=>updateCard(form.dataset.id,c=>{
    const days=Number(f.get('days'));
    const prior=+c.state.state===0?{...c.state,stability:Math.max(1,days),difficulty:5}:c.state;
    c.state={...prior,state:2,due:new Date(Date.now()+days*DAY),scheduled_days:days};
  },'Due date updated.'),
  'bulk-form':(form,f)=>{
    const action=f.get('action'),cards=data.cards.filter(c=>selected.has(c.id)),dest=f.get('deck');
    const tags=f.get('tags').split(/[\s,;]+/).filter(Boolean);
    if(action==='move'&&!dest)throw new Error('Choose a deck to move the notes to.');
    if(['tag','untag'].includes(action)&&!tags.length)throw new Error('Enter one or more tags.');
    const affected=new Set(cards.map(c=>c.noteId));
    if(action==='move') {
      for(const note of data.notes)if(affected.has(note.id))note.deckId=dest;
      for(const card of data.cards)if(affected.has(card.noteId))card.deckId=dest;
    }
    if(action==='tag'||action==='untag') for(const note of data.notes) if(affected.has(note.id)) note.tags=action==='tag'?[...new Set([...note.tags,...tags])]:note.tags.filter(t=>!tags.includes(t));
    for(const c of cards) {
      if(action==='suspend'||action==='resume')c.suspended=action==='suspend';
      if(action==='bury'||action==='unbury')c.buried=action==='bury'?today(data):'';
    }
    selected.clear();close();save();toast(num(cards.length)+' cards updated.');
  },
  'custom-form':(form,f)=>{
    const deck=f.get('deck'),mode=f.get('mode'),now=Date.now();
    const missed=new Set(data.reviews.filter(r=>r.grade===1&&!r.undone&&now-r.at<7*DAY).map(r=>r.cardId));
    const cards=filtered(data,{deck,query:f.get('query')}).map(x=>x.card).filter(c=>!c.suspended&&c.buried<today(data,now)).filter(c=>{
      if(mode==='new')return +c.state.state===0;
      if(mode==='due')return +c.state.state!==0&&isDue(data,c,now);
      if(mode==='ahead')return +c.state.state!==0&&new Date(c.state.due).getTime()<=now+7*DAY;
      if(mode==='again')return missed.has(c.id);
      return true;
    });
    if(f.get('order')==='random') {
      for(let i=cards.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[cards[i],cards[j]]=[cards[j],cards[i]];}
    } else cards.sort(f.get('order')==='hard'?(a,b)=>b.state.difficulty-a.state.difficulty:(a,b)=>+new Date(a.state.due)-+new Date(b.state.due));
    if(!cards.length)throw new Error('No cards match these filters.');
    close();startStudy(deck,{ids:cards.slice(0,Number(f.get('limit'))).map(c=>c.id),reschedule:f.has('reschedule')});
  },
  'prefs-form':(form,f)=>{
    const zone=f.get('zone').trim();
    if(zone)try {new Intl.DateTimeFormat('en',{timeZone:zone});} catch {throw new Error('Enter a valid IANA time zone, such as America/St_Johns.');}
    data.settings={dailyGoal:Number(f.get('goal')),dayStart:Number(f.get('day')),showTimer:f.has('timer'),theme:f.get('theme'),timeZone:zone};
    save();toast('Preferences saved.');
  },
  'connect-form':(form,f)=>{saveConnection(f.get('url'),f.get('key'));sessionStorage.setItem('recall-open-account','1');location.reload();},
  'auth-form':async(form,f,event)=>{
    if(!store.client)throw new Error('The Supabase connection is unavailable. Check the project URL and try again.');
    const mode=event.submitter?.value??'signin',email=f.get('email'),password=f.get('password'),redirectTo=location.origin+location.pathname;
    if(mode==='reset') {
      const {error}=await store.client.auth.resetPasswordForEmail(email,{redirectTo});
      if(error)throw error;close();toast('Check your email for a password reset link.');return;
    }
    if(password.length<8)throw new Error('Enter a password of at least 8 characters.');
    const result=mode==='signup'?await store.client.auth.signUp({email,password,options:{emailRedirectTo:redirectTo}}):await store.client.auth.signInWithPassword({email,password});
    if(result.error)throw result.error;
    close();
    toast(result.data.session?'Signed in.':'Check your email to confirm your account.');
  },
  'password-form':async(form,f)=>{
    const {error}=await store.client.auth.updateUser({password:f.get('password')});
    if(error)throw error;close();toast('Password updated.');
  },
  'import-form':async(form,f)=>{
    const target=$('#import-result');
    pendingImport=null;
    target.textContent='Reading cards…';
    try {
      const result=pendingFile?await parseUpload(pendingFile):parseList(f.get('paste'),f.get('format'));
      if(result.backup)pendingImport={backup:true,collection:verifyBackup(result.backup)};
      else {
        if(!result.length)throw new Error('No cards found. Upload a file or paste a list first.');
        if(result.length>25000)throw new Error('Import up to 25,000 notes at a time. Split this list into smaller batches.');
        pendingImport={rows:result,deck:f.get('deck'),deckName:f.get('name').trim(),type:f.get('type'),dedupe:f.has('dedupe')};
      }
      if(view==='import')renderImportPreview();
    } catch(error) {target.textContent=errText(error);target.classList.add('form-error');}
  }
};
document.addEventListener('submit',async event=>{
  const form=event.target;
  const handle=formHandlers[form.id];
  if(!handle)return;
  event.preventDefault();
  const f=new FormData(form);
  const submit=event.submitter;
  if(submit)submit.disabled=true;
  formError(form,'');
  try {await handle(form,f,event);}catch(error){formError(form,errText(error));}
  finally {if(submit)submit.disabled=false;}
});
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
setInterval(()=>{
  if(view!=='study'||!session)return;
  const node=$('#timer');
  if(node)node.textContent=Math.floor((Date.now()-session.started)/1000)+'s';
  if(!session.card&&!session.custom&&Date.now()>=(session.nextCheck??0)) {
    session.nextCheck=Date.now()+5000;
    if(queue(data,session.root).all.length)advance();
  }
},1000);
if('serviceWorker' in navigator&&window.isSecureContext) {
  window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
}
readRoute();
store.start().then(()=>{
  render();
  if(sessionStorage.getItem('recall-open-account')){sessionStorage.removeItem('recall-open-account');account();}
}).catch(error=>{render();toast('Could not open the local workspace. '+errText(error));});
