import {createEmptyCard, fsrs, default_w, checkParameters} from './vendor/fsrs.mjs';

export const DAY = 86400000;
export const colors = ['blue','purple','green','orange','pink','slate'];
export const ratings = ['Again','Hard','Good','Easy'];
export const typeNames = {basic:'Basic',reverse:'Basic + reverse',cloze:'Cloze',typed:'Type answer',occlusion:'Image occlusion'};
export const defaults = {
  newLimit:20, reviewLimit:200, retention:90, maxInterval:36500, learning:'1m 10m', relearning:'10m',
  leech:8, leechAction:'tag', bury:true, fuzz:true, shortTerm:true, reviewOrder:'due', newOrder:'added',
  newPosition:'after', ignoreReviewLimit:false, autoAudio:false, weights:''
};
export const baseSettings = {dayStart:4, dailyGoal:20, showTimer:false, theme:'system', timeZone:''};
export const uid = () => crypto.randomUUID();
export function blank() {
  return {version:1,decks:[],notes:[],cards:[],reviews:[],settings:{...baseSettings},demo:false};
}

const dayFormatters = new Map();
export function dayKey(date = Date.now(), hour = 0, zone = '') {
  const d = new Date(date);
  if (!zone) {
    if (d.getHours() < hour) d.setDate(d.getDate()-1);
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  }
  if (!dayFormatters.has(zone)) dayFormatters.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}));
  const p = Object.fromEntries(dayFormatters.get(zone).formatToParts(d).map(x=>[x.type,x.value]));
  return new Date(Date.UTC(+p.year,+p.month-1,+p.day-(+p.hour<hour?1:0))).toISOString().slice(0,10);
}
export function relativeDay(day, delta) {
  return new Date(Date.parse(day+'T00:00:00Z') + delta*DAY).toISOString().slice(0,10);
}
export const today = (data,now) => dayKey(now,data.settings.dayStart,data.settings.timeZone);
export function settingsFor(data, deckId) {
  const deck = data.decks.find(d=>d.id===deckId);
  return {...defaults,...deck?.options};
}
export function steps(value) {
  return String(value ?? '').trim().split(/\s+/).filter(x=>/^[1-9]\d{0,4}[mhd]$/.test(x));
}
export function weights(value) {
  const parsed = String(value ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
  if (!parsed.length) return [...default_w];
  if (parsed.length!==default_w.length || parsed.some(x=>!Number.isFinite(x))) throw new Error('Enter '+default_w.length+' finite FSRS-6 weights.');
  return checkParameters(parsed);
}
const schedulers = new Map();
export function scheduler(options) {
  const config = {
    request_retention:options.retention/100, maximum_interval:options.maxInterval, enable_fuzz:!!options.fuzz,
    enable_short_term:!!options.shortTerm, learning_steps:steps(options.learning), relearning_steps:steps(options.relearning),
    w:weights(options.weights)
  };
  const k = JSON.stringify(config);
  if (!schedulers.has(k)) {
    if (schedulers.size>=40) schedulers.delete(schedulers.keys().next().value);
    schedulers.set(k,fsrs(config));
  }
  return schedulers.get(k);
}
export function createDeck(name, color='blue', description='', parent='') {
  return {id:uid(),name,color,description,parent,options:{},created:Date.now()};
}
export function clozes(text) {
  const numbers = [...String(text).matchAll(/{{c(\d+)::([\s\S]*?)}}/gi)].map(m=>Number(m[1])).filter(x=>x>0);
  return [...new Set(numbers)].sort((a,b)=>a-b);
}
export function variants(note) {
  if(note.type==='cloze') return clozes(note.front);
  if(note.type==='reverse') return [0,1];
  if(note.type==='occlusion') return (note.masks ?? []).map((_,i)=>i);
  return [0];
}
export function newCard(note,variant=0,now=Date.now()) {
  return {id:uid(),noteId:note.id,deckId:note.deckId,variant,created:now,state:createEmptyCard(new Date(now)),suspended:false,buried:'',flag:0};
}
export function saveNote(data,note) {
  const idx = data.notes.findIndex(n=>n.id===note.id);
  if (idx<0) data.notes.push(note); else data.notes[idx]=note;
  const keep = new Set(variants(note));
  data.cards = data.cards.filter(c=>c.noteId!==note.id || keep.has(c.variant));
  for(const variant of keep) {
    const card = data.cards.find(c=>c.noteId===note.id&&c.variant===variant);
    if(card) card.deckId=note.deckId; else data.cards.push(newCard(note,variant));
  }
}
export function addNotes(data, notes) {
  const appended = [];
  for(const note of notes) {
    data.notes.push(note);
    appended.push(...variants(note).map(variant=>newCard(note,variant)));
  }
  data.cards.push(...appended);
  return appended.length;
}
export function intervalLabel(due,now=Date.now()) {
  const delta = Math.max(0,new Date(due).getTime()-Number(now));
  if(delta<60000) return '<1m';
  const mins = Math.round(delta/60000);
  if(mins<60) return mins+'m';
  if(mins<1440) return (Math.round(mins/6)/10)+'h';
  const days = Math.round(delta/DAY);
  if(days<31) return days+'d';
  if(days<365) return (Math.round(days/3)/10)+'mo';
  return (Math.round(days/36.5)/10)+'y';
}
export function deckIds(data, root) {
  if(!root) return new Set(data.decks.map(d=>d.id));
  const found = new Set([root]);
  let added = true;
  while (added) {
    added = false;
    for (const d of data.decks) if(d.parent && found.has(d.parent) && !found.has(d.id)) {found.add(d.id);added=true;}
  }
  return found;
}
export function isDue(data,card,now) {
  const date=new Date(card.state.due).getTime();
  return +card.state.state===2 ? today(data,date)<=today(data,now) : date<=now;
}
export function queue(data, root='', now=Date.now()) {
  const current = today(data,now);
  const ids=deckIds(data,root);
  const eligible=data.cards.filter(c=>ids.has(c.deckId)&&!c.suspended&&(!c.buried||c.buried<current));
  const reviewedByDeck=new Map();
  const addedByDeck=new Map();
  const reviewedIds=new Set();
  for(const log of data.reviews) {
    if(!log.undone && today(data,log.at)===current) {
      if(+log.before?.state===2 && !reviewedIds.has(log.cardId)) {
        reviewedIds.add(log.cardId);
        reviewedByDeck.set(log.deckId,(reviewedByDeck.get(log.deckId)||0)+1);
      }
      if(+log.before?.state===0) addedByDeck.set(log.deckId,(addedByDeck.get(log.deckId)||0)+1);
    }
  }
  const groups={new:[],learn:[],due:[]};
  const order=(a,b)=>+new Date(a.state.due)-+new Date(b.state.due)||a.id.localeCompare(b.id);
  const dueBuckets=Map.groupBy ? Map.groupBy(eligible,c=>c.deckId) : eligible.reduce((map,c)=>{if(!map.has(c.deckId))map.set(c.deckId,[]);map.get(c.deckId).push(c);return map;},new Map());
  for(const [id, cards] of dueBuckets) {
    const opts=settingsFor(data,id);
    const learn=cards.filter(c=>[1,3].includes(+c.state.state)&&isDue(data,c,now)).sort(order);
    const due=cards.filter(c=>+c.state.state===2&&isDue(data,c,now)).sort(opts.reviewOrder==='difficulty'?
      (a,b)=>b.state.difficulty-a.state.difficulty||order(a,b):opts.reviewOrder==='interval'?
      (a,b)=>a.state.scheduled_days-b.state.scheduled_days||order(a,b):order);
    const fresh=cards.filter(c=>+c.state.state===0).sort(opts.newOrder==='random'?
      (a,b)=>dailyShuffle(a.id,current)-dailyShuffle(b.id,current):
      (a,b)=>a.created-b.created||a.id.localeCompare(b.id));
    const revSlots=Math.max(0,opts.reviewLimit-(reviewedByDeck.get(id)||0));
    const newSlots=Math.max(0,opts.newLimit-(addedByDeck.get(id)||0));
    groups.learn.push(...learn);
    groups.due.push(...due.slice(0,revSlots));
    groups.new.push(...fresh.slice(0,opts.ignoreReviewLimit?newSlots:Math.min(newSlots,Math.max(0,revSlots-due.length))));
  }
  if(root && ids.size>1) {
    const opts=settingsFor(data,root);
    const used=(counts)=>[...ids].reduce((sum,id)=>sum+(counts.get(id)||0),0);
    const revRoom=Math.max(0,opts.reviewLimit-used(reviewedByDeck));
    const newRoom=Math.max(0,opts.newLimit-used(addedByDeck));
    groups.due=groups.due.slice(0,revRoom);
    groups.new=groups.new.slice(0,opts.ignoreReviewLimit?newRoom:Math.min(newRoom,Math.max(0,revRoom-groups.due.length)));
  }
  groups.learn.sort(order);
  const preference = settingsFor(data,root).newPosition;
  const later=preference==='before'?[...groups.new,...groups.due]:[...groups.due,...groups.new];
  if (preference==='mix') {
    later.length=0;
    for(let i=0;i<Math.max(groups.due.length,groups.new.length);i++) {
      if(groups.due[i]) later.push(groups.due[i]);
      if(groups.new[i]) later.push(groups.new[i]);
    }
  }
  return {...groups,all:[...groups.learn,...later]};
}
function dailyShuffle(id,day) {return [...(id+day)].reduce((hash,letter)=>Math.imul(31,hash)^letter.charCodeAt(0),11)>>>0;}
export function gradeCard(data, card, grade, now=Date.now(), duration=0) {
  const opts=settingsFor(data,card.deckId);
  const state = scheduler(opts).next(card.state,new Date(now),grade).card;
  const note=data.notes.find(n=>n.id===card.noteId);
  const log={id:uid(),cardId:card.id,deckId:card.deckId,at:now,grade,duration,before:card.state,after:state,
    cardBefore:{buried:card.buried,suspended:card.suspended},buried:[],opts};
  card.state=state;
  if(grade===1 && state.lapses && opts.leech && state.lapses>=opts.leech && state.lapses!==log.before.lapses) {
    if(note && !note.tags.includes('leech')) {note.tags.push('leech');log.taggedLeech=true;}
    if(opts.leechAction==='suspend') card.suspended=true;
  }
  if(opts.bury) {
    const day=today(data,now);
    for(const sibling of data.cards) {
      if(sibling.id!==card.id && sibling.noteId===card.noteId && !sibling.suspended && (!sibling.buried||sibling.buried<day) && [0,2].includes(+sibling.state.state)) {
        log.buried.push({id:sibling.id,value:sibling.buried});
        sibling.buried=day;
      }
    }
  }
  data.reviews.push(log);
  return log;
}
export function undoGrade(data,id) {
  const log=data.reviews.find(r=>r.id===id&&!r.undone);
  if(!log) return null;
  const card=data.cards.find(c=>c.id===log.cardId);
  if(!card || data.reviews.some(x=>x.cardId===card.id&&!x.undone&&x.at>log.at)) return null;
  Object.assign(card,log.cardBefore,{state:log.before});
  for(const old of log.buried??[]) {
    const sibling=data.cards.find(c=>c.id===old.id);
    if(sibling?.buried===today(data,log.at)) sibling.buried=old.value;
  }
  const note=data.notes.find(n=>n.id===card.noteId);
  if(log.taggedLeech&&note) note.tags=note.tags.filter(x=>x!=='leech');
  log.undone=true;
  return card;
}
export function summary(data,now=Date.now(),root='') {
  const ids=deckIds(data,root);
  const current=today(data,now);
  const all=data.reviews.filter(r=>!r.undone&&(!root||ids.has(r.deckId)));
  const byDay=new Map();
  for(const log of all) {
    const key=today(data,log.at);
    if(!byDay.has(key))byDay.set(key,[]);
    byDay.get(key).push(log);
  }
  let streak=0;
  let cursor=byDay.has(current)?current:relativeDay(current,-1);
  while(byDay.has(cursor)) {streak++;cursor=relativeDay(cursor,-1);}
  return {
    all,byDay,streak,completed:byDay.get(current)?.length||0,
    retention:all.length?Math.round(all.filter(x=>x.grade>1).length/all.length*100):null,
    chart:Array.from({length:7},(_,i)=>{const key=relativeDay(current,i-6);return {key,count:byDay.get(key)?.length||0};})
  };
}
export function demo() {
  const data=blank();
  data.demo=true;
  const samples=[
    ['Spanish Vocabulary','blue','Everyday words & useful phrases',[
      ['la sobremesa','Time spent talking at the table after a meal.'],['el amanecer','Dawn or sunrise.'],['¿Dónde está la estación?','Where is the station?'],['el paraguas','Umbrella.'],['tener ganas de','To feel like doing something.'],['la ventana','Window.'],['el desayuno','Breakfast.'],['de vez en cuando','From time to time.'],['la calle','Street.'],['quizás','Perhaps or maybe.'],['el viaje','The trip.'],['el bosque','The forest.'],['la llave','The key.'],['la nube','The cloud.']]],
    ['World Capitals','purple','Countries and their capital cities',[
      ['Capital of Portugal?','Lisbon'],['Capital of Japan?','Tokyo'],['Capital of New Zealand?','Wellington'],['Capital of Kenya?','Nairobi'],['Capital of Canada?','Ottawa'],['Capital of Chile?','Santiago'],['Capital of Vietnam?','Hanoi'],['Capital of Norway?','Oslo'],['Capital of Peru?','Lima'],['Capital of Senegal?','Dakar']]],
    ['Science Essentials','green','Foundations, units & symbols',[
      ['What does Ω represent as a unit?','Ohm, the SI unit of electrical resistance.'],['What does the symbol λ often represent?','Wavelength.'],['What is the chemical symbol for potassium?','K'],['What is the SI unit of electric current?','Ampere (A).'],['What is the charge of an electron?','Negative.'],['What layer of Earth is liquid iron alloy?','The outer core.'],['What organelle is the site of photosynthesis?','The chloroplast.'],['What is the SI unit of force?','Newton (N).']]],
    ['Design Fundamentals','orange','Typography & visual principles',[
      ['What is kerning?','Adjustment to the spacing between a specific pair of characters.'],['What is visual hierarchy?','Organizing elements to guide the order in which viewers notice them.'],['What is the baseline?','The line on which most letters sit.'],['What is a complementary color pair?','Two colors on opposite sides of a color wheel.'],['What is a grid gutter?','The space between columns or rows.']]]
  ];
  samples.forEach(([name,color,description,items],i)=>{
    const deck=createDeck(name,color,description);
    deck.options.newLimit=[4,3,3,2][i];
    data.decks.push(deck);
    items.forEach(([front,back],j)=>{
      const note={id:uid(),deckId:deck.id,type:'basic',front,back,extra:'',tags:['sample'],created:Date.now()-j*1000};
      data.notes.push(note);
      const card=newCard(note,0,note.created);
      if(j<[8,5,3,2][i]) {
        const repeat=2+(i+j)%5;
        const lastOffset=[1,2,3,1,4,2,1,5][(j+i*3)%8];
        const first=Date.now()-(repeat-1+lastOffset)*DAY;
        for(let k=0;k<repeat;k++) gradeCard(data,card,(j+k)%9===0?1:3,first+k*DAY,2500+(i+j+k)*310);
        card.state={...card.state,state:2,due:new Date(Date.now()+(j===0?0:-DAY)),scheduled_days:Math.max(1,card.state.scheduled_days)};
      }
      data.cards.push(card);
    });
  });
  return data;
}

export function mergeCollections(base,local,remote) {
  const merged={...remote,demo:false};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  for(const key of ['decks','notes','cards','reviews']) {
    const b=new Map((base[key]??[]).map(x=>[x.id,x]));
    const l=new Map(local[key].map(x=>[x.id,x]));
    const r=new Map(remote[key].map(x=>[x.id,x]));
    for(const id of new Set([...b.keys(),...l.keys()])) {
      if(same(b.get(id),l.get(id))) continue;
      if(!l.has(id)) r.delete(id);
      else if(!b.has(id)||r.has(id)) r.set(id,l.get(id));
    }
    merged[key]=[...r.values()];
  }
  const deckSet=new Set(merged.decks.map(x=>x.id));
  merged.decks=merged.decks.map(x=>x.parent&&!deckSet.has(x.parent)?{...x,parent:''}:x);
  merged.notes=merged.notes.filter(x=>deckSet.has(x.deckId));
  const notes=new Map(merged.notes.map(x=>[x.id,x]));
  merged.cards=merged.cards.filter(x=>notes.has(x.noteId)).map(c=>({...c,deckId:notes.get(c.noteId).deckId}));
  merged.settings={...remote.settings};
  for(const key of Object.keys(local.settings)) if(!same(base.settings?.[key],local.settings[key])) merged.settings[key]=local.settings[key];
  const baseReviews=new Set(base.reviews.map(r=>r.id));
  const newRemote=new Set(remote.reviews.filter(r=>!baseReviews.has(r.id)).map(r=>r.cardId));
  const overlapping=new Set(local.reviews.filter(r=>!baseReviews.has(r.id)&&newRemote.has(r.cardId)).map(r=>r.cardId));
  if(overlapping.size) {
    const reviewIds=new Set(base.reviews.map(r=>r.id));
    for(const card of merged.cards.filter(c=>overlapping.has(c.id))) {
      const logs=merged.reviews.filter(r=>r.cardId===card.id&&!r.undone&&!reviewIds.has(r.id)).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
      if(logs.length<2) continue;
      let state=base.cards.find(c=>c.id===card.id)?.state??logs[0].before;
      for(const log of logs) {
        log.before=state;
        state=scheduler(log.opts??settingsFor(merged,card.deckId)).next(state,new Date(log.at),log.grade).card;
        log.after=state;
      }
      card.state=state;
    }
  }
  return merged;
}
