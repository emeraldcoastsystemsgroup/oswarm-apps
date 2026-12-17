#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const Detector=require('../ui/anomaly-detector.js');
const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'datasets.json'),'utf8')),nab=(manifest.datasets||[]).find(d=>d.id==='nab')||manifest;
const cache=path.join(process.env.HOME,'.cache/triagenorth/datasets/nab',nab.revision||'');
const csv=file=>fs.readFileSync(file,'utf8').trim().split('\n').slice(1).map(l=>{const [t,v]=l.split(',');return {observedAt:t.replace(' ','T')+'Z',value:Number(v)};});
const labels=JSON.parse(fs.readFileSync(path.join(cache,'labels/combined_windows.json'),'utf8'));
const SERIES=['realKnownCause/cpu_utilization_asg_misconfiguration.csv','realKnownCause/ec2_request_latency_system_failure.csv','artificialNoAnomaly/art_daily_small_noise.csv','artificialNoAnomaly/art_flatline.csv'];
const BASES={'robust-zscore':{detector:'robust-zscore',warmupSamples:288,windowSamples:288,resolveSamples:3},'seasonal-profile':{detector:'seasonal-profile',warmupSamples:864,bucketSeconds:1800,bucketSamples:14,resolveSamples:3}};
const APRIORI={'robust-zscore':Detector.configuration({...BASES['robust-zscore'],threshold:8,persistence:1}),'seasonal-profile':Detector.configuration({...BASES['seasonal-profile'],threshold:8,persistence:1})};
const GRID={threshold:[6,8,10,12,16],persistence:[1,2,3]};
const lookback=base=>base.windowSamples||base.warmupSamples;
const partitions=(rows,gap)=>{const cut=Math.floor(rows.length*0.3);return {calibration:rows.slice(0,cut),evaluation:rows.slice(cut+gap)};};
const windowsFor=series=>(labels[series]||[]).map(([a,b])=>[Date.parse(a.replace(' ','T')+'Z'),Date.parse(b.replace(' ','T')+'Z')]);
function run(rows,config){const state=Detector.createState(config),alerts=[],started=process.hrtime.bigint();let warm=null,cold=0,late=0;for(const p of rows){const r=Detector.observe(config,state,p,Date.parse(p.observedAt));if(r.readiness==='cold')cold++;if(r.readiness==='late')late++;if(r.readiness==='ready'&&warm===null)warm=p.observedAt;if(r.emit==='firing')alerts.push({at:p.observedAt,score:Number(r.score.toFixed(2)),confidence:Number(r.confidence.toFixed(2))});}return {alerts,cold,late,warm,runtimeMs:Number((Number(process.hrtime.bigint()-started)/1e6).toFixed(1))};}
const days=rows=>(Date.parse(rows.at(-1).observedAt)-Date.parse(rows[0].observedAt))/86400000;
function calibrate(base){const candidates=[];for(const threshold of GRID.threshold)for(const persistence of GRID.persistence){const config=Detector.configuration({...base,threshold,persistence});let rate=0;for(const s of SERIES){const part=partitions(csv(path.join(cache,'data',s)),lookback(base)).calibration;rate+=run(part,config).alerts.length/Math.max(days(part),1e-9);}candidates.push({threshold,persistence,calibrationAlertsPerDaySum:Number(rate.toFixed(3))});}
 candidates.sort((a,b)=>a.calibrationAlertsPerDaySum-b.calibrationAlertsPerDaySum||a.threshold-b.threshold||a.persistence-b.persistence);return {chosen:candidates[0],candidates};}
function evaluate(series,config,partition){
 const all=csv(path.join(cache,'data',series)),rows=partition==='evaluation'?partitions(all,lookback(config)).evaluation:all,windows=windowsFor(series).filter(([,b])=>b>=Date.parse(rows[0].observedAt)),r=run(rows,config);
 const windowResults=windows.map(([a,b])=>{const hits=r.alerts.filter(x=>Date.parse(x.at)>=a&&Date.parse(x.at)<=b);return {window:[new Date(a).toISOString(),new Date(b).toISOString()],detected:hits.length>0,firstDetectionMinutes:hits.length?Math.round((Date.parse(hits[0].at)-a)/60000):null,alertsInWindow:hits.length};});
 const outside=r.alerts.filter(x=>!windows.some(([a,b])=>Date.parse(x.at)>=a&&Date.parse(x.at)<=b)),d=days(rows);
 return {series,partition,rows:rows.length,observedDays:Number(d.toFixed(2)),labeledWindows:windows.length,windowsDetected:windowResults.filter(w=>w.detected).length,windowsMissed:windowResults.filter(w=>!w.detected).length,windows:windowResults,alertsOutsideWindows:outside.length,alertsOutsideWindowsPerDay:Number((outside.length/Math.max(d,1e-9)).toFixed(3)),warmUpSamples:r.cold,readyFrom:r.warm,lateSamples:r.late,runtimeMs:r.runtimeMs,firstOutsideAlerts:outside.slice(0,5)};
}
const receipt={kind:'nab-pilot-anomaly-evaluation',evaluatedAt:new Date().toISOString(),dataset:{id:'nab',revision:nab.revision||null,cache:cache.replace(process.env.HOME,'~')},notOfficialNab:true,
 method:'Each sample is scored against the baseline learned from earlier samples only; labels are read only to score afterwards. apriori: parameters fixed before the run, whole series. calibrated: threshold/persistence chosen on the first 30% of every series by the smallest summed alerts per day (labels unread), then evaluated on the remainder after a one-lookback gap. An alert is the first sample of an anomalous run (candidate firing).',
 apriori:Object.fromEntries(Object.entries(APRIORI).map(([n,c])=>[n,{parameters:c,results:SERIES.map(s=>evaluate(s,c,'all'))}])),calibrated:{},grid:GRID};
for(const [name,base] of Object.entries(BASES)){const c=calibrate(base),config=Detector.configuration({...base,threshold:c.chosen.threshold,persistence:c.chosen.persistence});receipt.calibrated[name]={parameters:config,calibration:{method:'first 30% of each series, gap of one lookback, labels unread; objective: smallest summed alerts per day; ties prefer the lower threshold then lower persistence',chosen:c.chosen,candidates:c.candidates.slice(0,6)},results:SERIES.map(s=>evaluate(s,config,'evaluation'))};}
receipt.detectorSha256=createHash('sha256').update(fs.readFileSync(path.join(__dirname,'../ui/anomaly-detector.js'))).digest('hex');
const out=process.argv[2]||path.join(__dirname,'../deploy/evidence/anomaly-nab.json');fs.writeFileSync(out,JSON.stringify(receipt,null,2)+'\n');
for(const [label,rows] of [...Object.entries(receipt.apriori).map(([n,x])=>['apriori '+n,x.results]),...Object.entries(receipt.calibrated).map(([n,x])=>['calibrated '+n+' t='+x.parameters.threshold+' p='+x.parameters.persistence,x.results])])for(const r of rows)console.log(label.padEnd(42),r.series.replace(/^.*\//,'').padEnd(46),'windows',r.windowsDetected+'/'+r.labeledWindows,'lead',r.windows.map(w=>w.firstDetectionMinutes).join(','),'outside/day',r.alertsOutsideWindowsPerDay,'warm',r.warmUpSamples,'ms',r.runtimeMs);
