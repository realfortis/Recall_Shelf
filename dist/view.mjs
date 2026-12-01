import {icon} from './icons.mjs';
import {dayKey,today,relativeDay,summary,typeNames,queue,settingsFor,scheduler,ratings,intervalLabel,isDue,deckIds} from './model.mjs';
export const e = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const num = n=>Number(n||0).toLocaleString();
const allowMedia=/^data:(?:image\/(?:png|jpeg|gif|webp|avif)|audio\/(?:mpeg|wav|ogg|mp4|x-m4a)|video\/(?:mp4|webm));base64,[A-Za-z0-9+/=]+$/;
export const validMedia=value=>typeof value==='string'&&value.length<1500000&&allowMedia.test(value);
export const button=(action,label,symbol='',style='secondary',attrs='')=>'<button type="button" class="btn '+style+'" data-act="'+action+'" '+attrs+'>'+(symbol?icon(symbol,18):'')+e(label)+'</button>';
const heading=(title,desc,actions='')=>'<div class="page-head"><div><h1>'+e(title)+'</h1><p>'+e(desc)+'</p></div><div class="actions">'+actions+'</div></div>';
const empty=(symbol,title,desc,actions='')=>'<div class="empty">'+icon(symbol,34)+'<h2>'+e(title)+'</h2><p>'+e(desc)+'</p><div class="actions">'+actions+'</div></div>';
const navs=[['home','Overview','home'],['decks','Decks','layers'],['browse','Browse cards','cards'],['stats','Statistics','chart']];
const tools=[['import','Import cards','upload'],['settings','Settings','settings']];
const navItem=([id,label,symbol],view,short=false)=>'<button class="nav-item '+(view===id?'current':'')+'" type="button" data-nav="'+id+'" '+(view===id?'aria-current="page"':'')+'>'+icon(symbol,19)+'<span>'+e(short&&id==='browse'?'Browse':label)+'</span></button>';
export function chrome(data,view,user,status) {
  const initials=user?.email?.split('@')[0]?.slice(0,2).toUpperCase()||'G';
  const label=[...navs,...tools,['study','Study session'],['more','Workspace']].find(x=>x[0]===view)?.[1]??'Overview';
  const statusText={local:'Stored on this device',syncing:'Syncing with Supabase…',synced:'Synced to Supabase',error:'Sync needs attention',offline:'Offline · saved here'};
  return {
    sidebar:'<button type="button" class="brand" data-nav="home"><span class="brand-icon">'+icon('logo',24)+'</span><span>Recall Shelf</span></button><div class="side-main"><span class="side-label">Workspace</span><nav aria-label="Main navigation">'+navs.map(x=>navItem(x,view)).join('')+'</nav><span class="side-label tools-label">Tools</span><nav aria-label="Tools">'+tools.map(x=>navItem(x,view)).join('')+'</nav></div><button type="button" class="side-sync" data-act="account"><span class="sync-icon">'+icon('cloud',21)+'</span><span><strong>'+e(user?'Cloud workspace':'Local workspace')+'</strong><small>'+e(statusText[status]||statusText.local)+'</small></span></button>',
    top:'<div class="crumb"><span>Workspace</span><i>/</i><strong>'+e(label)+'</strong></div><div class="top-actions">'+button('search','Search','search','quiet top-search')+'<button type="button" class="avatar-wrap" data-act="account" aria-label="'+e(user?'Account for '+user.email:'Guest account')+'"><span class="avatar">'+e(initials)+'</span><span class="avatar-label">'+e(user?.email?.split('@')[0]||'Guest')+'</span>'+icon('chevron',15)+'</button></div>',
    mobile:navs.map(x=>navItem(x,view,true)).join('')+navItem(['more','More','menu'],['settings','import'].includes(view)?'more':view,true)
  };
}
function statItem(iconName,tone,label,value) {
  return '<div class="queue-row"><span class="tile-icon '+tone+'">'+icon(iconName,18)+'</span><span>'+e(label)+'</span><strong>'+num(value)+'</strong></div>';
}
function deckTile(d,tallies,count,compact=false) {
  const color=e(d.color);
  const symbol={blue:'language',purple:'globe',green:'flask',orange:'design',pink:'book',slate:'layers'}[d.color]??'layers';
  return '<article class="deck-row"><button class="deck-title" type="button" data-act="open-deck" data-id="'+e(d.id)+'"><span class="tile-icon deck-icon '+color+'">'+icon(symbol,21)+'</span><span class="deck-copy"><strong>'+e(d.name)+'</strong><small>'+e(d.description||num(count)+' cards')+'</small></span></button><div class="deck-badges" aria-label="'+tallies.due.length+' due, '+tallies.new.length+' new">'+(tallies.due.length?'<span class="pill orange">'+num(tallies.due.length)+' due</span>':'')+(tallies.new.length?'<span class="pill blue">'+num(tallies.new.length)+' new</span>':'')+(!tallies.all.length?'<span class="pill gray">Caught up</span>':'')+'</div><button class="ico dots" type="button" data-act="deck-menu" data-id="'+e(d.id)+'" aria-label="Options for '+e(d.name)+'">'+icon('dots',19)+'</button></article>';
}
const deckList=(data,list)=>list.map(d=>deckTile(d,queue(data,d.id),data.cards.filter(c=>deckIds(data,d.id).has(c.deckId)).length)).join('');
function dateLabel(key,format={weekday:'short'}) {
  return new Intl.DateTimeFormat(undefined,{...format,timeZone:'UTC'}).format(new Date(key+'T12:00:00Z'));
}
function chart(items,tone='blue') {
  const high=Math.max(4,...items.map(x=>x.count));
  return '<div class="bars" aria-label="Daily counts">'+items.map(item=>{
    const current=item.key===items.at(-1).key;
    const label=dateLabel(item.key);
    return '<div class="bar-col" title="'+e(label+' · '+item.count)+'"><div class="bar-track"><div class="bar '+tone+(current?' active':'')+'" style="--level:'+Math.max(3,Math.round(item.count/high*100))+'%"><span>'+num(item.count)+'</span></div></div><small>'+e(label)+'</small></div>';
  }).join('')+'</div>';
}
export function home(data) {
  const now=Date.now(), q=queue(data,'',now), s=summary(data,now);
  const date=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',...(data.settings.timeZone?{timeZone:data.settings.timeZone}:{})}).format(now);
  const goal=Math.max(1,data.settings.dailyGoal);
  const left=q.all.length;
  const percent=Math.min(100,Math.round(s.completed/goal*100));
  return '<div class="dashboard"><div class="welcome"><div class="date-line">'+icon('calendar',16)+' '+e(date)+'</div><div class="page-head"><div><h1>Study overview</h1><p>Keep up with reviews and build knowledge that lasts.</p></div><div class="actions">'+button('import','Import cards','upload')+button('new-deck','New deck','plus','primary')+'</div></div></div>'+
  '<section class="dashboard-grid"><article class="hero"><img src="./assets/flashcards.jpg" alt="" width="1000" height="667"><div class="hero-content"><div class="hero-mode">'+icon('bolt',16)+' Daily review</div><h2>'+(left?'Ready to review?':'You’re all caught up.')+'</h2><p>'+(left?'<strong>'+num(left)+' '+(left===1?'card':'cards')+'</strong> ready in your study queue.':'Visit your decks or add something new to learn.')+'</p>'+(left?button('study','Start study session','play','white'):button('decks','Browse decks','layers','white'))+'</div></article>'+
  '<article class="panel today-panel"><div class="panel-title"><h2>Today’s queue</h2><span class="live-note"><i></i> FSRS</span></div>'+statItem('clock','orange','Due for review',q.due.length)+statItem('bolt','purple','Learning',q.learn.length)+statItem('spark','blue','New cards',q.new.length)+'<div class="goal"><div><span>Daily goal</span><strong>'+num(s.completed)+' / '+num(goal)+'</strong></div><div class="progress" role="progressbar" aria-label="Daily goal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+percent+'"><span style="width:'+percent+'%"></span></div></div></article></section>'+
  '<div class="dashboard-grid lower-grid"><section><div class="section-head"><div><h2>My decks</h2><p>'+num(data.decks.length)+' '+(data.decks.length===1?'deck':'decks')+' in your collection</p></div>'+button('decks','View all decks','','text')+'</div><div class="panel deck-list">'+(data.decks.length?deckList(data,data.decks.filter(d=>!d.parent).slice(0,4)):empty('layers','Create your first deck','Organize cards by topic and study them on your schedule.',button('new-deck','New deck','plus','primary')) )+'</div></section>'+
  '<section><div class="section-head"><div><h2>Study activity</h2><p>Last 7 days</p></div>'+button('stats','View stats','','text')+'</div><div class="panel activity"><div class="streak"><span class="tile-icon orange">'+icon('flame',20)+'</span><div><strong>'+num(s.streak)+'-day streak</strong><small>'+num(s.chart.reduce((n,x)=>n+x.count,0))+' answers this week</small></div></div>'+chart(s.chart)+'</div></section></div>'+
  (data.demo?'<p class="demo-note">'+icon('info',16)+' This guest workspace includes sample decks and review history. <button class="inline" data-act="clear-demo">Start with an empty collection</button></p>':'')+'</div>';
}
export function decksView(data,deckId) {
  const deck=data.decks.find(d=>d.id===deckId);
  if(!deck) return heading('Decks','Organize your flashcards by subject and study at your own pace.',button('import','Import cards','upload')+button('new-deck','New deck','plus','primary'))+
    (data.decks.length?'<section class="panel deck-list full">'+deckList(data,data.decks.filter(d=>!d.parent))+'</section>':empty('layers','Your collection is empty','Create your first deck or import a list of flashcards.',button('new-deck','New deck','plus','primary')));
  const q=queue(data,deck.id);
  const children=data.decks.filter(d=>d.parent===deck.id);
  return '<button class="back-link" data-act="decks">'+icon('back',17)+' All decks</button>'+heading(deck.name,deck.description||num(data.cards.filter(c=>deckIds(data,deck.id).has(c.deckId)).length)+' cards',button('deck-menu','Deck options','settings','secondary','data-id="'+e(deck.id)+'"')+button('new-card','Add note','plus','primary','data-id="'+e(deck.id)+'"'))+
    '<div class="panel detail-panel"><div>'+statItem('clock','orange','Due for review',q.due.length)+statItem('bolt','purple','Learning',q.learn.length)+statItem('spark','blue','New cards',q.new.length)+'</div><div class="actions">'+button('study','Study deck','play','primary','data-id="'+e(deck.id)+'"')+button('custom','Custom study','filter','secondary','data-id="'+e(deck.id)+'"')+button('browse-deck','Browse cards','cards','secondary','data-id="'+e(deck.id)+'"')+'</div></div>'+
    '<div class="section-head"><div><h2>Subdecks</h2></div>'+button('new-deck','Add subdeck','plus','text','data-id="'+e(deck.id)+'"')+'</div><div class="panel deck-list">'+(children.length?deckList(data,children):'<p class="muted inset">No subdecks yet.</p>')+'</div>';
}
export function filtered(data,filters) {
  const notes=new Map(data.notes.map(n=>[n.id,n]));
  const ids=deckIds(data,filters.deck);
  const query=String(filters.query??'').trim();
  const words=[...query.matchAll(/(-?)(?:(deck|tag|is|flag):)?(?:"([^"]+)"|([^\s"]+))/gi)].map(m=>[m[1],m[2]?.toLowerCase(),(m[3]||m[4]).toLowerCase()]);
  const matches=(card,note,deck,key,val)=>{
    if(key==='tag') return note.tags.some(t=>t.toLowerCase()===val||t.toLowerCase().startsWith(val+'::'));
    if(key==='deck')return deck?.name.toLowerCase().includes(val);
    if(key==='flag')return String(card.flag||0)===val;
    if(key==='is') return val==='suspended'?card.suspended:val==='buried'?card.buried>=today(data):
      val==='due'?+card.state.state!==0&&isDue(data,card,Date.now()):val==='new'?+card.state.state===0:
      val==='learn'||val==='learning'?[1,3].includes(+card.state.state):val==='review'?+card.state.state===2:val==='leech'?note.tags.includes('leech'):false;
    return [note.front,note.back,note.extra,note.tags.join(' '),deck?.name].some(x=>String(x??'').toLowerCase().includes(val));
  };
  const decks=new Map(data.decks.map(d=>[d.id,d]));
  return data.cards.filter(c=>{
    const n=notes.get(c.noteId);
    const d=decks.get(c.deckId);
    if(!n||!ids.has(c.deckId)||!words.every(([not,key,val])=>matches(c,n,d,key,val)!==!!not))return false;
    if(filters.state&&!matches(c,n,d,'is',filters.state))return false;
    return true;
  }).map(c=>({card:c,note:notes.get(c.noteId),deck:decks.get(c.deckId)}));
}
const stateName=(data,card)=>card.suspended?'Suspended':card.buried>=today(data)?'Buried':['New','Learning','Review','Relearning'][card.state.state]??'New';
export function selectDeck(data,value='',placeholder='All decks') {
  return '<option value="">'+e(placeholder)+'</option>'+data.decks.map(d=>'<option value="'+e(d.id)+'" '+(d.id===value?'selected':'')+'>'+e(d.name)+'</option>').join('');
}
export function browse(data,filters,selected) {
  return heading('Browse cards','Search, edit, and organize every card in your collection.',button('new-card','Add note','plus','primary','data-id="'+e(filters.deck)+'"'))+
    '<div class="panel browse-panel"><div class="filter-row"><label class="search-field">'+icon('search',19)+'<input id="browse-search" type="search" aria-label="Search cards" placeholder="Search cards or type tag:sample" value="'+e(filters.query)+'"></label><select aria-label="Filter by deck" id="browse-deck">'+selectDeck(data,filters.deck)+'</select><select aria-label="Filter by state" id="browse-state">'+['','new','learning','review','due','suspended','buried','leech'].map(s=>'<option value="'+s+'" '+(filters.state===s?'selected':'')+'>'+(s?s[0].toUpperCase()+s.slice(1):'All states')+'</option>').join('')+'</select></div><div id="browse-results">'+browseResults(data,filters,selected)+'</div></div>';
}
export function browseResults(data,filters,selected) {
  const matches=filtered(data,filters);
  const page=Math.max(0,Math.min(filters.page??0,Math.ceil(matches.length/45)-1));
  const start=page*45;
  const visible=matches.slice(start,start+45);
  const allSelected=visible.length&&visible.every(r=>selected.has(r.card.id));
  return '<div class="browse-count"><strong>'+num(matches.length)+' '+(matches.length===1?'card':'cards')+'</strong>'+(selected.size?button('bulk',num(selected.size)+' selected','settings','text'):'')+'</div>'+
    (visible.length?'<div class="table-scroll"><table><thead><tr><th><input type="checkbox" id="select-visible" aria-label="Select visible cards" '+(allSelected?'checked':'')+'></th><th>Prompt</th><th>Deck</th><th>State</th><th>Next due</th><th><span class="sr-only">Options</span></th></tr></thead><tbody>'+visible.map(({card,note,deck})=>{
      const state=stateName(data,card);
      return '<tr><td><input type="checkbox" class="row-select" value="'+e(card.id)+'" aria-label="Select card" '+(selected.has(card.id)?'checked':'')+'></td><td><button class="card-name inline" data-act="edit-card" data-id="'+e(card.id)+'">'+(card.flag?'<span class="flag flag-'+card.flag+'">'+icon('flag',14)+'</span>':'')+e((note.type==='reverse'&&card.variant===1?note.back:note.front).slice(0,135)||'(Media card)')+'</button><small class="table-meta">'+e(typeNames[note.type]||'Basic')+(note.tags.length?' · '+e(note.tags.join(', ')):'')+'</small></td><td>'+e(deck?.name)+'</td><td><span class="pill '+(state==='Review'?'green':state==='New'?'blue':state==='Suspended'?'gray':'purple')+'">'+e(state)+'</span></td><td>'+((+card.state.state)===0?'—':e(new Date(card.state.due).toLocaleDateString()))+'</td><td><button class="ico dots" data-act="card-menu" data-id="'+e(card.id)+'" aria-label="Card options">'+icon('dots',19)+'</button></td></tr>';
    }).join('')+'</tbody></table></div><div class="pagination"><span>Showing '+num(start+1)+'–'+num(start+visible.length)+' of '+num(matches.length)+'</span><div class="actions">'+button('prev-page','Previous','','secondary',page<=0?'disabled':'')+button('next-page','Next','','secondary',start+45>=matches.length?'disabled':'')+'</div></div>':
    empty('search','No matching cards','Change the filters or add a flashcard.',button('new-card','Add note','plus','primary')));
}
export function statistics(data,root='') {
  const now=Date.now(), s=summary(data,now,root), current=today(data,now), ids=deckIds(data,root);
  const cards=data.cards.filter(c=>ids.has(c.deckId));
  const observed=s.all.filter(r=>+r.before?.state===2);
  const retention=observed.length?Math.round(observed.filter(r=>r.grade>1).length/observed.length*100):null;
  const future=Array.from({length:7},(_,i)=>{
    const key=relativeDay(current,i);
    return {key,count:cards.filter(c=>!c.suspended&&+c.state.state!==0&&(i===0?today(data,c.state.due)<=key:today(data,c.state.due)===key)).length};
  });
  const levels=['New','Learning','Review','Relearning'].map((label,i)=>[label,cards.filter(c=>!c.suspended&&+c.state.state===i).length]);
  const totalTime=s.all.reduce((n,r)=>n+(r.duration||0),0);
  const starting=relativeDay(current,-83);
  return heading('Statistics','Track your study activity, recall, and upcoming workload.')+
    '<div class="stats-filter"><label>Deck <select id="stats-deck">'+selectDeck(data,root)+'</select></label>'+button('export-reviews','Export review history','download')+'</div><div class="metric-grid">'+
    [['flame','orange','Current streak',s.streak+' days'],['check','green','Total answers',num(s.all.length)],['target','blue','Review recall',retention===null?'—':retention+'%'],['clock','purple','Time studying',Math.round(totalTime/60000)+' min']].map(([i,c,l,v])=>'<div class="panel metric"><span class="tile-icon '+c+'">'+icon(i,19)+'</span><small>'+l+'</small><strong>'+e(v)+'</strong></div>').join('')+'</div>'+
    '<div class="dashboard-grid stats-grid"><section class="panel chart-panel"><h2>Review activity</h2><p class="muted">Last 7 days</p>'+chart(s.chart)+'</section><section class="panel chart-panel"><h2>Upcoming workload</h2><p class="muted">Scheduled over the next 7 days</p>'+chart(future,'purple')+'</section></div>'+
    '<section class="panel chart-panel heat-panel"><h2>Study calendar</h2><p class="muted">Last 12 weeks</p><div class="heat">'+Array.from({length:84},(_,i)=>{
      const day=relativeDay(starting,i), value=s.byDay.get(day)?.length??0;
      return '<span class="heat-cell l'+Math.min(4,Math.ceil(value/5))+'" title="'+e(day+' · '+value+' answers')+'"></span>';
    }).join('')+'</div></section>'+
    '<div class="dashboard-grid stats-grid"><section class="panel chart-panel"><h2>Answer ratings</h2>'+ratings.map((r,i)=>statItem('check',['orange','purple','blue','green'][i],r,s.all.filter(x=>x.grade===i+1).length)).join('')+'</section><section class="panel chart-panel"><h2>Card states</h2>'+levels.map(([name,n],i)=>statItem('cards',['blue','purple','green','orange'][i],name,n)).join('')+statItem('pause','gray','Suspended',cards.filter(c=>c.suspended).length)+'</section></div>';
}
export function importView(data) {
  return heading('Import cards','Turn lists of questions, words, or symbols into flashcards.')+
    '<form id="import-form" class="panel form-panel"><h2>Choose a source</h2><label class="dropzone" id="dropzone">'+icon('upload',28)+'<span><strong>Choose a file</strong> or drag it here</span><small>CSV, TSV, TXT, Markdown, JSON, Excel, or Anki packages</small><input type="file" id="upload-file" accept=".csv,.tsv,.txt,.text,.md,.json,.xlsx,.apkg,.colpkg" aria-label="Choose a file to import"></label><p id="file-name" class="muted" hidden></p><div class="or"><span>or paste a list</span></div><label>Card content<textarea name="paste" rows="8" spellcheck="false" placeholder="Question,Answer&#10;What is the capital of Japan?,Tokyo&#10;Ω,Ohm"></textarea></label><div class="form-grid"><label>Deck<select name="deck">'+selectDeck(data,'','Create a new deck')+'</select></label><label>New deck name<input name="name" value="Imported cards"></label><label>Card type<select name="type"><option value="auto">Detect from content</option>'+Object.entries(typeNames).filter(([t])=>t!=='occlusion').map(([t,x])=>'<option value="'+t+'">'+e(x)+'</option>').join('')+'</select></label><label>Text format<select name="format"><option value="auto">Auto-detect</option><option value="lines">One item per line</option><option value="csv">Comma separated</option><option value="tsv">Tab separated</option><option value="semicolon">Semicolon separated</option><option value="pipe">Pipe separated</option><option value="json">JSON</option></select></label></div><label class="check-line"><input type="checkbox" name="dedupe" checked> Skip duplicates within the destination deck</label><div class="actions"><button type="submit" class="btn primary">'+icon('upload',18)+' Preview import</button>'+button('sample-csv','Download sample CSV','download','quiet')+'</div><div id="import-result" aria-live="polite"></div></form>';
}
function safeParts(value,mark) {
  const raw=String(value??'');
  return e(raw).replace(/{{c(\d+)::([\s\S]*?)}}/gi,(_,index,body)=>{
    const [answer,hint]=body.split('::');
    return +index===mark?'<span class="cloze-blank">['+(hint||'…')+']</span>':answer;
  });
}
function showAnswer(value,mark) {
  return e(value).replace(/{{c(\d+)::([\s\S]*?)}}/gi,(_,i,body)=>+i===mark?'<mark>'+body.split('::')[0]+'</mark>':body.split('::')[0]);
}
function media(value,label) {
  if(!validMedia(value))return '';
  if(value.startsWith('data:image/'))return '<img class="card-media" alt="'+e(label)+'" src="'+e(value)+'">';
  if(value.startsWith('data:audio/'))return '<audio controls preload="none" src="'+e(value)+'" aria-label="'+e(label)+'"></audio>';
  return '<video class="card-media" controls playsinline preload="metadata" src="'+e(value)+'" aria-label="'+e(label)+'"></video>';
}
export function study(data,session) {
  const root=session.root;
  const current=data.cards.find(c=>c.id===session.card);
  const note=current&&data.notes.find(n=>n.id===current.noteId);
  const deck=data.decks.find(d=>d.id===root);
  const q=queue(data,root);
  const subtitle=session.custom?(session.reschedule?'Custom study':'Practice · schedule stays unchanged'):'Spaced repetition';
  const headingHtml='<div class="study-head"><button class="back-link" data-act="exit-study">'+icon('back',17)+' Exit session</button><div><strong>'+e(deck?.name||'All decks')+'</strong><small>'+e(subtitle)+'</small></div><div class="study-tools">'+(session.last?'<button class="ico" aria-label="Undo last answer" data-act="undo">'+icon('undo',19)+'</button>':'')+(current?'<button class="ico" aria-label="Card options" data-act="card-menu" data-id="'+e(current.id)+'">'+icon('dots',22)+'</button>':'')+'</div></div>';
  if(!current||!note) {
    const next=data.cards.filter(c=>deckIds(data,root).has(c.deckId)&&[1,3].includes(+c.state.state)&&!c.suspended&&(!c.buried||c.buried<today(data))&&+new Date(c.state.due)>Date.now()).sort((a,b)=>+new Date(a.state.due)-+new Date(b.state.due))[0];
    return '<div class="study-shell">'+headingHtml+'<div class="panel">'+empty('check',session.custom?'Practice complete':'You’re caught up',session.done+' '+(session.done===1?'answer':'answers')+' this session.'+(!session.custom&&next?' Next learning card in '+intervalLabel(next.state.due)+'.':''),button('exit-study','Back to workspace','','primary')+(!session.custom?button('custom','Custom study','filter','secondary','data-id="'+e(root)+'"'):''))+'</div></div>';
  }
  const reverse=note.type==='reverse'&&current.variant===1;
  const front=reverse?note.back:note.front;
  const back=reverse?note.front:note.back;
  const hidden=note.masks?.[current.variant];
  const frontHtml=note.type==='occlusion'&&hidden&&validMedia(note.image)?
    '<div class="occluded"><img class="card-media" alt="Diagram with an area covered" src="'+e(note.image)+'">'+(!session.revealed?'<span style="left:'+Number(hidden.x)+'%;top:'+Number(hidden.y)+'%;width:'+Number(hidden.w)+'%;height:'+Number(hidden.h)+'%" aria-label="Hidden area"></span>':'')+'</div>':
    '<div class="prompt">'+(note.type==='cloze'?session.revealed?showAnswer(front,current.variant):safeParts(front,current.variant):e(front))+'</div>'+media(reverse?note.answerImage:note.image,'Prompt image');
  const revealed=session.revealed;
  const results=revealed&&(session.reschedule||!session.custom)?scheduler(settingsFor(data,current.deckId)).repeat(current.state,new Date(session.revealedAt||Date.now())):null;
  const typed=note.type==='typed';
  const matching=typed&&revealed?String(session.typed??'').normalize('NFC').trim().toLowerCase()===back.normalize('NFC').trim().toLowerCase():null;
  return '<div class="study-shell">'+headingHtml+'<div class="study-counts"><span class="pill blue">'+(session.custom?session.queue.length+' remaining':q.new.length+' new')+'</span>'+(!session.custom?'<span class="pill purple">'+q.learn.length+' learning</span><span class="pill orange">'+q.due.length+' due</span>':'')+'<span class="study-done">'+session.done+' answered'+(data.settings.showTimer?' · <time id="timer">0s</time>':'')+'</span></div>'+
    '<article class="panel study-card"><div class="study-card-tag">'+e(typeNames[note.type]||'Basic')+'</div><div class="card-face">'+frontHtml+media(reverse?note.answerAudio:note.audio,'Prompt audio')+
    (typed&&!revealed?'<label class="typed">Your answer<input id="typed-answer" placeholder="Type from memory" autocomplete="off"></label>':'')+
    (revealed?'<div class="answer-area">'+(typed?'<div class="typed-result '+(matching?'green':'orange')+'">'+(matching?'Match':('You typed '+e(session.typed||'—')))+'</div>':'')+(back?'<div class="answer">'+e(back)+'</div>':'')+media(reverse?note.image:note.answerImage,'Answer image')+media(reverse?note.audio:note.answerAudio,'Answer audio')+(note.extra?'<div class="extra">'+e(note.extra)+'</div>':'')+'</div>':'')+'</div>'+
    (!revealed?'<div class="reveal">'+button('reveal','Show answer','check','primary')+'<small><kbd>Space</kbd> to reveal</small></div>':
      '<div class="grade-row">'+ratings.map((r,i)=>'<button class="grade '+['orange','purple','blue','green'][i]+'" data-act="rate" data-grade="'+(i+1)+'"><strong>'+r+'</strong><span>'+(results?e(intervalLabel(results[i+1].card.due,session.revealedAt)):i===0?'Repeat in this session':'Continue')+'</span><kbd>'+(i+1)+'</kbd></button>').join('')+'</div>')+'</article>'+
    '<p class="review-help">'+(revealed?'Choose Again if you couldn’t recall the answer. Use Hard for a correct answer that took effort.':'Try to recall the answer before revealing it.')+'</p></div>';
}
export function more() {
  return heading('Workspace','Manage imports, settings, and your account.')+'<div class="panel more-list">'+button('import','Import cards','upload','quiet')+button('settings','Settings','settings','quiet')+button('custom','Custom study','filter','quiet')+button('account','Account & sync','user','quiet')+'</div>';
}
export function settingsView(data) {
  const s=data.settings;
  return heading('Settings','Configure your study workspace and keep your collection portable.')+
    '<form id="prefs-form" class="panel form-panel"><h2>Study preferences</h2><div class="form-grid"><label>Daily answer goal<input name="goal" type="number" min="1" max="10000" value="'+e(s.dailyGoal)+'" required></label><label>Study day starts at<select name="day">'+Array.from({length:24},(_,i)=>'<option value="'+i+'" '+(i===s.dayStart?'selected':'')+'>'+String(i).padStart(2,'0')+':00</option>').join('')+'</select></label><label>Study time zone<input name="zone" placeholder="Follow this device" value="'+e(s.timeZone)+'"><small>Use an IANA name such as America/St_Johns.</small></label><label>Appearance<select name="theme">'+['system','light','dark'].map(x=>'<option value="'+x+'" '+(x===s.theme?'selected':'')+'>'+x[0].toUpperCase()+x.slice(1)+'</option>').join('')+'</select></label></div><label class="check-line"><input type="checkbox" name="timer" '+(s.showTimer?'checked':'')+'> Show a timer during reviews</label><button class="btn primary" type="submit">Save preferences</button></form>'+
    '<section class="panel form-panel"><h2>Account and devices</h2><p>Connect to your Supabase project and sign in to sync. The installed app can keep studying offline and sync when it reconnects.</p><div class="actions">'+button('account','Account & sync','cloud')+button('install','Install app','download')+'</div></section>'+
    '<section class="panel form-panel"><h2>Backups</h2><p>Download a full backup with scheduling and history, or export notes as CSV.</p><div class="actions">'+button('backup','Download backup','download')+button('export-csv','Export CSV','file')+button('import','Restore or import','upload')+'</div></section>'+
    '<section class="panel form-panel"><h2>How scheduling works</h2><p>FSRS estimates when you’re likely to forget a card. Your rating updates its difficulty, stability, and next due date. Set a higher retention target in a deck to see its cards sooner.</p><div class="actions"><a class="btn secondary" href="https://docs.ankiweb.net/manual/deck-options#fsrs" target="_blank" rel="noreferrer">Anki’s FSRS guide</a>'+button('custom','Custom study','filter')+'</div></section>';
}
