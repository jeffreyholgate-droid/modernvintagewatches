#!/usr/bin/env node
// Node 24. One due-only pass against the protected preview. No local state,
// browser, application build, database credentials or package install needed.
import { pathToFileURL } from 'node:url';

const origin = 'https://mvw-studio-preview.vercel.app';
const login = origin + '/api/auth/login';
const queue = origin + '/api/jobs/ingest?channel=retail';
const interval = 12 * 60 * 60 * 1000;
const allowed = new Set([
  'manual','approved','watch-source','jura','hinds','beaverbrooks','chisholm','goldsmiths','wos',
  'mappin','ernest-jones','h-samuel','fraser-hart','cw-sellors','rox','laings','dmr','berrys',
  'bucherer','boodles','th-baker','john-lewis','jewel-hut','watcho','watchshop','chapelle',
  'francis-gaye','banks-lyon','baker-brothers','first-class','watchnation','gatward','hugh-rice',
]);

const help = [
  'MVW retail maintenance · protected preview only · Node 24',
  '  node scripts/retail-worker.mjs           Check due connected sources once',
  '  node scripts/retail-worker.mjs --status  Read the queue without scanning',
  '  node scripts/retail-worker.mjs --help    Print this help without signing in',
  'Environment required: MVW_PREVIEW_USER (preview admin password) and',
  'MVW_PREVIEW_PASS (Vercel protection bypass). Never pass secrets as arguments.',
  'The worker emits one JSON report. Exit 0 means the run succeeded, including',
  'partial coverage. Check status and selection counts for manual review.',
  'Exit 1 means a failed check. Exit 2 means an invalid command or configuration.',
  'See docs/retail-worker.md for scheduler setup.',
].join('\n');

// Never log server text, exception messages, raw queue data or retailer links.
class Failure extends Error {}
function fail(code) { throw new Failure(code); }
const reason = e => e instanceof Failure ? e.message : 'invalid_response';

async function jsonResponse(response, url) {
  if (response.redirected || (response.url && response.url !== url)) fail('unexpected_target');
  if (response.status === 401 || response.status === 403) fail('access_denied');
  if (response.status === 429) fail('rate_limited');
  if (response.status === 409) fail('concurrent_change');
  if (response.status >= 500 && response.status <= 599) fail('server_error');
  if (response.status !== 200 || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? ''))
    fail('invalid_response');
  const max = url === login ? 16384 : 5_000_000;
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > max) fail('response_too_large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function validate(snapshot) {
  // The API only returns newPreview for the explicitly enabled preview shop.
  // This check is repeated after every scan before allowing another mutation.
  const preview = snapshot?.newPreview;
  if (!preview || typeof preview.revision !== 'string' || !preview.revision ||
      !Array.isArray(preview.selections) || !Array.isArray(snapshot.offers) || !Array.isArray(snapshot.sources))
    fail('preview_required');
  const ids = new Set();
  for (const source of snapshot.sources) {
    if (!allowed.has(source?.id) || ids.has(source.id) || !['feed','scan','import'].includes(source.mode))
      fail('unexpected_source');
    ids.add(source.id);
  }
  if (!ids.size || !preview.selections.every(s => typeof s?.offerId === 'string' && typeof s.shown === 'boolean'))
    fail('invalid_response');
  return snapshot;
}

function due(source, now) {
  const checked = Date.parse(source.checkedAt);
  return !Number.isFinite(checked) || now - checked >= interval;
}

function selectionSummary(snapshot, before, end) {
  const selected = snapshot.newPreview.selections;
  const shown = new Set(selected.filter(s=>s.shown).map(s=>s.offerId));
  const offers = new Map(snapshot.offers.map(o=>[o.id,o]));
  const hidden = selected.filter(s=>!s.shown);
  const unavailable = hidden.filter(s=>!offers.has(s.offerId)).length;
  const stale = hidden.filter(s=>offers.get(s.offerId)?.stale).length;
  const expiryTimes = selected.filter(s=>s.shown)
    .map(s=>Date.parse(offers.get(s.offerId)?.checkedAt)+24*60*60_000).filter(Number.isFinite);
  const expiringSoon=expiryTimes.filter(time=>time<=end+2*60*60_000).length;
  return {
    firstExpiryAt:expiryTimes.length?new Date(Math.min(...expiryTimes)).toISOString():null,
    expiringWithinTwoHours:expiringSoon,
    selected:selected.length, shown:shown.size, hidden:hidden.length, unavailable, stale,
    reviewApproval:hidden.length-unavailable-stale,
    noLongerShown:[...before].filter(id=>!shown.has(id)).length,
    newlyShown:[...shown].filter(id=>!before.has(id)).length,
  };
}

function sourceSummary(s, now) {
  const time = Date.parse(s.checkedAt);
  const summary = {
    id:s.id, mode:s.mode, due:due(s, now),
    checkedAt:Number.isFinite(time) ? new Date(time).toISOString() : null,
    checked:Number.isSafeInteger(s.checked) ? s.checked : null,
    accepted:Number.isSafeInteger(s.accepted) ? s.accepted : null,
    coverage:!Number.isFinite(time) ? 'unchecked' : s.complete===true && !s.issue ? 'complete' : 'partial',
  };
  // Only release the known numeric fields, even if a provider includes a URL
  // or credential in a diagnostic message.
  const counts = s.id==='manual' && /^(\d+) unconfirmed · (\d+) pending · (\d+) manual only\./.exec(s.issue);
  if (counts) Object.assign(summary, {unconfirmed:+counts[1],pending:+counts[2],manualOnly:+counts[3]});
  return summary;
}

export async function runRetailWorker({env,request,now=Date.now,statusOnly=false}) {
  const password=env.MVW_PREVIEW_USER, bypass=env.MVW_PREVIEW_PASS;
  if (typeof password!=='string' || !password.trim() || typeof bypass!=='string' ||
      !/^[\x21-\x7e]+$/.test(bypass) || env.NODE_TLS_REJECT_UNAUTHORIZED==='0')
    return {status:'error',error:'configuration'};
  const results=[];
  const started = now();
  const deadline = started + 15 * 60_000;
  async function call(url,token,body) {
    const remaining = deadline-now();
    if (remaining <= 0) fail('deadline');
    const signal = AbortSignal.timeout(Math.min(body?.action==='scan'?70_000:20_000,remaining));
    const headers = {'x-vercel-protection-bypass':bypass,accept:'application/json'};
    if (token) headers.authorization='Bearer '+token;
    if (body) headers['content-type']='application/json';
    try {
      const response = await request(url,{
        method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,
        redirect:'error',credentials:'omit',cache:'no-store',signal,
      });
      return await jsonResponse(response,url);
    } catch(e) {
      if (e instanceof Failure) throw e;
      fail(signal.aborted?'timeout':e instanceof SyntaxError?'invalid_response':'request_failed');
    }
  }
  try {
    const signedIn=await call(login,null,{password});
    const token=signedIn?.token;
    if (typeof token!=='string' || !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(token))
      fail('invalid_login');
    const read=async body=>validate(await call(queue,token,body));
    let current=await read();
    const before=new Set(current.newPreview.selections.filter(s=>s.shown).map(s=>s.offerId));
    const connected=s=>s.mode==='scan'||s.mode==='feed';
    const pending=current.sources.filter(s=>connected(s)&&due(s,started))
      .map(s=>s.id).sort((a,b)=>Number(b==='manual')-Number(a==='manual'));
    if(!statusOnly){
      for(const id of pending){
        const source=current.sources.find(s=>s.id===id);
        if(!source || !connected(source) || !due(source,now())) continue;
        try {
          current=await read({action:'scan',source:id,automatic:true});
          const fresh=current.sources.find(s=>s.id===id);
          if(!fresh||!connected(fresh)||due(fresh,now())) fail('not_confirmed');
          results.push({id,outcome:current.summary?'checked':'already_checked'});
        } catch(e) {
          const error=reason(e);
          results.push({id,outcome:'failed',error});
          // Never blindly retry a request that might have already committed.
          if(!['server_error','timeout','request_failed','concurrent_change','not_confirmed'].includes(error)) throw e;
        }
      }
      if(results.length) current=await read();
    }
    const end=now();
    const sources=current.sources.filter(connected).map(s=>sourceSummary(s,end));
    const selections=selectionSummary(current,before,end);
    const failed = results.some(r=>r.outcome==='failed');
    const review = !sources.length || selections.hidden>0 || selections.expiringWithinTwoHours>0 || sources.some(s=>s.coverage!=='complete'||s.due);
    return {status:failed?'error':review?'review':'ok',statusOnly,
      finishedAt:new Date(end).toISOString(),dueAtStart:pending.length,
      manualSources:current.sources.length-sources.length,results,selections,sources};
  } catch(e) {
    return {status:'error',error:reason(e),results};
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2);
  if(args.length===1 && ['--help','-h'].includes(args[0])) console.log(help);
  else if(args.length && (args.length!==1 || args[0]!=='--status')){
    console.error('Unknown option. Use --help for usage.');
    process.exitCode=2;
  } else {
    const report=await runRetailWorker({env:process.env,request:fetch,statusOnly:args.length===1});
    console.log(JSON.stringify(report));
    process.exitCode=report.error==='configuration'?2:report.status==='error'?1:0;
  }
}
