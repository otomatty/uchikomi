import { useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { Download, Upload, Trash2, Check, ArrowRight, RefreshCw, Crop, Plus, Target, CalendarDays } from 'lucide-react';
import { MAX_SCORE, type Phrase, type Session, type Settings } from '../core/types';
import * as db from '../core/db';
import { createMatcher, kanaToRoman, normalizeRoman } from '../core/romaji';
import { groupDuplicatePhrases } from '../core/phrase-dedupe';
import { isReplayShortcut, REPLAY_SHORTCUT_OPTIONS } from '../core/shortcuts';
import { Modal, useApp, uid, Spinner, fmt, extensionMessage, isExtension } from './shared';
import { version } from '../../package.json';
import { PhrasePerformance } from './Insights';

export function SettingsDialog({onClose}:{onClose:()=>void}){
  const {data,notify,refresh,status}=useApp();const [values,setValues]=useState<Settings>({...data.settings,autoRecord:data.settings.autoRecord&&status.autoRecordPaused!==true});
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[deleteConfirm,setDeleteConfirm]=useState(false);
  const [restorePending,setRestorePending]=useState(false),[restoreError,setRestoreError]=useState('');
  const importRef=useRef<HTMLInputElement>(null);const recording=['recording','starting','stopping'].includes(status.state);
  const edited=useRef<Partial<Settings>>({});
  const change=(patch:Partial<Settings>)=>{Object.assign(edited.current,patch);setValues(current=>({...current,...patch}));};
  const save=async(e:FormEvent)=>{e.preventDefault();if(busy||restorePending)return;setError('');if(!Number.isFinite(values.targetScore)||values.targetScore<=0||values.targetScore>1000000||!values.targetDate){setError('目標スコアと日付を確認してください。');return;}setBusy(true);try{const patch={...edited.current};const saved=await db.updateSettings(patch);if(isExtension&&patch.autoRecord!==undefined)await extensionMessage(saved.autoRecord?'UCHI_RESUME':'UCHI_STOP');if(isExtension&&(patch.replayShortcut!==undefined||patch.liveSpeed!==undefined))await extensionMessage('UCHI_REPLAY_SETTINGS_CHANGED');notify('設定を更新しました');onClose();}catch{setError('保存できませんでした。もう一度お試しください。');}finally{setBusy(false);}};
  const saveJson=(value:unknown,name:string)=>{const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`${name}-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);};
  const downloadMatchLogs=async()=>{setBusy(true);setError('');try{const logs=await db.exportMatchLogs();saveJson(logs,'uchikomi-match-logs');notify(`判定ログ${logs.logs.length}件を書き出しました`);}catch(e){setError(e instanceof Error?e.message:'書き出せませんでした。');}finally{setBusy(false);}};
  const download=async()=>{setBusy(true);setError('');try{saveJson(await db.exportData(),'uchikomi');notify('バックアップを書き出しました');}catch(e){setError(e instanceof Error?e.message:'書き出せませんでした。');}finally{setBusy(false);}};
  const reflectRestoredSettings=async()=>{
    await refresh();setValues(await db.getSettings());
    if(isExtension)await extensionMessage('UCHI_SETTINGS_RESTORED');
    setRestorePending(false);setRestoreError('');
  };
  const retryRestore=async()=>{
    if(busy)return;setBusy(true);setRestoreError('');
    try{await reflectRestoredSettings();notify('記録設定を反映しました');onClose();}
    catch{setRestoreError('バックアップは読み込み済みです。記録設定を反映できませんでした。');}
    finally{setBusy(false);}
  };
  const upload=async(file?:File)=>{
    if(!file||busy||recording||restorePending)return;setBusy(true);setError('');setRestoreError('');
    try{
      try{await db.importData(JSON.parse(await file.text()));}
      catch(e){setError(e instanceof Error?e.message:'このファイルは読み込めません。');return;}
      // Import has committed. A later UI/runtime failure must not imply that
      // the file needs importing again or hide the successfully restored data.
      edited.current={};setRestorePending(true);notify('バックアップを読み込みました');
      try{await reflectRestoredSettings();onClose();}
      catch{setRestoreError('バックアップは読み込み済みです。記録設定を反映できませんでした。');}
    }finally{setBusy(false);if(importRef.current)importRef.current.value='';}
  };
  return <Modal title="目標と設定" onClose={onClose}><form onSubmit={save} className="modal-body"><div className="settings-heading"><Target size={16}/><span>12月25日へ、あなたのペースで。</span></div><div className="form-grid"><label className="field"><span>目標スコア</span><div className="input-unit"><input type="number" min="1" max="1000000" required disabled={busy||restorePending} value={values.targetScore} onChange={e=>change({targetScore:Number(e.target.value)})}/><span>円</span></div></label><label className="field"><span>目標日</span><input type="date" required disabled={busy||restorePending} value={values.targetDate} onChange={e=>change({targetDate:e.target.value})}/></label></div><div className="form-grid"><label className="field"><span>開始時の目安</span><div className="input-unit"><input type="number" min="0" max="1000000" required disabled={busy||restorePending} value={values.baselineScore} onChange={e=>change({baselineScore:Number(e.target.value)})}/><span>円</span></div></label><label className="field"><span>1セットの復習</span><select disabled={busy||restorePending} value={values.sessionLength} onChange={e=>change({sessionLength:Number(e.target.value)})}><option value="5">5語</option><option value="10">10語</option><option value="15">15語</option><option value="20">20語</option></select></label></div><label className="field"><span>再プレイのキー</span><select aria-label="再プレイのキー" aria-describedby="replay-shortcut-hint" data-testid="replay-shortcut" value={values.replayShortcut} disabled={busy||restorePending} onChange={e=>{const replayShortcut=e.target.value;if(isReplayShortcut(replayShortcut))change({replayShortcut});}}>{REPLAY_SHORTCUT_OPTIONS.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select><small id="replay-shortcut-hint">寿司打の結果画面で使えます。Escはいつでも使えます。</small></label><label className="setting-toggle"><span><strong>寿司打を自動で記録</strong><small>ゲーム画面を表示している間だけ記録します</small></span><input type="checkbox" role="switch" aria-label="寿司打を自動で記録" disabled={busy||restorePending} checked={values.autoRecord} onChange={e=>change({autoRecord:e.target.checked})}/></label><label className="setting-toggle"><span><strong>寿司打で打鍵速度を表示</strong><small>ゲーム画面の外側に、直近1秒の打鍵数（key/s）を表示します</small></span><input type="checkbox" role="switch" aria-label="寿司打で打鍵速度を表示" data-testid="live-speed-setting" disabled={busy||restorePending} checked={values.liveSpeed} onChange={e=>change({liveSpeed:e.target.checked})}/></label>{error&&<p className="inline-error" role="alert">{error}</p>}<button className="button primary full" disabled={busy||restorePending} type="submit">{busy?<Spinner/>:<Check size={17}/>}保存する</button></form><div className="settings-data"><div className="section-title"><h3>データ</h3><span className="local-tag"><span/>この端末に保存</span></div><div className="backup-buttons"><button className="button secondary" data-testid="export-data" onClick={()=>void download()} disabled={busy}><Download size={16}/>書き出す</button><button className="button secondary" onClick={()=>importRef.current?.click()} disabled={busy||recording||restorePending}><Upload size={16}/>読み込む</button><input ref={importRef} data-testid="import-file" className="sr-only" disabled={busy||recording||restorePending} type="file" accept="application/json,.json" onChange={e=>void upload(e.target.files?.[0])}/></div><p className="microcopy">{data.phrases.length}語・{data.sessions.length}セッション。バックアップから復元できます。</p><div className="match-log-export"><button type="button" className="text-button muted" data-testid="export-match-logs" onClick={()=>void downloadMatchLogs()} disabled={busy}><Download size={13}/>キーワード判定ログを書き出す</button><small>同じキーワードかの判定記録（直近30日・最大5,000件）。分析用で、復元には使いません。</small></div>{restorePending&&restoreError&&<div><p className="inline-error" role="alert">{restoreError}</p><button type="button" className="button secondary small" data-testid="retry-restored-settings" disabled={busy} onClick={()=>void retryRestore()}><RefreshCw size={14}/>設定の反映を再試行</button></div>}{deleteConfirm?<div className="delete-confirm"><p>すべての練習記録を削除しますか？</p><div className="button-row"><button className="button secondary small" onClick={()=>setDeleteConfirm(false)}>戻る</button><button className="button danger small" disabled={busy||recording||restorePending} onClick={async()=>{setBusy(true);try{await db.clearData();await refresh();notify('練習記録を削除しました');onClose();}catch{setError('削除できませんでした。');}finally{setBusy(false);}}}>削除する</button></div></div>:<button className="text-button muted danger-text" disabled={recording||restorePending} onClick={()=>setDeleteConfirm(true)}><Trash2 size={13}/>練習記録をリセット</button>}<div className="about-line"><span>UCHIKOMI {version}</span><span>個人用・非公式トレーナー</span></div></div></Modal>;
}

export function ScoreDialog({session,onClose}:{session?:Session;onClose:()=>void}){
  const {notify}=useApp();const initialScore=session?.scoreReview??session;const [score,setScore]=useState(initialScore?.score?.toString()||'');
  const reviewEvidence=session?.scoreReview?.evidence;
  const evidence=[reviewEvidence,session?.scoreEvidence].filter((image,index,all):image is string=>Boolean(image)&&all.indexOf(image)===index);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const submit=async(e:FormEvent)=>{e.preventDefault();const n=Number(score);if(score.trim()===''||!Number.isInteger(n)||n<0||n>MAX_SCORE){setError('結果画面の合計金額を入力してください。');return;}setBusy(true);try{await db.saveSession({...session,id:session?.id||uid(),startedAt:session?.startedAt||Date.now(),endedAt:session?.endedAt||Date.now(),source:session?.source||'manual',score:n,scoreType:'total',scoreSource:'manual',scoreReview:undefined,scoreConfidence:undefined,scoreTotal:n,course:10000,mode:'accuracy',phraseCount:session?.phraseCount||0,correctKeys:session?.correctKeys||0,mistakes:session?.mistakes||0,durationMs:session?.durationMs||0});notify('スコアを記録しました');onClose();}catch{setError('記録できませんでした。');}finally{setBusy(false);}};
  return <Modal title="今回のスコア" subtitle="高級 10,000円コース · 正確重視" onClose={onClose}><form className="modal-body score-form" onSubmit={submit}>{session?.scoreSource==='ocr'&&<div className="score-auto-notice"><Check size={15}/>結果画面から自動で取得したスコアです</div>}{session?.scoreSource==='ocr'&&session.scoreModeSource==='configured'&&<p className="microcopy">モードは練習設定の「正確重視」で記録しています。</p>}{evidence.map(image=><div className="phrase-proof" key={image===reviewEvidence?"review":"saved"}><img src={image} alt={evidence.length===1?"スコアを読み取った結果画面":image===reviewEvidence?"確認候補を読み取った結果画面":"保存済みスコアの結果画面"}/><span>{evidence.length===1?"読み取り時の画面":image===reviewEvidence?"確認候補の画面":"保存済みスコアの画面"}</span></div>)}{session?.scoreReview&&<p className="microcopy">{session.scoreReview.reason}</p>}<label className="field"><span>食べた金額の合計</span><div className="score-entry"><input aria-label="スコア" type="number" required step="1" min="0" max={MAX_SCORE} placeholder="18,000" value={score} onChange={e=>setScore(e.target.value)}/><span>円</span></div></label>{error&&<p className="inline-error" role="alert">{error}</p>}<button className="button primary full" type="submit" disabled={busy}>{busy?<Spinner/>:<Plus size={17}/>}スコアを保存</button></form></Modal>;
}

export function PhraseDialog({phrase,onClose,onPractice,onSaved,allowDelete=true}:{phrase?:Phrase;onClose:()=>void;onPractice?:(phrase:Phrase)=>void;onSaved?:(saved:Phrase,previousId:string|undefined)=>void;allowDelete?:boolean}){
  const {data,notify}=useApp();const [text,setText]=useState(phrase?.text||''),[reading,setReading]=useState(phrase?.reading||''),[roman,setRoman]=useState(phrase?.roman||'');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');const [remove,setRemove]=useState(false);
  const duplicate=useMemo(()=>{
    if(!text.trim())return;
    const draft:Phrase={id:'',text:text.trim(),reading:reading.normalize('NFKC').trim(),roman:normalizeRoman(roman),source:'manual',confidence:100,verified:true,capturedAt:0,lastSeenAt:0,seenCount:1};
    const ownIds=new Set(phrase?.seenSources?.map(source=>source.id));
    if(phrase)ownIds.add(phrase.id);
    const existing=data.phrases.filter(row=>!ownIds.has(row.id));
    return groupDuplicatePhrases([...existing,draft]).find(group=>group.includes(draft))?.find(row=>row!==draft);
  },[data.phrases,phrase,text,reading,roman]);
  const save=async(practice:boolean)=>{
    const r=normalizeRoman(roman),kana=reading.normalize('NFKC').trim();
    if(!text.trim()||!r||!/^[\x21-\x7e]+$/.test(r)){setError('キーワードと半角のローマ字を確認してください。');return;}
    if(kana){
      if(!/^[ぁ-ゖァ-ヺー\x20-\x7e、。，・「」『』]+$/.test(kana)){setError('ふりがなは、ひらがな・カタカナ・半角英数記号で入力してください。');return;}
      const matcher=createMatcher(kana,r);let accepted=true;
      for(const key of r)if(!matcher.feed(key).accepted){accepted=false;break;}
      if(!accepted||!matcher.complete){setError('ふりがなとローマ字が一致しません。修正するか、ふりがなを空にしてください。');return;}
    }
    setBusy(true);setError('');
    try{
      const value:Phrase={...phrase,id:phrase?.id||uid(),text:text.trim(),reading:kana,roman:r,source:phrase?.source||'manual',confidence:phrase?.confidence??100,verified:true,capturedAt:phrase?.capturedAt||Date.now(),lastSeenAt:phrase?.lastSeenAt||Date.now(),seenCount:phrase?.seenCount||1};
      let saved:Phrase;
      if(phrase){saved=await db.updatePhrase(phrase.id,{text:value.text,reading:value.reading,roman:value.roman,verified:true});}else saved=await db.savePhrase(value);
      const merged=duplicate&&(saved.id!==value.id||saved.seenSources?.some(source=>source.id===duplicate.id));
      notify(merged?`既存のキーワード「${duplicate.text}」にまとめました`:'キーワードを保存しました');
      onSaved?.(saved,phrase?.id);onClose();if(practice)onPractice?.(saved);
    }catch(e){setError(e instanceof Error?e.message:'保存できませんでした。');}finally{setBusy(false);}
  };
  return <Modal title={phrase?phrase.verified?'キーワードを編集':'読み取りを確認':'キーワードを追加'} onClose={onClose}><div className="modal-body">{phrase?.screenshot&&<div className="phrase-proof"><img src={phrase.screenshot} alt="出題されたキーワードのキャプチャ"/><span>出題時の画面</span></div>}<label className="field"><span>キーワード</span><input maxLength={100} value={text} onChange={e=>setText(e.target.value)} placeholder="実際に出題されたキーワード"/></label><label className="field"><span>ふりがな<span className="field-optional">任意</span></span><input maxLength={120} value={reading} onChange={e=>setReading(e.target.value)} placeholder="ひらがなで入力"/></label><label className="field"><span>ローマ字{reading&&<button type="button" className="text-button" onClick={()=>setRoman(kanaToRoman(reading))}>ふりがなから入力</button>}</span><input maxLength={240} spellCheck={false} className="mono" value={roman} onChange={e=>setRoman(e.target.value)} placeholder="romaji"/><small>{reading?'ふりがながあると、複数の打ち方で復習できます。':'表示されたローマ字で復習します。'}</small></label>{error&&<p className="inline-error" role="alert">{error}</p>}{duplicate&&<p className="field-notice" role="status" data-testid="phrase-duplicate-notice">既存のキーワード「{duplicate.text}{duplicate.reading&&`（${duplicate.reading}）`}」と同じです。保存すると 1 つにまとめ、入力記録も引き継ぎます。</p>}<div className="button-row"><button className="button secondary grow" disabled={busy} onClick={()=>void save(false)}><Check size={16}/>保存</button>{onPractice&&<button className="button primary grow" disabled={busy} onClick={()=>void save(true)}>{busy?<Spinner/>:<>保存して復習<ArrowRight size={16}/></>}</button>}</div>{phrase&&<PhrasePerformance phraseId={phrase.id}/>}{phrase&&allowDelete&&(remove?<div className="delete-confirm"><p>この語句と復習記録を削除しますか？</p><div className="button-row"><button className="button secondary small" onClick={()=>setRemove(false)}>戻る</button><button className="button danger small" disabled={busy} onClick={async()=>{setBusy(true);try{await db.deletePhrase(phrase.id);notify('キーワードを削除しました');onClose();}catch{setError('削除できませんでした。');}finally{setBusy(false);}}}>削除する</button></div></div>:<button className="text-button muted danger-text" onClick={()=>setRemove(true)}><Trash2 size={13}/>このキーワードを削除</button>)}</div></Modal>;
}
