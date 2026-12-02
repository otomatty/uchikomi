import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, AudioLines, BookOpen, CalendarDays, Check, ChevronRight, CircleDot, Crop, Crosshair, Download, ExternalLink, Flag, Focus, Gauge, History, Home, Keyboard, Layers, Maximize2, MoreHorizontal, Pause, Play, Plus, RefreshCw, ScanLine, Search, Settings2, Sparkles, Target, TrendingUp, X } from 'lucide-react';
import type { PatternStat, Phrase, PracticePhrase, Session } from '../core/types';
import { clauseTarget, splitClauses } from '../core/clauses';
import { analyzePatterns, choosePractice, summarize } from '../core/analytics';
import { Brand, day, EmptyState, extensionMessage, Eyebrow, fmt, Highlight, isExtension, isPanel, openGame, openWorkspace, SectionTitle, Spinner, time, useApp } from './shared';
import { ProgressRing, ScoreChart } from './Chart';
import { PhraseDialog, ScoreDialog, SettingsDialog } from './Dialogs';
import { CalibrationDialog } from './Calibration';
import Practice from './Practice';
import WordsView from './WordsView';
import DailyTraining from './DailyTraining';

type View='home'|'words'|'growth'|'practice';
type Dialog={type:'settings'|'score'|'phrase'|'calibration';phrase?:Phrase;session?:Session}|null;
const NAV=[{id:'home' as const,title:'今日の練習',short:'今日',icon:Home},{id:'words' as const,title:'キーワード',short:'苦手',icon:Layers},{id:'growth' as const,title:'成長の記録',short:'成長',icon:TrendingUp}];

export default function App(){
  const {data,loaded,status,error,notify}=useApp();
  const autoEnabled=data.settings.autoRecord&&status.autoRecordPaused!==true;
  const initial=location.hash.replace('#','');const [view,setView]=useState<View>(['words','growth'].includes(initial)?initial as View:'home');
  const [dialog,setDialog]=useState<Dialog>(null),[filter,setFilter]=useState<string>(''),[queue,setQueue]=useState<PracticePhrase[]>([]),[pattern,setPattern]=useState<string|undefined>();
  const [practiceKey,setPracticeKey]=useState(0),[practiceUnsaved,setPracticeUnsaved]=useState(false);
  const stats=useMemo(()=>summarize(data),[data]);
  const patterns=useMemo(()=>analyzePatterns(data.attempts,data.phrases),[data]);
  const days=Math.max(0,Math.ceil((new Date(`${data.settings.targetDate}T23:59:59+09:00`).getTime()-Date.now())/86400000));
  const navigate=(v:View,practiceSaved=false,query='')=>{if(!practiceSaved&&view==='practice'&&practiceUnsaved&&v!=='practice'){notify('未保存の復習結果があります。保存を再試行してください。','error');return;}setView(v);if(!isPanel)history.replaceState(null,'',`#${v}${query}`);window.scrollTo({top:0,behavior:'instant'});};
  const startPractice=(pat?:string,phrase?:PracticePhrase,pool?:Phrase[])=>{
    if(view==='practice'&&practiceUnsaved){notify('未保存の復習結果があります。保存を再試行してください。','error');return;}
    const params = new URLSearchParams();
    if (phrase?.clause) {
      params.set('phrase',phrase.id);
      params.set('clause',phrase.clause.text);
      params.set('reading',phrase.clause.reading);
      params.set('offset',String(phrase.clause.start));
    }
    if (isPanel) {
      if (pat) params.set('pattern',pat);
      if (phrase) params.set('phrase',phrase.id);
      if (pool && !phrase) params.set('ids',pool.filter(p=>p.verified).map(p=>p.id).join(','));
      openWorkspace(`#practice${params.size ? '?' + params : ''}`);
      return;
    }
    let next:PracticePhrase[];
    if (phrase?.clause) next = Array<PracticePhrase>(5).fill(phrase);
    else if (phrase) next = choosePractice([phrase],data.attempts,5,pat);
    else next = choosePractice((pool || data.phrases).filter(p=>p.verified),data.attempts,data.settings.sessionLength,pat);
    if(!next.length){setFilter('review');navigate('words');notify('読み取ったキーワードを確認すると、復習を始められます。');return;}
    setQueue(next);setPattern(pat);setPracticeKey(k=>k+1);navigate('practice',false,params.size ? '?' + params : '');
  };
  useEffect(()=>{
    if (!loaded) return;
    const [page,query=''] = location.hash.slice(1).split('?');
    const params = new URLSearchParams(query);
    if (page==='calibration') setDialog({type:'calibration'});
    if (page==='words') {
      setView('words');
      if (params.has('pattern')) setFilter(params.get('pattern')!);
    }
    if (page!=='practice') return;
    const phrase = data.phrases.find(p=>p.id===params.get('phrase') && p.verified);
    if (params.has('clause')) {
      const clause = phrase && splitClauses(phrase).find(part=>part.text===params.get('clause') && part.reading===params.get('reading') && String(part.start)===params.get('offset'));
      if (phrase && clause) startPractice(undefined,clauseTarget(phrase,clause));
      else {
        setFilter('clauses'); navigate('words');
        notify('元のお題が変更されたため、文節を選び直してください。');
      }
      return;
    }
    const ids = params.get('ids')?.split(',');
    startPractice(params.get('pattern')||undefined,phrase,ids?data.phrases.filter(p=>ids.includes(p.id)):undefined);
  },[loaded]);
  const updatePracticeQueue=(saved:Phrase,previousId:string|undefined)=>{
    const ids=new Set(saved.seenSources?.map(source=>source.id));
    ids.add(saved.id);
    if(previousId)ids.add(previousId);
    setQueue(q=>q.map(phrase=>!phrase.clause&&ids.has(phrase.id)?saved:phrase));
  };
  const open=async()=>{try{await openGame();}catch(e){notify((e as Error).message,'error');}};
  if(!loaded)return <div className="app-loading"><Brand/><Spinner size={22}/></div>;
  return <div className={`app-shell ${isPanel?'panel-shell':''}`} data-testid="app-shell">
    {!isPanel&&<aside className="sidebar"><a className="brand-link" href="#home" onClick={e=>{e.preventDefault();navigate('home');}}><Brand/></a><div className="sidebar-section-label">YOUR TRAINING</div><nav aria-label="メインナビゲーション">{NAV.map(n=><button key={n.id} aria-label={n.title} data-testid={`nav-${n.id==='home'?'dashboard':n.id==='words'?'phrases':n.id}`} className={`nav-link ${view===n.id?'active':''}`} aria-current={view===n.id?'page':undefined} onClick={()=>{setFilter('');navigate(n.id);}}><n.icon size={18}/><span>{n.title}</span>{n.id==='words'&&data.phrases.filter(p=>!p.verified).length>0&&<span className="nav-count">{data.phrases.filter(p=>!p.verified).length}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="challenge-card"><div className="challenge-icon"><Flag size={19}/></div><span>12月のチャレンジ</span><strong>{fmt(data.settings.targetScore)}<small>円</small></strong><div><span>{data.settings.targetDate.slice(5).replace('-',' / ')} まで</span><strong>あと {days} 日</strong></div><div className="mini-track"><span style={{width:`${Math.min(100,(stats.best??data.settings.baselineScore)/data.settings.targetScore*100)}%`}}/></div></div><button className="nav-link settings-link" aria-label="設定" data-testid="nav-settings" onClick={()=>setDialog({type:'settings'})}><Settings2 size={18}/><span>設定</span></button><div className="sidebar-local"><span/>LOCAL & PRIVATE</div></div></aside>}
    <main className={`main ${view==='practice'?'practice-main':''}`}>
      {!isExtension&&<div className="preview-mode"><span>UI PREVIEW</span><span>画面記録は、Chrome拡張で利用できます。</span></div>}
      {isPanel?<header className="panel-header"><Brand small/><div><button className="icon-button" aria-label="広い画面で開く" onClick={()=>openWorkspace(`#${view}`)}><Maximize2 size={17}/></button><button className="icon-button" data-testid="nav-settings" aria-label="設定" onClick={()=>setDialog({type:'settings'})}><Settings2 size={17}/></button></div></header>:<header className="topbar"><span className="breadcrumb">MY WORKSPACE<span>/</span>{view==='practice'?'集中トレーニング':NAV.find(n=>n.id===view)?.title}</span><div className="topbar-right"><span className="course-label"><span/>高級 10,000円 · 正確重視</span><button className="icon-button" aria-label="設定を開く" onClick={()=>setDialog({type:'settings'})}><Settings2 size={18}/></button></div></header>}
      {error&&<div className="error-banner" role="alert">{error}<button onClick={()=>location.reload()}>再読み込み</button></div>}
      <div className="page-content">
      {view==='home'&&<>
        {!isPanel&&<div className="page-heading"><div><Eyebrow>MAKE EVERY KEY COUNT</Eyebrow><h1>昨日の自分を、ひとつ超える。</h1><p>実際の出題から、あなたの苦手だけを練習。</p></div><button className="button secondary" onClick={()=>setDialog({type:'score'})}><Plus size={17}/>スコアを記録</button></div>}
        {isPanel?<><div className="panel-goal"><div><Eyebrow>YOUR PERSONAL BEST</Eyebrow><strong>{fmt(stats.best??data.settings.baselineScore)}<small>円</small></strong><span>{stats.best===null?'開始時の目安':'自己ベスト'}<span className="goal-separator">/</span>目標 {fmt(data.settings.targetScore)}円</span></div><ProgressRing value={stats.best??data.settings.baselineScore} total={data.settings.targetScore} size={76}/></div><CaptureCard onCalibration={()=>setDialog({type:'calibration'})} onScore={session=>setDialog({type:'score',session})}/></>:<div className="hero-grid"><div className="goal-card"><div className="card-eyebrow"><span><Target size={15}/> YOUR NEXT RECORD</span><span className="goal-date"><CalendarDays size={13}/>{data.settings.targetDate.slice(5).replace('-','.')}</span></div><div className="goal-main"><div><span className="goal-label">目指すのは</span><div className="goal-number">{fmt(data.settings.targetScore)}<small>円</small><span className="goal-period">.</span></div></div><ProgressRing value={stats.best??data.settings.baselineScore} total={data.settings.targetScore} size={114}/></div><div className="goal-bottom"><div><span>{stats.best===null?'開始時の目安':'自己ベスト'}</span><strong>{fmt(stats.best??data.settings.baselineScore)}<small> 円</small></strong></div><div><span>目標まで</span><strong className="orange-text">{fmt(Math.max(0,data.settings.targetScore-(stats.best??data.settings.baselineScore)))}<small> 円</small></strong></div><span className="goal-note">{stats.best===null?'最初の記録を、今日。':'一打ずつ、近づいている。'}</span></div></div><div className="start-card"><span className="start-card-icon"><ScanLine size={25}/></span><Eyebrow>CAPTURE YOUR PLAY</Eyebrow><h2>いつもの寿司打を、<br/>練習データに。</h2><button className="button dark full" onClick={()=>void open()}>寿司打を開く<ArrowUpRight size={18}/></button><span className="start-card-foot">{autoEnabled?'表示したゲーム画面から自動で記録':'自動記録は一時停止中 · 設定から再開'}</span></div></div>}
        {!isPanel&&<div className="quick-stats"><Stat label="直近5回の中央値" value={stats.median===null?'—':fmt(stats.median)} unit="円" sub={stats.delta===null?'結果画面から、自動で記録':`${stats.delta>=0?'+':''}${fmt(stats.delta)} 円 / 開始時比`} icon={<TrendingUp size={17}/>}/><Stat label="復習の正確率" value={stats.accuracy===null?'—':stats.accuracy.toFixed(1)} unit="%" sub="確かな入力を、積み重ねる" icon={<Crosshair size={17}/>}/><Stat label="確認済みキーワード" value={String(data.phrases.filter(p=>p.verified).length)} unit="語" sub={`${data.phrases.filter(p=>!p.verified).length} 語の読み取りを確認待ち`} icon={<BookOpen size={17}/>}/></div>}
        <div className="home-lower"><section className="weak-section"><SectionTitle number="01" title="今日の集中ポイント"><button className="text-button" onClick={()=>{setFilter('weak');navigate('words');}}>すべて<ChevronRight size={15}/></button></SectionTitle><div className="weak-card">{patterns.length?<><div className="pattern-grid">{patterns.slice(0,3).map((p,i)=><PatternTile key={p.pattern} p={p} index={i} onClick={()=>{setFilter(p.pattern);navigate('words');}}/>)}</div><div className="weak-card-bottom"><span><Sparkles size={14}/>苦手な組み合わせを含む出題から</span><button className="button primary" data-testid="nav-practice" onClick={()=>startPractice()}>{data.settings.sessionLength}語を復習<ArrowRight size={17}/></button></div></>:<EmptyState symbol={<Focus size={27}/>} title={data.phrases.some(p=>p.verified)?'あなたの苦手を、見つけよう。':'苦手は、プレイから見つかる。'} body={data.phrases.some(p=>p.verified)?'集めたキーワードを復習すると、文字の組み合わせを分析します。':'記録したキーワードが、あなただけの練習帳に。'} action={data.phrases.some(p=>p.verified)?<button className="button primary" data-testid="nav-practice" onClick={()=>startPractice()}><Play size={16}/>復習をはじめる</button>:<button className="button secondary" onClick={()=>void open()}>寿司打でキーワードを集める<ArrowUpRight size={15}/></button>}/>}</div>{data.phrases.some(p=>!p.verified)&&<button className="review-banner" onClick={()=>{setFilter('review');navigate('words');}}><div><span className="review-symbol"><ScanLine size={18}/></span><span><strong>{data.phrases.filter(p=>!p.verified).length}語を確認すると、復習できます</strong><small>読み取った文字をチェック</small></span></div><ChevronRight size={18}/></button>}</section><section className="recent-section"><SectionTitle number="02" title={isPanel?'最近のキーワード':'最近のプレイ'}/><RecentList phrases={data.phrases} sessions={data.sessions} onPhrase={p=>setDialog({type:'phrase',phrase:p})} onScore={s=>setDialog({type:'score',session:s})}/></section></div>
      </>}
      {view==='words'&&<WordsView patterns={patterns} filter={filter} setFilter={setFilter} onEdit={phrase=>setDialog({type:'phrase',phrase})} onNew={()=>setDialog({type:'phrase'})} onPractice={startPractice}/>}
      {view==='growth'&&<><div className="page-heading"><div><Eyebrow>YOUR PROGRESS</Eyebrow><h1>積み重ねは、見える。</h1><p>記録を重ねるほど、変化がはっきり。</p></div><button className="button secondary" onClick={()=>setDialog({type:'score'})}><Plus size={17}/>スコアを記録</button></div><div className="quick-stats growth-stats"><Stat label="自己ベスト" value={stats.best===null?'—':fmt(stats.best)} unit="円" icon={<Flag size={17}/>}/><Stat label="直近5回の中央値" value={stats.median===null?'—':fmt(stats.median)} unit="円" icon={<TrendingUp size={17}/>}/><Stat label="復習したキーワード" value={String(stats.practiceCount)} unit="語" icon={<Check size={17}/>}/></div><DailyTraining data={data}/><section className="chart-card"><SectionTitle title="スコアの推移"><span className="small-tag">食べた金額の合計</span></SectionTitle><ScoreChart sessions={data.sessions} target={data.settings.targetScore} onRecord={()=>setDialog({type:'score'})} compact={isPanel}/></section><section className="improvement-section"><SectionTitle title="文字の組み合わせの変化"/>{patterns.filter(p=>p.improvement!==null).length?<div className="improvement-list">{patterns.filter(p=>p.improvement!==null).sort((a,b)=>(b.improvement??0)-(a.improvement??0)).slice(0,8).map(p=><div key={p.pattern}><strong className="mono">{p.pattern}</strong><span>{Math.round(p.previousMedianMs!)}<ArrowRight size={12}/>{Math.round(p.medianMs)}<small>ms</small></span><span className={p.improvement!>=0?'green-text':'orange-text'}>{p.improvement!>=0?<ArrowDownRight size={16}/>:<ArrowUpRight size={16}/>} {Math.abs(p.improvement!).toFixed(0)}% {p.improvement!>=0?'短縮':'増加'}</span><button className="icon-button" aria-label={`${p.pattern}を復習`} onClick={()=>startPractice(p.pattern)}><Play size={16}/></button></div>)}</div>:<div className="quiet-empty"><AudioLines size={23}/><p>同じ組み合わせの記録が増えると、<br/>入力間隔の変化がここに表示されます。</p></div>}</section><section><SectionTitle title="プレイ履歴"/><RecentList sessions={data.sessions} phrases={[]} onPhrase={()=>{}} onScore={s=>setDialog({type:'score',session:s})} long/></section></>}
      {view==='practice'&&<Practice key={practiceKey} onUnsavedChange={setPracticeUnsaved} queue={queue} pattern={pattern} onPhraseSaved={updatePracticeQueue} onExit={()=>{setPracticeUnsaved(false);navigate('growth',true);}} onAgain={()=>{setPracticeUnsaved(false);setPracticeKey(k=>k+1);}}/>}
      {!isPanel&&view!=='practice'&&<footer className="page-footer"><span>ONE KEY AT A TIME.</span><span><span className="footer-dot"/>あなたの記録は、この端末に。</span></footer>}
      </div>
      {(isPanel||view!=='practice')&&<nav className={isPanel?'panel-nav':'mobile-nav'} aria-label="パネルナビゲーション">{NAV.map(n=><button key={n.id} aria-current={view===n.id?'page':undefined} className={view===n.id?'active':''} onClick={()=>{setFilter('');navigate(n.id);}}><n.icon size={18}/><span>{n.short}</span></button>)}</nav>}
    </main>
    {dialog?.type==='settings'&&<SettingsDialog onClose={()=>setDialog(null)}/>}
    {dialog?.type==='score'&&<ScoreDialog session={dialog.session} onClose={()=>setDialog(null)}/>}
    {dialog?.type==='phrase'&&<PhraseDialog phrase={dialog.phrase} onClose={()=>setDialog(null)} onPractice={p=>startPractice(undefined,p)}/>}
    {dialog?.type==='calibration'&&<CalibrationDialog onClose={()=>setDialog(null)}/>}
  </div>;
}

function Stat({label,value,unit,sub,icon}:{label:string;value:string;unit:string;sub?:string;icon:React.ReactNode}){return <div className="stat"><div className="stat-label">{icon}<span>{label}</span></div><div className="stat-value">{value}<small>{unit}</small></div>{sub&&<span className="stat-sub">{sub}</span>}</div>;}
function PatternTile({p,index,onClick}:{p:PatternStat;index:number;onClick:()=>void}){return <button className="pattern-tile" onClick={onClick}><span className="pattern-rank">0{index+1}<ArrowUpRight size={13}/></span><strong>{p.pattern}</strong><span className="pattern-meta">{p.confidence==='low'?'計測中':p.errorRate>5?'ミスを減らす':p.slow?'平均より遅い並び':'つながりを滑らかに'}</span><span className="pattern-delay">{Math.round(p.medianMs)}<small>ms</small><span className="pattern-meter"><i style={{width:`${Math.min(100,p.priority)}%`}}/></span></span></button>;}

function CaptureCard({onCalibration,onScore}:{onCalibration:()=>void;onScore:(session?:Session)=>void}){
  const {data,status,notify,refresh}=useApp();const [busy,setBusy]=useState(false);
  const autoEnabled=data.settings.autoRecord&&status.autoRecordPaused!==true;
  const running=status.state==='recording',waiting=status.state==='starting'||status.state==='stopping';
  const resume=async()=>{setBusy(true);try{await extensionMessage('UCHI_RESUME');await refresh();}catch(e){notify((e as Error).message,'error');}finally{setBusy(false);}};
  const manualStart=async()=>{setBusy(true);try{await extensionMessage('UCHI_START');}catch(e){notify((e as Error).message,'error');}finally{setBusy(false);}};
  const stop=async()=>{setBusy(true);try{const res=await extensionMessage('UCHI_STOP');await refresh();const current=await import('../core/db').then(db=>db.getData());const completed=current.sessions.find(s=>s.id===(res.sessionId||status.activeSessionId||status.sessionId));if(completed?.scoreReview){onScore(completed);}else if(completed?.score!==undefined){notify(`${fmt(completed.score)}円のスコアと入力を保存しました`);}else{notify('自動記録を一時停止しました');}}catch(e){notify((e as Error).message,'error');}finally{setBusy(false);}};
  const retry=async()=>{setBusy(true);try{await extensionMessage('UCHI_AUTO_REGION');}catch(e){notify((e as Error).message,'error');}finally{setBusy(false);}};
  const locked=status.regionState==='locked',manual=status.regionState==='manual';
  const visibleMessage=status.message&&(!running||!['お題を探しています','お題を待っています','お題を自動検出しました','文字認識を準備しています','手動の範囲で読み取っています'].includes(status.message));
  return <section className={`capture-card ${running?'recording':''}`} data-testid="capture-card">
    <div className="capture-heading"><span><span className={`capture-dot ${running?'on':''}`} aria-hidden="true"/>{running?'記録中':waiting?status.state==='stopping'?'保存中':'準備中':status.state==='error'?'記録を確認':autoEnabled?'自動記録を待機':'自動記録を一時停止中'}</span><span>{running&&status.source==='tab'?'手動':autoEnabled?'自動':'停止中'}</span></div>
    {running?<>
      <div className={`capture-region ${locked?'is-locked':''}`} data-testid="capture-region">
        <span className={`region-symbol ${!locked&&!manual?'is-searching':''}`} aria-hidden="true">{locked?<Check size={16}/>:<ScanLine size={16}/>}</span>
        <div role="status" aria-live="polite"><strong>{!status.ocrReady?'読み取りを準備中':status.scoreState==='reading'?'結果画面を確認中':locked?'お題欄を自動検出':manual?'調整した範囲で記録':status.scoreState==='saved'?'次のプレイを待っています':'お題を探しています'}</strong><span>{status.scoreState==='reading'?'金額を読み取って、自動で保存します':locked?'位置が変わっても、自動で追従':manual?'再検出で自動に戻せます':status.scoreState==='saved'?'次のゲームも、そのまま記録できます':'寿司打でプレイを始めてください'}</span></div>
        <button className="icon-button" aria-label="お題欄を再検出" title="自動で再検出" disabled={busy||!status.ocrReady} onClick={()=>void retry()}><RefreshCw size={15}/></button>
      </div>
      <div className="captured-count"><strong>{status.phraseCount}</strong><span>キーワード</span></div>
      <div className="last-captured">{status.latestPhrase||'最初のキーワードを待っています'}<span>{status.latestPhrase?'最近読み取ったお題':'お題が表示されると、自動で記録します'}</span></div>

      {status.scoreState==='review'?<div className="capture-score capture-score-review"><span>スコアの読み取りを確認</span><button className="text-button" onClick={()=>onScore(data.sessions.find(s=>s.id===status.scoreReviewSessionId))}>確認する<ChevronRight size={14}/></button></div>:status.latestScore&&<div className="capture-score" data-testid="auto-score"><div><span><Check size={13}/>スコアを自動保存</span><strong>{fmt(status.latestScore.score)}<small>円 · 合計</small></strong></div><button className="icon-button" aria-label="自動取得したスコアを確認" onClick={()=>onScore(data.sessions.find(s=>s.id===status.latestScore?.sessionId))}><ChevronRight size={17}/></button></div>}
      <button className="button secondary full" disabled={busy} onClick={()=>void stop()}>{busy?<Spinner/>:<Pause size={14}/>}記録を一時停止</button>
      <details className="capture-advanced"><summary>読み取りが合わないとき</summary><button className="text-button" onClick={onCalibration}><Crop size={14}/>範囲を微調整する</button></details>
    </>:<>
      <div className="capture-idle-visual" aria-hidden="true"><span>き</span><span className="focused-key">ki</span><span>こ</span></div><h2>{autoEnabled?'開くだけで、記録。':'また、自分のペースで。'}</h2><p>{autoEnabled?'寿司打を表示すると、自動ではじまります。':'これまでの記録は、そのまま残っています。'}</p>
      <div className="capture-auto-note"><ScanLine size={14}/><span>お題・入力・スコアを自動で記録</span></div>
      {!autoEnabled?<><button className="button primary full" disabled={busy||waiting} onClick={()=>void resume()}>{busy?<Spinner/>:<Play size={16}/>}自動記録を再開</button><button className="text-button capture-calibrate" onClick={()=>void openGame().catch(e=>notify(e.message,'error'))}>寿司打を開く<ArrowUpRight size={14}/></button></>:<><button className="button secondary full" disabled={busy||waiting} onClick={()=>void openGame().catch(e=>notify(e.message,'error'))}>寿司打を開く<ArrowUpRight size={16}/></button><button className="text-button capture-calibrate" disabled={busy||status.state==='stopping'} onClick={()=>void stop()}><Pause size={13}/>自動記録を一時停止</button></>}
      {status.state==='error'&&<details className="capture-advanced"><summary>自動記録できないとき</summary><button className="text-button" disabled={busy||waiting} onClick={()=>void resume()}><RefreshCw size={14}/>もう一度読み取る</button><p>寿司打のタブで拡張アイコンを押すと、手動の画面共有も使えます。</p><button className="text-button" disabled={busy||waiting} onClick={()=>void manualStart()}>手動で画面を共有</button></details>}
    </>}
    {visibleMessage&&<p className={`capture-message ${status.state==='error'?'inline-error':''}`} role={status.state==='error'?'alert':undefined}>{status.message}</p>}
  </section>;
}

function RecentList({sessions,phrases,onPhrase,onScore,long=false}:{sessions:Session[];phrases:Phrase[];onPhrase:(p:Phrase)=>void;onScore:(s:Session)=>void;long?:boolean}){
  const {status}=useApp();const isLive=(s:Session)=>s.id===(status.activeSessionId||status.sessionId)&&!s.endedAt&&['starting','recording','stopping'].includes(status.state);
  if(isPanel&&phrases.length&&!long)return <div className="recent-list">{[...phrases].sort((a,b)=>b.lastSeenAt-a.lastSeenAt).slice(0,5).map(p=><button className="recent-phrase" key={p.id} onClick={()=>onPhrase(p)}><span className={`recent-mark ${p.verified?'verified':''}`}>{p.verified?<Check size={14}/>:<ScanLine size={14}/>}</span><span><strong>{p.text}</strong><small className="mono">{p.roman}</small></span><ChevronRight size={15}/></button>)}</div>;
  const items=[...sessions].sort((a,b)=>b.startedAt-a.startedAt).slice(0,long?30:4);
  return <div className="recent-list">{items.length?items.map(s=><div key={s.id} className="recent-session"><span className={`session-icon ${s.source==='practice'?'practice':''}`}>{s.source==='practice'?<Keyboard size={17}/>:<CircleDot size={17}/>}</span><div><strong>{s.source==='practice'?'集中トレーニング':'寿司打'}</strong><small>{day(s.startedAt)}<span>·</span>{time(s.startedAt)}{s.source==='practice'&&<span> / {s.phraseCount}語</span>}</small></div>{isLive(s)?<span className="session-done"><span className="live-dot"/>記録中</span>:s.score!==undefined?<button className="session-score" onClick={()=>onScore(s)} aria-label={`${fmt(s.score)}円の記録を編集`}><strong>{fmt(s.score)}<small>円</small></strong><span>合計{s.scoreSource==='ocr'&&' · 自動'}</span></button>:s.source==='practice'?<span className="session-done">{s.endedAt?<><Check size={14}/>完了</>:<>途中まで保存</>}</span>:<button className="text-button" onClick={()=>onScore(s)}>{s.scoreReview?<ScanLine size={13}/>:<Plus size={13}/>} {s.scoreReview?'スコアを確認':'スコア'}</button>}</div>):<div className="quiet-empty"><History size={25}/><p>最初の記録を待っています。</p></div>}</div>;
}
