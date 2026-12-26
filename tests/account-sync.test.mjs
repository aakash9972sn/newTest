import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
const result = {testId:'bio', exam:'NEET', subject:'Biology', score:4, total:4,
  correct:1, wrong:0, unattempted:0, timeUsed:7, accuracy:100, at:1000, ownerUid:'A'};

async function setup() {
  // Exercise the real account callbacks with only the SDK and DOM stubbed.
  const records = new Map(), nodes = [];
  const element = () => {
    const node = {
      children:[], append(...items){ this.children.push(...items); },
      appendChild(item){this.append(item);}, replaceChildren(){this.children=[];},
      setAttribute(){}, addEventListener(name,cb){this['on'+name]=cb;},
      close(){this.onclose?.();}, remove(){}, showModal(){}
    };
    nodes.push(node);
    return node;
  };
  const document = {head:element(), body:element(), createElement:element,
    currentScript:{src:'https://example.org/firebase-account.js'}, querySelector:element};
  const window = { ...element(), location:{hostname:'example.org'} };
  const localStorage = {
    'aakash.cloud.enabled':'1', bestScore:'17',
    'tclab.result.bio':JSON.stringify(result),
    'tclab.result.legacy':JSON.stringify({...result, testId:'legacy', ownerUid:undefined}),
    getItem(k){return this[k] ?? null;}, setItem(k,v){this[k]=v;}, removeItem(k){delete this[k];}
  };
  let notify, nextUser, popupError, lookup;
  const auth = {currentUser:null};
  function switchUser(user) { auth.currentUser=user; notify(user); }
  const sdk = {
    getAuth:()=>auth, GoogleAuthProvider:class {},
    onAuthStateChanged(a,cb){notify=cb;cb(null);return ()=>{};},
    async signInWithPopup(){
      if (popupError) throw {code:popupError};
      switchUser(nextUser);
      return {user:nextUser};
    },
    async signOut(){switchUser(null);}
  };
  const path = (_, ...parts) => parts.join('/');
  const fs = {
    getFirestore:()=>({}), doc:path, collection:path, serverTimestamp:()=>1000,
    getDoc:async ref=>({exists:()=>records.has(ref),data:()=>records.get(ref)}),
    setDoc:async (ref,payload)=>records.set(ref,payload),
    deleteDoc:async ref=>records.delete(ref),
    documentId:()=>'id', where:(key,op,id)=>({key,op,id}), limit:n=>n,
    query:(ref,filter,limit)=>({ref,filter,limit}),
    async getDocs(q) {
      if (typeof q!=='string') {
        assert.equal(q.limit,1);
        assert.equal(q.filter.key,'id');
        assert.equal(q.filter.op,'==');
        lookup?.();
        const ref=q.ref+'/'+q.filter.id;
        return {docs:records.has(ref)?[{id:q.filter.id,data:()=>records.get(ref)}]:[]};
      }
      return {docs:[...records].filter(([k])=>k.startsWith(q+'/'))
        .map(([k,v])=>({id:k.split('/').pop(),data:()=>v}))};
    }
  };
  const context = vm.createContext({window,document,localStorage,URL,setTimeout,clearTimeout,
    mocks:[{getApps:()=>[],initializeApp:()=>({})},sdk,fs]});
  vm.runInContext(source('cloud-records.js'),context);
  const code=source('firebase-account.js').replace(/await Promise\.all\(\[\s*import\(prefix[^;]+?\]\)/,'mocks');
  vm.runInContext(code,context);
  await new Promise(resolve=>setImmediate(resolve));
  const login=nodes.find(n=>n.className==='account-login');
  const user=uid=>({uid,emailVerified:true,displayName:uid});
  return {window,localStorage,records,nodes,api:window.AakashAccount,
    async signIn(uid,error) {
      nextUser=user(uid); popupError=error;
      await login.onclick();
      await new Promise(resolve=>setImmediate(resolve));
    },
    signOut:()=>login.onclick(),
    changeDuringLookup:()=>{lookup=()=>switchUser(user('B'));}};
}

test('sign-in never imports legacy, anonymous or other-account results or a shared best score', async()=>{
  const h=await setup();
  await h.signIn('B');
  assert.deepEqual([...h.records.keys()],['users/B']);
  assert.equal(h.records.get('users/B').bestGuessScore,0);
  assert.equal(await h.api.save('testAttempts','bio-1000',result),false);
  assert.equal(await h.api.save('testAttempts','guest',{...result,ownerUid:null}),false);
  assert.equal(h.records.size,1);
});

test('save, delete, sign out and sign back in keeps cloud deletion and local history', async()=>{
  const h=await setup();
  await h.signIn('A');
  assert.equal(await h.api.save('testAttempts','bio-1000',result),true);
  const key='users/A/testAttempts/bio-1000';
  assert.equal(h.records.get(key).uid,'A');
  assert.equal(Object.hasOwn(h.records.get(key),'ownerUid'),false);
  assert.equal(await h.api.remove('testAttempts','bio-1000'),true);
  await h.signOut();
  await h.signIn('A');
  assert.equal(h.records.has(key),false);
  assert.equal(JSON.parse(h.localStorage['tclab.result.bio']).score,4);
});

test('changing account during a duplicate lookup aborts the write',async()=>{
  const h=await setup();
  await h.signIn('A');
  h.changeDuringLookup();
  assert.equal(await h.api.save('testAttempts','bio-1000',result),false);
  assert.ok(![...h.records.keys()].some(k=>k.includes('/testAttempts/')));
});

test('CUET PG and CUCET bookmarks retain exam labels and are isolated on device',async()=>{
  const h=await setup();
  await h.signIn('A');
  for (const exam of ['CUET PG','CUCET']) {
    h.window.AakashTestCentre={getCurrentBookmark:()=>({exam,question:'A question?'})};
    await h.nodes.find(n=>n.className==='account-bookmark').onclick();
    assert.equal(await h.api.save('testAttempts','bio-1000',{...result,exam}),false);
  }
  assert.deepEqual(JSON.parse(h.localStorage['tclab.device-bookmarks.A']).map(i=>i.exam),['CUET PG','CUCET']);
  assert.equal(h.records.size,1);
  await h.signOut();
  await h.signIn('B');
  await h.nodes.find(n=>n.textContent==='My saved data').onclick();
  assert.equal(h.nodes.some(n=>n.textContent==='Bookmarks on this device'),false);
});

test('unauthorized domain reports actual host, offers project settings, and performs no writes',async()=>{
  const h=await setup();
  await h.signIn('A','auth/unauthorized-domain');
  const diag=h.nodes.find(n=>n.className==='account-diagnostics');
  assert.equal(diag.hidden,false);
  assert.match(diag.children[0].textContent,/example\.org/);
  assert.match(diag.children[1].href,/authentication\/settings/);
  assert.equal(h.records.size,0);
  assert.equal(h.api.getUser(),null);
});
