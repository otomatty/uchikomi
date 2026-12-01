import 'fake-indexeddb/auto';
import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clearData, exportData, exportMatchLogs, getData, getMatchLogs, savePhrase, subscribe } from '../src/core/db';
import { editDistance, explainPhraseMatch, MATCH_LOGIC_VERSION, MATCH_LOG_RETENTION_MS, MAX_MATCH_LOGS, type MatchLog } from '../src/core/match-log';
import type { Phrase } from '../src/core/types';

const channel=globalThis.BroadcastChannel;(globalThis as any).BroadcastChannel=undefined;
after(()=>{globalThis.BroadcastChannel=channel;});
const name='uchikomi-v1',now=Date.now();
const requested=<T>(request:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
const completed=(tx:IDBTransaction)=>new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error);});
const remove=()=>requested(indexedDB.deleteDatabase(name));
beforeEach(remove);afterEach(remove);
const phrase=(id:string,patch:Partial<Phrase>={}):Phrase=>({id,text:'写真',reading:'しゃしん',roman:'syasinn',source:'capture',confidence:85,verified:false,capturedAt:now,lastSeenAt:now,seenCount:1,...patch});

test('edit distance is bounded and counts characters, not UTF-16 units',()=>{
  assert.equal(editDistance('写真','写真'),0);
  assert.equal(editDistance('写真','写直'),1);
  assert.equal(editDistance('𠮟る','叱る'),1);
  assert.equal(editDistance('あ','あいうえおか'),4,'more than the bound is reported as bound + 1');
});

test('explains merges by spelling and reading, and by a roman bridge',()=>{
  const saved=phrase('saved');
  const merged=explainPhraseMatch([saved],phrase('incoming',{text:'写 真',reading:'シャシン',roman:'shasinn'}),'saved');
  assert.equal(merged.outcome,'merged');assert.equal(merged.rule,'text+reading');assert.equal(merged.targetPhraseId,'saved');
  assert.deepEqual(merged.normalized,{label:'写真',kana:'しゃしん',roman:'shasinn'});
  assert.deepEqual(merged.nearMisses,[]);
  const bridged=explainPhraseMatch([saved],phrase('incoming',{reading:''}),'saved');
  assert.equal(bridged.outcome,'merged');assert.equal(bridged.rule,'roman-bridge');
  const again=explainPhraseMatch([{...saved,seenSources:[{id:'saved',count:1},{id:'older',count:2}]}],phrase('older'),'saved');
  assert.equal(again.outcome,'same-id');assert.equal(again.rule,'same-id');assert.equal(again.targetPhraseId,'saved');
});

test('explains why a phrase stayed separate and lists the closest saved keywords',()=>{
  const bridge=phrase('bridge',{text:'橋',reading:'はし',roman:'hasi'}),
    chopsticks=phrase('chopsticks',{text:'箸',reading:'はし',roman:'hasi',lastSeenAt:now+5}),
    upper=phrase('upper',{text:'上手',reading:'うわて',roman:'uwate'}),
    misread=phrase('misread',{text:'写直',reading:'しゃちょく',roman:'syatyoku'});
  const homophone=explainPhraseMatch([bridge,chopsticks],phrase('edge',{text:'端',reading:'はし',roman:'hasi'}),'edge');
  assert.equal(homophone.outcome,'new');assert.equal(homophone.rule,'no-same-text');
  assert.deepEqual(homophone.nearMisses.map(miss=>[miss.phraseId,miss.relation,miss.textDistance]),[
    ['chopsticks','same-reading-diff-text',1],['bridge','same-reading-diff-text',1],
  ],'the most recently seen of equally close keywords comes first');
  const reading=explainPhraseMatch([upper],phrase('skilled',{text:'上手',reading:'じょうず',roman:'zyouzu'}),'skilled');
  assert.equal(reading.rule,'reading-differs');
  assert.deepEqual(reading.nearMisses.map(miss=>miss.relation),['same-text-diff-reading']);
  const ocr=explainPhraseMatch([misread],phrase('photo'),'photo');
  assert.equal(ocr.rule,'no-same-text');
  assert.deepEqual(ocr.nearMisses.map(miss=>[miss.relation,miss.textDistance]),[['text-edit-1',1]]);
  const unrelated=explainPhraseMatch([phrase('cat',{text:'猫',reading:'ねこ',roman:'neko'})],phrase('photo'),'photo');
  assert.deepEqual(unrelated.nearMisses,[],'single-character spellings are not reported as one-character edits');
});

test('explains ambiguous roman bridges and phrases without any reading key',()=>{
  const a=phrase('a',{text:'今日',reading:'きょう',roman:'kyou'}),b=phrase('b',{text:'今日',reading:'こんにち',roman:'konniti'});
  const ambiguous=explainPhraseMatch([a,b],phrase('c',{text:'今日',reading:'',roman:'kyou'}),'c');
  assert.equal(ambiguous.outcome,'new');assert.equal(ambiguous.rule,'ambiguous-bridge');
  assert.deepEqual(new Set(ambiguous.nearMisses.map(miss=>miss.relation)),new Set(['same-text-unknown-reading']));
  const differs=explainPhraseMatch([a,b],phrase('d',{text:'今日',reading:'',roman:'kesa'}),'d');
  assert.equal(differs.rule,'roman-differs');
  const empty=explainPhraseMatch([a],phrase('e',{text:'今日',reading:'',roman:''}),'e');
  assert.equal(empty.rule,'no-reading-key');
  const many=explainPhraseMatch(Array.from({length:8},(_,index)=>phrase(`same-${index}`,{text:'今日',reading:`よみ${index}`})),phrase('f',{text:'今日',reading:'きょう'}),'f');
  assert.equal(many.nearMisses.length,5,'near misses are capped');
});

test('savePhrase records the actual decision for every save without changing what is saved',async()=>{
  const first=await savePhrase(phrase('first'));
  const second=await savePhrase(phrase('second',{text:'写 真',reading:'シャシン'}));
  const third=await savePhrase(phrase('third',{text:'写直',reading:'しゃちょく',roman:'syatyoku',source:'manual',tags:['手入力']}));
  assert.equal(second.id,first.id);assert.equal(third.id,'third');
  const logs=await getMatchLogs();
  assert.deepEqual(logs.map(log=>[log.input.phraseId,log.outcome,log.rule,log.targetPhraseId,log.existingCount]),[
    ['first','new','no-same-text','first',0],
    ['second','merged','text+reading','first',1],
    ['third','new','no-same-text','third',1],
  ]);
  assert.deepEqual(logs[2].input,{phraseId:'third',text:'写直',reading:'しゃちょく',roman:'syatyoku',source:'manual',confidence:85,verified:false,tags:['手入力']});
  assert.deepEqual(logs[2].nearMisses.map(miss=>[miss.phraseId,miss.relation]),[['first','text-edit-1']]);
  assert.ok(logs.every(log=>log.kind==='match'&&log.stage==='save'&&log.logicVersion===MATCH_LOGIC_VERSION));
  const exported=await exportMatchLogs();
  assert.equal(exported.format,'uchikomi-match-logs');assert.equal(exported.version,1);assert.deepEqual(exported.logs,logs);
  const backup=await exportData();
  assert.equal('matchLogs' in backup,false,'diagnostic logs are not part of the restorable backup');
  await clearData();
  assert.deepEqual(await getMatchLogs(),[]);
});

test('a failure to build a log never fails the recording itself',async()=>{
  const original=crypto.randomUUID,warn=console.warn;
  (crypto as any).randomUUID=()=>{throw new Error('log failure');};console.warn=()=>{};
  try{assert.equal((await savePhrase(phrase('kept'))).id,'kept');}
  finally{(crypto as any).randomUUID=original;console.warn=warn;}
  assert.deepEqual((await getData()).phrases.map(row=>row.id),['kept']);
  assert.deepEqual(await getMatchLogs(),[]);
});

test('logs older than the retention period and beyond the size cap are removed oldest first',async()=>{
  await getData();
  const database=await requested(indexedDB.open(name)),tx=database.transaction('matchLogs','readwrite'),done=completed(tx);
  const old=(id:string,at:number,seq:number)=>({id,at,seq,kind:'match'} as unknown as MatchLog);
  for(let index=0;index<3;index++)tx.objectStore('matchLogs').put(old(`expired-${index}`,now-MATCH_LOG_RETENTION_MS-60_000-index,index+1));
  for(let index=0;index<MAX_MATCH_LOGS;index++)tx.objectStore('matchLogs').put(old(`recent-${String(index).padStart(5,'0')}`,now-MATCH_LOG_RETENTION_MS/2+index,index+4));
  await done;database.close();
  await savePhrase(phrase('latest'));
  const logs=await getMatchLogs();
  assert.equal(logs.length,MAX_MATCH_LOGS);
  assert.equal(logs.some(log=>log.id.startsWith('expired-')),false);
  assert.equal(logs[0].id,'recent-00001','the single oldest recent log makes room for the new one');
  assert.equal(logs.at(-1)!.input.phraseId,'latest');
});

test('upgrading a v3 profile adds the log store and keeps every record',async()=>{
  const opening=indexedDB.open(name,3);
  opening.onupgradeneeded=()=>{
    const db=opening.result;db.createObjectStore('phrases',{keyPath:'id'});
    const attempts=db.createObjectStore('attempts',{keyPath:'id'});attempts.createIndex('phraseId','phraseId');attempts.createIndex('sessionId','sessionId');
    db.createObjectStore('sessions',{keyPath:'id'});db.createObjectStore('settings');
    db.createObjectStore('phraseAliases',{keyPath:'id'}).createIndex('phraseId','phraseId');
  };
  const db=await requested(opening),tx=db.transaction('phrases','readwrite'),done=completed(tx);
  tx.objectStore('phrases').put(phrase('existing'));await done;db.close();
  assert.deepEqual((await getData()).phrases.map(row=>row.id),['existing']);
  assert.deepEqual(await getMatchLogs(),[]);
  const inspect=await requested(indexedDB.open(name));
  try{assert.equal(inspect.version,4);assert.ok(inspect.objectStoreNames.contains('matchLogs'));}finally{inspect.close();}
});

test('logs saved within the same millisecond keep their save order',async()=>{
  const realNow=Date.now;Date.now=()=>now;
  try{for(const id of ['a','b','c','d','e','f','g','h'])await savePhrase(phrase(id,{text:`語${id}`,reading:'',roman:`go${id}`}));}
  finally{Date.now=realNow;}
  assert.deepEqual((await getMatchLogs()).map(log=>log.input.phraseId),['a','b','c','d','e','f','g','h']);
});

test('an edited spelling consolidated into an older keyword logs the keyword it now belongs to',()=>{
  const older=phrase('older'),edited=phrase('edited',{text:'猫',reading:'ねこ',roman:'neko',capturedAt:now+1});
  const explained=explainPhraseMatch([older,edited],{...edited,text:'写真',reading:'しゃしん',roman:'syasinn'},'older');
  assert.equal(explained.outcome,'merged');assert.equal(explained.rule,'text+reading');assert.equal(explained.targetPhraseId,'older');
  assert.deepEqual(explained.nearMisses,[],'neither the target nor the input itself is a near miss');
});

test('a same-spelling keyword without a reading and with another roman is not reported as a different reading',()=>{
  const unknown=phrase('unknown',{reading:'',roman:'syatyoku'});
  assert.equal(explainPhraseMatch([unknown],phrase('incoming'),'incoming').rule,'roman-differs');
  assert.equal(explainPhraseMatch([unknown,phrase('known',{reading:'しゃちょく'})],phrase('incoming'),'incoming').rule,'reading-differs');
});

test('savePhrase logs the canonical keyword returned after an existing row is consolidated again',async()=>{
  await savePhrase(phrase('older'));
  const edited=await savePhrase(phrase('edited',{text:'猫',reading:'ねこ',roman:'neko',capturedAt:now+1}));
  const result=await savePhrase({...edited,text:'写真',reading:'しゃしん',roman:'syasinn',lastSeenAt:now+10});
  assert.equal(result.id,'older');
  const last=(await getMatchLogs()).at(-1)!;
  assert.deepEqual([last.input.phraseId,last.outcome,last.targetPhraseId],['edited','merged','older']);
});

test('expired logs are not read or exported while no new keyword is saved',async()=>{
  await savePhrase(phrase('first'));
  assert.equal((await getMatchLogs()).length,1);
  assert.deepEqual(await getMatchLogs(Date.now()+MATCH_LOG_RETENTION_MS+1),[]);
  const realNow=Date.now;Date.now=()=>realNow()+MATCH_LOG_RETENTION_MS+1;
  try{assert.deepEqual((await exportMatchLogs()).logs,[]);}finally{Date.now=realNow;}
});

test('a failed log write rolls back only the log and leaks no unhandled rejection',async()=>{
  const leaked:unknown[]=[],onLeak=(reason:unknown)=>leaked.push(reason);
  const count=IDBObjectStore.prototype.count,warn=console.warn;
  process.on('unhandledRejection',onLeak);console.warn=()=>{};
  IDBObjectStore.prototype.count=function(){if(this.name==='matchLogs')throw new Error('log count failed');return count.apply(this,arguments as any);};
  try{
    assert.equal((await savePhrase(phrase('kept'))).id,'kept');
    await new Promise(resolve=>setTimeout(resolve,20));
  }finally{IDBObjectStore.prototype.count=count;console.warn=warn;process.off('unhandledRejection',onLeak);}
  assert.deepEqual(leaked,[]);
  assert.deepEqual((await getData()).phrases.map(row=>row.id),['kept']);
  assert.deepEqual(await getMatchLogs(),[]);
});

test('a log written by another extension page in the same millisecond stays before a later save',async()=>{
  await getData();
  // Another page committed first. Its ID would sort after this page's own
  // locally generated IDs, so only the transaction-assigned order is reliable.
  const database=await requested(indexedDB.open(name)),tx=database.transaction('matchLogs','readwrite'),done=completed(tx);
  tx.objectStore('matchLogs').put({id:'zzzz-other-page',at:now,seq:41,kind:'match',input:{phraseId:'other'}} as unknown as MatchLog);
  await done;database.close();
  const realNow=Date.now;Date.now=()=>now;
  try{await savePhrase(phrase('later'));await savePhrase(phrase('last',{text:'猫',reading:'ねこ',roman:'neko'}));}
  finally{Date.now=realNow;}
  const logs=await getMatchLogs(now);
  assert.deepEqual(logs.map(log=>[log.input.phraseId,log.seq]),[['other',41],['later',42],['last',43]]);
});

test('an asynchronous log write error is contained and the keyword still commits',async()=>{
  await savePhrase(phrase('first'));
  const put=IDBObjectStore.prototype.put,warn=console.warn;console.warn=()=>{};
  // Reusing an existing seq violates the unique index after the request starts.
  IDBObjectStore.prototype.put=function(value:any,key?:IDBValidKey){return put.call(this,this.name==='matchLogs'?{...value,seq:1}:value,key as IDBValidKey);};
  try{assert.equal((await savePhrase(phrase('second',{text:'猫',reading:'ねこ',roman:'neko'}))).id,'second');}
  finally{IDBObjectStore.prototype.put=put;console.warn=warn;}
  assert.deepEqual((await getData()).phrases.map(row=>row.id).sort(),['first','second']);
  assert.deepEqual((await getMatchLogs()).map(log=>log.input.phraseId),['first']);
});

test('a keyword transaction that aborts during the log write is saved again once, without a log',async()=>{
  const put=IDBObjectStore.prototype.put,warn=console.warn;let aborted=0;console.warn=()=>{};
  IDBObjectStore.prototype.put=function(value:any,key?:IDBValidKey){
    if(this.name==='matchLogs'){aborted++;this.transaction.abort();}
    return put.call(this,value,key as IDBValidKey);
  };
  try{assert.equal((await savePhrase(phrase('kept',{seenCount:3}))).id,'kept');}
  finally{IDBObjectStore.prototype.put=put;console.warn=warn;}
  assert.equal(aborted,1);
  const data=await getData();
  assert.deepEqual(data.phrases.map(row=>[row.id,row.seenCount]),[['kept',3]],'the aborted attempt left nothing behind');
  assert.deepEqual(await getMatchLogs(),[]);
});

test('concurrent saves from two extension pages log in the order their keywords commit',async()=>{
  const other=await import('../src/core/db.ts?concurrent-extension-page');
  const committed:string[]=[],ids=['a','b','c','d','e','f','g','h'];
  await Promise.all(ids.map((id,index)=>(index%2?other.savePhrase:savePhrase)(phrase(id,{text:`語${id}`,reading:'',roman:`go${id}`})).then(saved=>committed.push(saved.id))));
  const logs=await getMatchLogs();
  assert.deepEqual(logs.map(log=>log.input.phraseId),committed);
  assert.deepEqual(logs.map(log=>log.seq),ids.map((_,index)=>index+1));
  assert.deepEqual(logs.map(log=>log.existingCount),ids.map((_,index)=>index),'each decision saw exactly the keywords committed before it');
});

test('when the cap is reached, logs with the same time are removed in save order',async()=>{
  await getData();
  const database=await requested(indexedDB.open(name)),tx=database.transaction('matchLogs','readwrite'),done=completed(tx);
  // Primary keys deliberately sort in the reverse of the save order.
  for(let seq=1;seq<=MAX_MATCH_LOGS;seq++)tx.objectStore('matchLogs').put({id:`z${String(MAX_MATCH_LOGS-seq).padStart(5,'0')}`,at:now,seq,kind:'match',input:{phraseId:`old-${seq}`}} as unknown as MatchLog);
  await done;database.close();
  await savePhrase(phrase('latest'));
  const logs=await getMatchLogs(now);
  assert.equal(logs.length,MAX_MATCH_LOGS);
  assert.deepEqual(logs.slice(0,2).map(log=>log.seq),[2,3],'only the first saved log is removed');
  assert.deepEqual([logs.at(-1)!.input.phraseId,logs.at(-1)!.seq],['latest',MAX_MATCH_LOGS+1]);
});

test('a failed log write at the cap keeps every existing log',async()=>{
  await getData();
  const database=await requested(indexedDB.open(name)),tx=database.transaction('matchLogs','readwrite'),done=completed(tx);
  for(let seq=1;seq<=MAX_MATCH_LOGS;seq++)tx.objectStore('matchLogs').put({id:`old-${String(seq).padStart(5,'0')}`,at:now,seq,kind:'match',input:{phraseId:`old-${seq}`}} as unknown as MatchLog);
  await done;database.close();
  const put=IDBObjectStore.prototype.put,warn=console.warn;console.warn=()=>{};
  // Collide with the newest row, which the cap would never remove.
  IDBObjectStore.prototype.put=function(value:any,key?:IDBValidKey){return put.call(this,this.name==='matchLogs'?{...value,seq:MAX_MATCH_LOGS}:value,key as IDBValidKey);};
  try{assert.equal((await savePhrase(phrase('kept'))).id,'kept');}
  finally{IDBObjectStore.prototype.put=put;console.warn=warn;}
  const logs=await getMatchLogs(now);
  assert.equal(logs.length,MAX_MATCH_LOGS);
  assert.deepEqual([logs[0].seq,logs.at(-1)!.seq],[1,MAX_MATCH_LOGS],'the oldest log is not removed when the new one was not stored');
});

test('an error after the keyword commits is reported without saving it again',async()=>{
  let notified=0;
  const unsubscribe=subscribe(()=>{notified++;throw new Error('listener failed');}),warn=console.warn;console.warn=()=>{};
  try{await assert.rejects(savePhrase(phrase('once',{seenCount:2})),/listener failed/);}
  finally{unsubscribe();console.warn=warn;}
  assert.equal(notified,1,'the committed save is not repeated');
  assert.deepEqual((await getData()).phrases.map(row=>[row.id,row.seenCount]),[['once',2]]);
  assert.deepEqual((await getMatchLogs()).map(log=>log.input.phraseId),['once'],'no second save, so no second log');
});
