import {blank,colors,typeNames,variants,weights} from './model.mjs';
import {unzipSync} from './vendor/fflate.mjs';

const decoder=new TextDecoder();
const textOf=value=>typeof value==='string'?value.trim():String(value??'').trim();
const aliases={front:['front','term','question','word','symbol','prompt','text'],back:['back','definition','answer','meaning','translation','response'],tags:['tags','tag'],extra:['extra','notes','hint','explanation'],deck:['deck','category']};
const mediaTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif',mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',wav:'audio/wav',mp4:'video/mp4',webm:'video/webm'};
function tagList(value) {
  return (Array.isArray(value)?value.map(textOf):textOf(value).split(/[;,\s]+/)).filter(Boolean);
}
export function parseDelimited(source,delimiter) {
  const rows=[];
  let row=[],field='',quoted=false;
  for(let i=0;i<source.length;i++) {
    const ch=source[i];
    if(ch==='"'&&(quoted||field==='')) {
      if(quoted&&source[i+1]==='"') {field+='"';i++;}
      else quoted=!quoted;
    } else if(ch===delimiter&&!quoted) {row.push(field.trim());field='';}
    else if((ch==='\n'||ch==='\r')&&!quoted) {
      if(ch==='\r'&&source[i+1]==='\n')i++;
      row.push(field.trim());
      if(row.some(Boolean))rows.push(row);
      row=[];field='';
    } else field+=ch;
  }
  if(quoted)throw new Error('A quoted field was left open. Check the file and try again.');
  row.push(field.trim());
  if(row.some(Boolean))rows.push(row);
  return rows;
}
function rowObjects(rows,forcedHeader=false) {
  if(!rows.length)return [];
  const labels=rows[0].map(x=>textOf(x).toLowerCase());
  const column=Object.fromEntries(Object.keys(aliases).map(k=>[k,labels.findIndex(x=>aliases[k].includes(x))]));
  const hasHeader=forcedHeader?column.front>=0:column.front>=0&&column.back>=0;
  return rows.slice(hasHeader?1:0).map(row=>{
    const record=hasHeader?Object.fromEntries(Object.keys(aliases).map(k=>[k,row[column[k]]])):{front:row[0],back:row[1],tags:row[2],extra:row[3]};
    return {...record,front:textOf(record.front),back:textOf(record.back),extra:textOf(record.extra),tags:tagList(record.tags)};
  }).filter(x=>x.front);
}
export function parseList(raw,format='auto') {
  let source=raw.replace(/^\uFEFF/,'').trim();
  if(!source)return [];
  if(format==='json'||(format==='auto'&&/^[\[{]/.test(source)&&!source.startsWith('{{'))) {
    try {
      const json=JSON.parse(source);
      if(json?.kind==='recall-shelf-backup')return {backup:json};
      const rows=Array.isArray(json)?json:json.cards??json.notes??[json];
      if(!Array.isArray(rows))throw new Error('Use a JSON array, or an object with a cards or notes array.');
      return rows.map(row=>{
        if(typeof row==='string')return {front:row.trim(),back:'',tags:[]};
        if(Array.isArray(row))return {front:textOf(row[0]),back:textOf(row[1]),tags:tagList(row[2]),extra:textOf(row[3])};
        if(!row||typeof row!=='object')return null;
        const lookup=Object.fromEntries(Object.entries(row).map(([k,v])=>[k.toLowerCase(),v]));
        const find=k=>lookup[aliases[k].find(x=>x in lookup)];
        return {front:textOf(find('front')),back:textOf(find('back')),extra:textOf(find('extra')),tags:tagList(find('tags')),deck:textOf(find('deck')),type:typeNames[row.type]?row.type:undefined};
      }).filter(row=>row?.front);
    } catch(error) {if(format==='json'||/^[\[{][\s]*["{[]/.test(source))throw new Error('Could not read JSON. '+error.message);}
  }
  const directive=source.match(/^#separator:\s*(\w+)/mi)?.[1]?.toLowerCase();
  const namedDeck=source.match(/^#deck:\s*(.+)$/mi)?.[1]?.trim();
  const tags=tagList(source.match(/^#tags:\s*(.+)$/mi)?.[1]);
  source=source.replace(/^#(?:separator|html|notetype|deck|tags|columns|guid column|notetype column|deck column|tags column):[^\r\n]*\r?\n?/gmi,'');
  if(!source.trim())return [];
  let rows;
  const candidates={tsv:'\t',csv:',',semicolon:';',pipe:'|',tab:'\t',comma:','};
  const delimiter=candidates[format]||candidates[directive];
  if(delimiter) rows=rowObjects(parseDelimited(source,delimiter),true);
  else if(/^(?:Q|Question):\s/gim.test(source)&&/^(?:A|Answer):\s/gim.test(source)) {
    rows=source.split(/^(?:Q|Question):\s*/gim).slice(1).map(block=>{
      const parts=block.split(/^(?:A|Answer):\s*/im);
      return {front:textOf(parts[0]),back:textOf(parts.slice(1).join('\n')),tags:[]};
    });
  } else {
    const first=source.split(/\r?\n/)[0];
    const detected=first.includes('\t')?'\t':first.includes('|')?'|':first.includes(';')?';':first.includes(',')?',':null;
    if(detected&&format!=='lines') rows=rowObjects(parseDelimited(source,detected));
    else rows=source.split(/\r?\n/).map(s=>s.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/,'')).filter(Boolean).map(s=>{
      const [front,...back]=s.split(/\s+(?:→|—|::|=>)\s+/);
      return {front,back:back.join(' — '),tags:[]};
    });
  }
  return rows.filter(row=>row.front).map(row=>({...row,deck:row.deck||namedDeck,tags:[...new Set([...tags,...row.tags])]}));
}
function entries(bytes) {
  let expanded=0;
  return unzipSync(bytes,{filter(info){
    expanded+=info.originalSize;
    if(expanded>200*1024*1024)throw new Error('This archive expands beyond 200 MB. Split it into smaller files.');
    return true;
  }});
}
function xml(files,key) {
  const data=files[key];
  return data?new DOMParser().parseFromString(decoder.decode(data),'application/xml'):null;
}
function parseWorkbook(files) {
  const shared=Array.from(xml(files,'xl/sharedStrings.xml')?.getElementsByTagName('si')??[]).map(n=>Array.from(n.getElementsByTagName('t')).map(x=>x.textContent).join(''));
  const book=xml(files,'xl/workbook.xml');
  const links=xml(files,'xl/_rels/workbook.xml.rels');
  const relation=book?.getElementsByTagName('sheet')[0]?.getAttribute('r:id');
  const location=Array.from(links?.getElementsByTagName('Relationship')??[]).find(e=>e.getAttribute('Id')===relation)?.getAttribute('Target');
  const sheet=location?location.startsWith('/')?location.slice(1):'xl/'+location: 'xl/worksheets/sheet1.xml';
  const document=xml(files,sheet);
  if(!document)throw new Error('No worksheet was found. Try exporting it as CSV.');
  const records=Array.from(document.getElementsByTagName('row')).map(row=>{
    const cells=[];
    for(const cell of row.getElementsByTagName('c')) {
      const letters=(cell.getAttribute('r')||'A').match(/^[A-Z]+/)?.[0]||'A';
      const idx=[...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
      const value=cell.getElementsByTagName('v')[0]?.textContent;
      const type=cell.getAttribute('t');
      cells[idx]=type==='inlineStr'?Array.from(cell.getElementsByTagName('t')).map(x=>x.textContent).join(''):type==='s'?shared[Number(value)]??'':value??'';
    }
    return cells;
  }).filter(row=>row.some(Boolean));
  return rowObjects(records,true);
}
let sqlite;
function loadSqlite() {
  if(!sqlite) sqlite=new Promise((resolve,reject)=>{
    const tag=document.createElement('script');
    tag.src=new URL('./vendor/sql-wasm.js',import.meta.url).href;
    tag.onload=()=>window.initSqlJs({locateFile:name=>new URL('./vendor/'+name,import.meta.url).href}).then(resolve,reject);
    tag.onerror=()=>reject(new Error('The Anki import library could not load.'));
    document.head.append(tag);
  });
  return sqlite;
}
function localMedia(name,bytes) {
  const mime=mediaTypes[name.split('.').at(-1)?.toLowerCase()];
  if(!mime||!bytes||bytes.length>950000)return '';
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return 'data:'+mime+';base64,'+btoa(binary);
}
function ankiField(html) {
  const source=String(html??'');
  const sound=source.match(/\[sound:([^\]]+)\]/i)?.[1];
  const safe=source.replace(/<br\s*\/?\s*>/gi,'\n').replace(/<\/(?:div|p|li)>/gi,'\n').replace(/\[sound:[^\]]+\]/gi,'');
  const doc=new DOMParser().parseFromString(safe,'text/html');
  doc.querySelectorAll('script,style,iframe,object').forEach(x=>x.remove());
  return {text:doc.body.textContent.trim(),image:doc.querySelector('img')?.getAttribute('src'),audio:sound||doc.querySelector('audio')?.getAttribute('src')};
}
async function parseAnki(files) {
  const [SQL,{decompress}]=await Promise.all([loadSqlite(),import('./vendor/fzstd.mjs')]);
  const key=['collection.anki21b','collection.anki21','collection.anki2'].find(x=>files[x]);
  if(!key) throw new Error('The archive does not contain a supported Anki collection.');
  const database=new SQL.Database(key.endsWith('21b')?decompress(files[key]):files[key]);
  const query=(statement)=>{
    const result=database.exec(statement)[0];
    return result?result.values.map(row=>Object.fromEntries(result.columns.map((name,index)=>[name,row[index]]))):[];
  };
  const table=name=>!!query("SELECT name FROM sqlite_master WHERE type='table' AND name='"+name+"'").length;
  const unpackField=f=>String(f??'').split('\x1f');
  try {
    const current=query('SELECT decks, models FROM col LIMIT 1')[0]??{};
    const legacyDecks=JSON.parse(current.decks||'{}');
    const legacyModels=JSON.parse(current.models||'{}');
    const deckMap=table('decks')?Object.fromEntries(query('SELECT id,name FROM decks').map(x=>[x.id,x.name.replaceAll('\x1f','::')])):Object.fromEntries(Object.values(legacyDecks).map(x=>[x.id,x.name]));
    const typeMap=table('notetypes')?Object.fromEntries(query('SELECT id,name FROM notetypes').map(x=>[x.id,x.name])):Object.fromEntries(Object.values(legacyModels).map(x=>[x.id,x.name]));
    const mediaNames={};
    try {for(const [idx,name] of Object.entries(JSON.parse(decoder.decode(files.media))))mediaNames[name]=idx;} catch { /* Modern compressed media index is handled below. */ }
    let modernMedia=false;
    if(files.media&&key.endsWith('21b')&&!Object.keys(mediaNames).length) {
      modernMedia=true;
      try {
        const manifest=decompress(files.media);
        const readVar=(buffer,cursor)=>{
          let value=0,shift=0,byte;
          do {byte=buffer[cursor.i++];value+=(byte&127)*2**shift;shift+=7;} while(byte&128&&cursor.i<buffer.length&&shift<56);
          return value;
        };
        const fields=buffer=>{
          const list=[]; const pos={i:0};
          while(pos.i<buffer.length) {
            const head=readVar(buffer,pos);
            const type=head&7;
            if(type===2){const len=readVar(buffer,pos);if(len>buffer.length-pos.i)break;list.push([head>>3,buffer.subarray(pos.i,pos.i+len)]);pos.i+=len;}
            else if(type===0)list.push([head>>3,readVar(buffer,pos)]);
            else if(type===5)pos.i+=4;
            else if(type===1)pos.i+=8;
            else break;
          }
          return list;
        };
        fields(manifest).filter(([id,value])=>id===1&&value instanceof Uint8Array).forEach(([,value],index)=>{
          const name=fields(value).find(([id,v])=>id===1&&v instanceof Uint8Array)?.[1];
          if(name)mediaNames[decoder.decode(name)]=String(index);
        });
      } catch { /* Text remains importable if the package has an unfamiliar media index. */ }
    }
    const loadMedia=name=>{
      if(!name)return '';
      const bytes=files[mediaNames[name]];
      if(!bytes)return '';
      try {return localMedia(name,modernMedia?decompress(bytes):bytes);} catch {return '';}
    };
    const htmlNotes=query('SELECT n.id, n.mid, n.flds, n.tags, min(c.did) AS did, count(DISTINCT c.ord) AS card_count FROM notes n LEFT JOIN cards c ON c.nid=n.id GROUP BY n.id ORDER BY n.id');
    return htmlNotes.map(row=>{
      const [a,b,...other]=unpackField(row.flds).map(ankiField);
      if(!a)return null;
      const type=/{{c\d+::/i.test(a.text)?'cloze':row.card_count===2&&/revers/i.test(typeMap[row.mid]??'')?'reverse':
        /type.*answer|type in/i.test(typeMap[row.mid]??'')?'typed':'basic';
      const image=loadMedia(a.image),audio=loadMedia(a.audio),answerImage=loadMedia(b?.image),answerAudio=loadMedia(b?.audio);
      return {front:a.text,back:b?.text||'',extra:other.map(o=>o.text).filter(Boolean).join('\n'),tags:tagList(row.tags),deck:deckMap[row.did],type,image,audio,answerImage,answerAudio,
        missingMedia:!!((a.image&&!image)||(a.audio&&!audio)||(b?.image&&!answerImage)||(b?.audio&&!answerAudio))};
    }).filter(x=>x&&(x.front||x.image||x.audio));
  } finally {database.close();}
}
export async function parseUpload(file) {
  const ext=file.name.toLowerCase().split('.').at(-1);
  if(file.size>55*1024*1024)throw new Error('Files must be smaller than 55 MB. Split this file into smaller batches.');
  if(['xlsx','apkg','colpkg'].includes(ext)) {
    const archive=entries(new Uint8Array(await file.arrayBuffer()));
    return ext==='xlsx'?parseWorkbook(archive):parseAnki(archive);
  }
  if(!['csv','tsv','txt','json','md','text'].includes(ext))throw new Error('Choose a CSV, TSV, TXT, Markdown, JSON, XLSX, APKG or COLPKG file.');
  return parseList(await file.text(),['csv','tsv','json'].includes(ext)?ext:'auto');
}
export function verifyBackup(file) {
  const payload=file?.collection;
  if(!payload||payload.version!==1||!['decks','notes','cards','reviews'].every(name=>Array.isArray(payload[name])))throw new Error('This is not a valid Recall Shelf backup.');
  const goodId=x=>typeof x==='string'&&x.length>0&&x.length<=200;
  const validIds=list=>new Set(list.map(x=>x?.id)).size===list.length&&list.every(x=>goodId(x?.id));
  if(!['decks','notes','cards','reviews'].every(name=>validIds(payload[name])))throw new Error('The backup has missing or duplicate record IDs.');
  const decks=new Set(payload.decks.map(d=>d.id));
  const notes=new Set(payload.notes.map(d=>d.id));
  const date=x=>Number.isFinite(new Date(x).getTime());
  if(payload.decks.some(d=>typeof d.name!=='string'||(d.parent&&!decks.has(d.parent)))||
     payload.notes.some(n=>typeof n.front!=='string'||typeof n.back!=='string'||!decks.has(n.deckId)||!Object.hasOwn(typeNames,n.type)||!Array.isArray(n.tags)||n.tags.some(t=>typeof t!=='string')||(n.type==='occlusion'&&(!Array.isArray(n.masks)||n.masks.some(m=>!m||['x','y','w','h'].some(k=>!Number.isFinite(m[k])||m[k]<0||m[k]>100))))||!variants(n).length)||
     payload.cards.some(c=>!notes.has(c.noteId)||!decks.has(c.deckId)||!c.state||!date(c.state.due)||![0,1,2,3].includes(c.state.state))||
     payload.reviews.some(r=>!date(r.at)||![1,2,3,4].includes(r.grade)))throw new Error('Some records in this backup are invalid.');
  const result={...blank(),...structuredClone(payload),demo:false};
  result.settings={...blank().settings,...result.settings};
  if(result.settings.timeZone)try {new Intl.DateTimeFormat('en',{timeZone:result.settings.timeZone});} catch {result.settings.timeZone='';}
  result.decks.forEach(d=>{if(!colors.includes(d.color))d.color='blue';try {weights(d.options?.weights);} catch {d.options.weights='';}});
  return result;
}
export const csvCell = v=>'"'+String(v??'').replaceAll('"','""')+'"';
