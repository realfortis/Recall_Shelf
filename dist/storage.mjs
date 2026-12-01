import {blank,demo,mergeCollections} from './model.mjs';

let db;
function browserDb() {
  if (!db) db = new Promise((resolve,reject)=>{
    const opening=indexedDB.open('recall-shelf',1);
    opening.onupgradeneeded=()=>opening.result.createObjectStore('workspaces');
    opening.onsuccess=()=>resolve(opening.result);
    opening.onerror=()=>reject(opening.error);
  });
  return db;
}
async function read(key) {
  const database=await browserDb();
  return new Promise((resolve,reject)=>{
    const request=database.transaction('workspaces').objectStore('workspaces').get(key);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function write(key,value) {
  const database=await browserDb();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction('workspaces','readwrite');
    tx.objectStore('workspaces').put(value,key);
    tx.oncomplete=resolve;
    tx.onerror=()=>reject(tx.error);
    tx.onabort=()=>reject(tx.error);
  });
}
export function connection() {
  try { return JSON.parse(localStorage.getItem('recall-supabase')) || window.RECALL_SUPABASE || {}; }
  catch { return window.RECALL_SUPABASE || {}; }
}
export function saveConnection(url,publishableKey) {
  const target=new URL(url.trim());
  if(target.protocol!=='https:'&&!(target.protocol==='http:'&&['localhost','127.0.0.1'].includes(target.hostname))) throw new Error('Enter the HTTPS URL of your Supabase project.');
  if(target.pathname!=='/' || target.search || target.hash || target.username || target.password) throw new Error('Enter just the Supabase project origin.');
  const key=publishableKey.trim();
  let role;
  if (key.startsWith('eyJ')) {
    try {role=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role;} catch { /* invalid key */ }
  }
  if(!/^sb_publishable_[\w-]+$/.test(key)&&role!=='anon') throw new Error('Use a Supabase publishable key or legacy anon key.');
  localStorage.setItem('recall-supabase',JSON.stringify({url:target.origin,publishableKey:key}));
}
function script(url) {
  return new Promise((resolve,reject)=>{
    const tag=document.createElement('script');
    tag.src=url; tag.onload=resolve; tag.onerror=()=>reject(new Error('Could not load the cloud connection library.'));
    document.head.append(tag);
  });
}
export class Store {
  constructor(onChange,onStatus,onRecovery) {
    this.onChange=onChange;
    this.onStatus=onStatus;
    this.onRecovery=onRecovery;
    this.key='guest';
    this.revision=0;
    this.dirty=false;
    this.epoch=0;
  }
  async start() {
    await this.use('guest');
    const {url,publishableKey}=connection();
    if(url&&publishableKey) {
      try {
        await script('./vendor/supabase.js');
        this.client=window.supabase.createClient(url,publishableKey);
        const {data:{session},error}=await this.client.auth.getSession();
        if(session?.user) await this.use(session.user.id,session.user);
        if(error) this.onStatus('error',error.message);
        this.client.auth.onAuthStateChange((event,session)=>{
          setTimeout(async()=>{
            const user=session?.user;
            try {
              if(user?.id&&user.id!==this.key) await this.use(user.id,user);
              else if(event==='SIGNED_OUT'&&this.key!=='guest') await this.use('guest');
              if(event==='PASSWORD_RECOVERY') this.onRecovery();
            } catch(error) {this.onStatus('error',error.message);}
          },0);
        });
      } catch(error) {this.onStatus('error',error.message);}
    }
    this.sync();
    window.addEventListener('online',()=>this.sync());
    window.addEventListener('offline',()=>this.onStatus('offline'));
    window.addEventListener('focus',()=>this.sync());
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.sync();});
    setInterval(()=>{if(!document.hidden)this.sync();},35000);
  }
  async use(key,user) {
    const slot=++this.epoch;
    const saved=await read(key);
    if(slot!==this.epoch)return;
    this.key=key;
    this.user=user;
    this.data=saved?.data||(key==='guest'?demo():blank());
    this.base=saved?.base||blank();
    this.revision=saved?.revision||0;
    this.dirty=!!saved?.dirty;
    this.serial=0;
    if(!saved) await this.persist();
    this.onChange(this.data,true);
    this.sync();
  }
  persist() {
    const snapshot=structuredClone({data:this.data,base:this.base,revision:this.revision,dirty:this.dirty});
    const previous=this.pendingWrite??Promise.resolve();
    const key=this.key;
    this.pendingWrite=previous.catch(()=>{}).then(()=>write(key,snapshot));
    return this.pendingWrite;
  }
  async save(data) {
    this.data=data;
    this.serial++;
    this.dirty=this.key!=='guest';
    try {await this.persist();}
    catch (error) {this.onStatus('error','This device could not save the change. '+error.message);throw error;}
    this.sync();
  }
  async sync() {
    if(!this.client||this.key==='guest') {if(this.data)this.onStatus('local');return;}
    if(!navigator.onLine) {this.onStatus('offline');return;}
    if(this.syncing) return;
    this.syncing=true;
    const slot=this.epoch;
    const key=this.key;
    try {
      this.onStatus('syncing');
      for(let attempt=0;attempt<4;attempt++) {
        const {data:remote,error}=await this.client.from('recall_workspaces').select('revision,payload').eq('user_id',key).maybeSingle();
        if(error)throw error;
        if(slot!==this.epoch)return;
        const revision=remote?.revision??0;
        if(!this.dirty) {
          if(revision!==this.revision) {
            this.revision=revision;
            this.base=remote?.payload??blank();
            this.data=structuredClone(this.base);
            await this.persist();
            this.onChange(this.data,false);
          }
        } else {
          const serial=this.serial;
          const live=structuredClone(this.data);
          const snapshot=revision!==this.revision?mergeCollections(this.base,live,remote?.payload??blank()):live;
          const {data:updated,error}=await this.client.rpc('recall_commit',{expected_revision:revision,next_payload:snapshot});
          if(error)throw error;
          if(slot!==this.epoch)return;
          if(!updated) continue;
          this.revision=updated;
          this.base=snapshot;
          if(serial===this.serial) {this.data=structuredClone(snapshot);this.dirty=false;}
          else {this.data=mergeCollections(live,this.data,snapshot);this.dirty=true;}
          await this.persist();
          this.onChange(this.data,false);
          if(this.dirty)continue;
        }
        this.onStatus('synced');
        return;
      }
      this.onStatus('offline','Changes are saved here and will retry on your next sync.');
    } catch(error) {
      if(slot===this.epoch) this.onStatus('error',error.message);
    } finally {
      this.syncing=false;
      if(this.epoch!==slot&&this.key!=='guest')this.sync();
    }
  }
}
