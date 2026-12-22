// Run with node --test tests/evidence.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
require("../evidence.js");
const review = globalThis.WhaleReview;
const picks = [1, 1.2, 1.4].map(t => ({t, p: .45}));
const starts = [{t: 1, p: .50}];
const group = {start_s: 1, end_s: 1.4, click_times_s: [1, 1.2, 1.4]};
const metadata = {status: "candidate", coda_candidate: true, coda_presence: .84,
  click_score: .89, start_peak: .79, model_score: .92, vessel_flag: false};
const candidate = {clicks: picks, coda_starts: starts, codas: [group], detection_review: metadata};
test("two picks and four starts are zero rhythms, irrespective of a legacy headline", () => {
  const raw = {clicks: [1.77223, 4.775].map(t => ({t,p:.5})), coda_starts: [0.75,2.8,4.25,5.95].map(t => ({t,p:.83})),
    codas: [], replayed_sample: true, interpretation: {headline: "Sperm Whale Social Coda"},
    vessel_check: {status:"vessel_likely"}};
  const data = review.prepare(raw);
  assert.equal(data.coda_starts.length, 4);
  assert.equal(data.codas.length, 0);
  assert.equal(data.interpretation.headline, "Unverified impulses");
  assert.equal(review.vessel(data), "Vessel flagged");
  assert.equal(review.scores(data).click, null);
  assert.equal(review.scores(data).start, null);
  assert.equal(raw.interpretation.headline, "Sperm Whale Social Coda");
});
test("local ONNX requires separate click, start, presence, timing and cluster gates", () => {
  const groups = review.localGroups;
  assert.equal(groups(picks, starts, .5).length, 1);
  assert.equal(groups(picks, starts, .499).length, 0);
  assert.equal(groups(picks, starts, null).length, 0);
  assert.equal(groups(picks.slice(1), starts, 1).length, 0);
  assert.equal(groups(picks, [{t:1,p:.49}], 1).length, 0);
  assert.equal(groups(picks, [{t:.954,p:1}], 1).length, 0);
  assert.equal(groups(picks, [{t:.955,p:1}], 1).length, 1);
  assert.equal(groups(picks, starts.concat(starts), 1).length, 1);
  for (const last of [{t:1.4,p:.44}, {t:1.851,p:1}, {t:1.211,p:1}, {t:1.4,p:1,cluster_id:1}]) {
    assert.equal(groups(picks.slice(0,2).concat(last), starts, 1).length, 0);
  }
});
test("a local rescore cannot inherit a server verdict", () => {
  const local = review.prepare({...candidate, inference_engine:"onnx_browser", max_p_coda_present:.76});
  assert.equal(local.codas.length, 1);
  assert.equal(local.detection_review, undefined);
  assert.equal(review.isCandidate(local), false);
  assert.equal(local.interpretation.headline, "Local rhythm preview");
  assert.equal(review.scores(local).model, null);
});
test("only reviewed, structurally valid groups can become candidates", () => {
  assert.equal(review.prepare(candidate).codas.length, 1);
  assert.equal(review.isCandidate({...candidate, detection_review:null}), false);
  assert.equal(review.isCandidate({...candidate, codas:[]}), false);
  assert.equal(review.isCandidate({...candidate, codas:[{click_times_s:[1, 1.1, 1.91]}]}), false);
  for (const status of ["legacy", "unverified", "vessel_review", "other_band", "no_detection"]) {
    const data = review.prepare({...candidate, detection_review:{...metadata, status}});
    assert.equal(data.codas.length, 0);
    assert.equal(review.isCandidate(data), false);
  }
  const saved = {n_clicks: 3, n_codas: 1, detection_review:metadata};
  assert.equal(review.isCandidate(saved), true);
  assert.equal(review.isCandidate({...saved,n_clicks:2}), false);
  assert.deepEqual(review.scores(saved), {click:.89,presence:.84,start:.79,model:.92});
});
test("legacy mixed confidence cannot inflate coda presence", () => {
  assert.equal(review.scores({max_p_click:.99, max_p_coda:.1, confidence_score:1}).presence, .1);
  assert.equal(review.scores({max_p_coda:1, detection_review:{coda_presence:null}}).presence, null);
});
test("replay identity checks station, exact timestamp, offset and ID", () => {
  const row = {timestamp_utc:"2026-12-21T17:30:24Z", preset:"orcasound_lab_live", offset_s:0};
  const id = "orcasound_lab_live_20261221T173024Z_0";
  assert.equal(review.replayId(row), id);
  const replay = {...row, sample_id:id, replayed_sample:true, audio_wav_b64:"audio", utc_timestamp:row.timestamp_utc};
  assert.equal(review.matchesReplay(row, replay), true);
  for (const changed of [{sample_id:"different"}, {preset:"other"}, {utc_timestamp:"2026-12-21T17:30:25Z"},
    {offset_s:6}, {audio_wav_b64:null}, {replayed_sample:false}]) {
    assert.equal(review.matchesReplay(row, {...replay,...changed}), false);
  }
  assert.equal(review.replayId({...row,id:"det_seed_1"}), null);
});

test("accepted aligned triplets survive short adjacent echoes and exact 12 and 650 ms gaps", () => {
  const group = {click_times_s:[.995,1,1.012,1.662,1.665], accepted_starts_s:[1]};
  assert.ok(review.isCandidate({...candidate,codas:[group]}));
  assert.ok(!review.isCandidate({...candidate,codas:[{...group,accepted_starts_s:[.995]}]}));
  assert.ok(!review.isCandidate({...candidate,codas:[{...group,accepted_starts_s:[]}]}));
  const blocked = {...candidate,detection_review:{...metadata,status:"vessel_review",vessel_flag:true}};
  assert.match(review.prepare(blocked).interpretation.headline, /withheld/);
});

test("only strong saved candidates can lead the page", () => {
  const row = {...candidate, sample_id:"station_abc_0",preset:"station", max_p_coda:1};
  assert.ok(review.featured(row));
  for(const value of [null,0.89999,NaN,1.1]) {
    assert.ok(!review.featured({...row,detection_review:{...metadata,model_score:value}}));
  }
  assert.ok(!review.featured(row,.95));
  assert.ok(!review.featured({...row,human_label:"false_positive"}));
  assert.ok(!review.featured({...row,is_vessel:true}));
  assert.ok(!review.featured({...row,sample_id:null}));
  assert.ok(!review.featured({...row,codas:[]}));
  assert.ok(!review.featured({...row,detection_review:{...metadata,vessel_flag:true}}));
});

function callClip(species="blue", value=.948, limit=.93) {
  const name = species.charAt(0).toUpperCase()+species.slice(1)+" whale";
  return {preset:"mast",sample_id:"mast_012",clicks:[],codas:[],n_codas:0,n_clicks:0,
    detection_review:{status:"legacy",coda_candidate:false},
    whale_calls:{version:"calls-1",scores:{[species]:value},thresholds:{[species]:limit},
      calibrated:false,review_only:[],verification:{[species]:{passed:true,vote:.75}},candidates:[
        {kind:"call",species,name,score:value,threshold:limit,version:"calls-1"}
      ]}};
}
test("named call candidates do not require clicks or manufacture codas", () => {
  for (const key of ["blue","fin","right","humpback"]) {
    const clip = review.prepare(callClip(key));
    assert.equal(review.featured(clip),true);
    assert.equal(review.isCandidate(clip),false);
    assert.deepEqual(clip.codas,[]);
    assert.equal(review.detection(clip).species,key);
    assert.match(clip.interpretation.headline,new RegExp(key+" whale call candidate","i"));
    assert.equal(clip.interpretation.confidence_label,"Species unverified");
    assert.equal(review.scores(clip).model,null);
    assert.equal(review.featured(clip,.95),false);
  }
});
test("call cutoffs, abstention, veto, model version and score evidence fail closed", () => {
  const ok=callClip("fin",.90,.90);
  assert.ok(review.featured(ok));
  assert.ok(!review.featured(callClip("unknown")));
  for (const [value,limit] of [[.899,.90],[.95,.951],[.96,.89],[1.01,.90],[NaN,.91],[.96,null]]) {
    assert.ok(!review.featured(callClip("fin",value,limit)));
  }
  for (const bad of [{human_label:"false_positive"},{human_label:"vessel"},{is_vessel:true},
    {vessel_status:"vessel_likely"},{detection_review:{status:"vessel_review"}},
    {inference_engine:"onnx_browser"},{vessel_check:{status:"vessel_possible"}}]) {
    assert.ok(!review.featured({...ok,...bad}));
  }
  for (const bad of [{version:"calls-0"},{review_only:["fin"]},{abstention:"insufficient_signal"},
    {scores:{fin:.97}},{thresholds:{fin:.91}},{candidates:[]},{scores:{}},{thresholds:{}}]) {
    assert.ok(!review.featured({...ok,whale_calls:{...ok.whale_calls,...bad}}));
  }
  for (const bad of [{kind:"coda"},{version:"calls-2"},{species:"blue"},{name:"Blue whale"}]) {
    const clip=callClip("fin");
    Object.assign(clip.whale_calls.candidates[0],bad);
    assert.ok(!review.featured(clip));
  }
  ok.whale_calls.review_only=["fin"];
  assert.match(review.callNotes(ok)[0],/Fin whale .*review only/);
  const local=review.prepare({...ok,inference_engine:"onnx_browser"});
  assert.equal(local.whale_calls,undefined);
  assert.deepEqual(review.callNotes(local),[]);
});
function shapeClip(more={}, preset="ooi_slope_live") {
  return {...callClip("fin",.2,.95), preset, whale_calls:{...callClip("fin",.2,.95).whale_calls, candidates:[],
    blue_shape:{version:"blue-shape-1",score:3.42,reversed_score:.6,start_s:7}, ...more}};
}
test("a Pacific blue whale found by call shape leads, and every weak or altered form is refused", () => {
  const ok=review.prepare(shapeClip());
  assert.equal(review.detection(ok).species,"blue");
  assert.ok(review.featured(ok));
  assert.match(ok.interpretation.summary,/3\.4 meets the 2\.0/);
  assert.ok(review.sameDetection(shapeClip(),shapeClip()));
  for (const s of [{score:1.99},{reversed_score:3.5},{version:"blue-shape-2"},{score:null},{reversed_score:undefined}]) {
    assert.equal(review.detection(shapeClip({blue_shape:{version:"blue-shape-1",score:3.42,reversed_score:.6,...s}})),null);
  }
  assert.equal(review.detection(shapeClip({abstention:"quiet"})),null);
  assert.equal(review.detection({...shapeClip(),human_label:"false_positive"}),null);
  assert.equal(review.detection({...shapeClip(),sonar:{blocked:["blue"]}}),null);
});
test("the server's smaller vote minimum is honoured, and Pacific network blues stay review only", () => {
  const hump=callClip("humpback",.95,.90); hump.whale_calls.verification.humpback.vote=.25;
  assert.equal(review.detection(hump),null);
  hump.whale_calls.secondary_min={humpback:.2};
  assert.equal(review.detection(hump).species,"humpback");
  const blue={...callClip("blue",.995,.99),preset:"ooi_axial_live"};
  assert.equal(review.detection(blue),null);
});
test("the strongest eligible call leads, then coda review supplies the fallback", () => {
  const row={...callClip("fin",.94),...candidate};
  const blue=callClip("blue",.97).whale_calls;
  row.whale_calls.candidates.push(blue.candidates[0]);
  row.whale_calls.scores.blue=.97;
  row.whale_calls.verification.blue=blue.verification.blue;
  row.whale_calls.thresholds.blue=.93;
  assert.equal(review.detection(row).species,"blue");
  assert.equal(review.detection({...row,detection_review:{...metadata,model_score:.98}}).species,"blue");
  row.whale_calls.review_only=["blue"];
  assert.equal(review.detection(row).species,"fin");
  row.whale_calls.review_only.push("fin");
  assert.equal(review.detection(row).kind,"coda");
  assert.ok(review.featured(row));
});
test("replay checks named species, exact score, threshold and original date", () => {
  const entry={...callClip(),recording_utc:"2022-04-04T01:05:10Z"};
  assert.ok(review.sameDetection(entry,callClip()));
  for (const other of [callClip("right"),callClip("blue",.949),callClip("blue",.948,.91),candidate]) {
    assert.ok(!review.sameDetection(entry,other));
  }
  const replay={...entry,replayed_sample:true,audio_wav_b64:"x"};
  assert.ok(review.matchesReplay(entry,replay));
  assert.equal(review.recordingUtc(replay),"2022-04-04 01:05:10 UTC");
  assert.ok(!review.matchesReplay(entry,{...replay,recording_utc:"2022-04-04T01:05:11Z"}));
});

test("a second vote, station policy and all reviewer exclusions apply before playback", () => {
  for (const [species,min] of [["fin",.65],["blue",.5],["humpback",.5],["right",.5]]) {
    const row = callClip(species);
    const check = row.whale_calls.verification[species];
    check.vote = min;
    assert.ok(review.featured(row));
    assert.ok(!review.featured({...row,secondary_min:{[species]:min+.1}}));
    for (const changes of [{passed:false},{vote:min-.001},{vote:"1"},{vote:null},{vote:1.1}]) {
      const bad = structuredClone(row);
      Object.assign(bad.whale_calls.verification[species],changes);
      assert.ok(!review.featured(bad));
    }
    const other = callClip(species);
    assert.ok(!review.sameDetection(row,other));
    delete row.whale_calls.verification;
    assert.ok(!review.featured(row));
  }
  for (const preset of ["mbari_2022_whales","ooi_slope_live","orcasound_lab_live"]) {
    assert.ok(!review.featured({...callClip("right"),preset}));
  }
  for (const changes of [{duplicate_excluded:true},{acoustic_vessel_prob:.45},
     {vessel_check:{auto_labeled_vessel:true}},{human_label:"false_positive"}]) {
    const row = {...callClip(),...candidate,...changes};
    assert.ok(!review.featured(row));
    assert.equal(review.detection(row),null);
    assert.deepEqual(review.prepare(row).codas,[]);
  }
});

function humpbackClip(changes={}) {
  const row = callClip("humpback",.03,.995);
  Object.assign(row.whale_calls, {
    candidates:[], verification:{}, humpback_enabled:true,
    humpback_extension:{version:"humpback-1",eligible:true,review:true,vote:.5,
      guard_min:.631414,guard_score:.631414,
      score:.95,threshold:.95,review_threshold:.65,offset_s:0,...changes}
  });
  return row;
}
test("the dedicated humpback detector can lead a zero-click recording and leaves primary evidence intact", () => {
  const row=humpbackClip();
  const clean=structuredClone(row);
  assert.deepEqual(review.detection(row), {kind:"call",species:"humpback",name:"Humpback whale",
    version:"humpback-1",score:.95,threshold:.95});
  assert.ok(review.featured(row));
  const replay=review.prepare(row);
  assert.equal(replay.interpretation.headline,"Humpback whale call candidate");
  assert.match(replay.interpretation.summary,/0[.]950/);
  assert.ok(review.callNotes(replay).some(line=>line.includes("Humpback detector 0.950 · cutoff 0.950 · verifier 0.500 · noise filter 0.631")));
  assert.deepEqual(row,clean);
  assert.ok(review.sameDetection(row,replay));
  assert.ok(!review.sameDetection(row,humpbackClip({vote:.51})));
  assert.ok(!review.sameDetection(row,humpbackClip({offset_s:3})));
  assert.ok(!review.sameDetection(row,callClip("humpback",.95,.95)));
});
test("the dedicated humpback noise filter must pass and match the replay exactly", () => {
  for (const change of [{guard_min:undefined},{guard_min:"0.631414"},{guard_min:.631413},
    {guard_min:.631415,guard_score:1},{guard_score:undefined},{guard_score:null},
    {guard_score:"0.9"},{guard_score:NaN},{guard_score:.631413},{guard_score:1.000001}]) {
    const row=humpbackClip(change);
    assert.equal(review.detection(row),null);
    assert.equal(review.callNotes(row).at(-1),"Humpback detector 0.950 · review only");
  }
  assert.ok(review.featured(humpbackClip({guard_score:1})));
  assert.ok(!review.sameDetection(humpbackClip(),humpbackClip({guard_score:.631415})));
});
test("dedicated humpback review alone never promotes a clip", () => {
  for (const change of [{eligible:false},{eligible:1},{score:.94999},{score:.65},{vote:.49},
    {vote:"0.99"},{vote:NaN},{threshold:.94},{threshold:.96},{vote:1.1},{score:1.1},
    {score:"0.95"},{score:null},{version:"unknown"},{review:false},{review:1}]) {
    assert.equal(review.detection(humpbackClip(change)),null);
  }
  const weak=humpbackClip({score:.8,eligible:false});
  assert.match(review.callNotes(weak).at(-1),/Humpback detector 0[.]800 · review only/);
  assert.doesNotMatch(review.callNotes(humpbackClip({review:false})).join(" "),/Humpback detector/);
  for (const change of [{humpback_enabled:false},{humpback_enabled:"true"},
    {abstention:"too_short"},{review_only:["humpback"]}]) {
    const row=humpbackClip();
    Object.assign(row.whale_calls,change);
    assert.equal(review.detection(row),null);
    assert.match(review.callNotes(row).at(-1),/review only/);
  }
  for (const change of [{duplicate_excluded:true},{human_label:"false_positive"},
    {is_vessel:true},{inference_engine:"onnx_browser"}]) {
    assert.equal(review.detection({...humpbackClip(),...change}),null);
  }
});
test("primary call then dedicated humpback then coda determine replay priority", () => {
  const row = {...callClip("fin",.97,.95), ...candidate};
  row.whale_calls.humpback_extension=humpbackClip({score:.999}).whale_calls.humpback_extension;
  row.whale_calls.humpback_enabled=true;
  assert.equal(review.detection(row).species,"fin");
  row.whale_calls.humpback_extension.guard_score=.3;
  assert.equal(review.detection(row).species,"fin");
  row.whale_calls.verification.fin.passed=false;
  assert.equal(review.detection(row).kind,"coda");
  row.whale_calls.humpback_extension.guard_score=.8;
  assert.equal(review.detection(row).version,"humpback-1");
  row.whale_calls.humpback_extension.eligible=false;
  assert.equal(review.detection(row).kind,"coda");
});

const pings = {version:"sonar-1",status:"flagged",score:.967,
  band_hz:[15500,22000],repetitions:5,period_s:1.225,span_s:4.9,blocked:[]};

test("ping vetoes affect only listed calls, including the extra humpback detector", () => {
  for (const clip of [callClip("blue"),callClip("fin"),callClip("right"),callClip("humpback"),humpbackClip()]) {
    const key=review.detection(clip).species;
    const blocked={...clip,sonar:{...pings,blocked:[key]}};
    assert.equal(review.detection(blocked),null);
    assert.ok(!review.featured(blocked));
    assert.ok(!review.sameDetection(clip,blocked));
    assert.match(review.prepare(blocked).interpretation.headline,/withheld/);
    assert.ok(review.featured({...clip,sonar:{...pings,blocked:["coda"]}}));
    assert.ok(review.featured({...clip,sonar:pings}));
  }
});
test("a blocked coda cannot reappear through the library or a replay", () => {
  const mixed={...callClip("fin"),...candidate,sonar:{...pings,blocked:["coda"]}};
  assert.equal(review.detection(mixed).species,"fin");
  assert.equal(review.prepare(mixed).codas.length,0);
  assert.ok(!review.isCandidate({...mixed,codas:undefined,n_codas:1,n_clicks:3}));
  const callBlocked={...pings,blocked:["fin"]};
  assert.equal(review.detection({...mixed,sonar:callBlocked}).kind,"coda");
  assert.equal(review.detection({...mixed,sonar:review.mergeSonar(callBlocked,mixed.sonar)}),null);
  assert.deepEqual(callBlocked.blocked,["fin"]);
  assert.deepEqual(review.mergeSonar(undefined,mixed.sonar),mixed.sonar);
  assert.deepEqual(review.mergeSonar({status:"none",blocked:[]},mixed.sonar),mixed.sonar);
  assert.equal(review.prepare({...mixed,inference_engine:"onnx_browser"}).sonar,undefined);
});
test("sonar-like interference scores are distinct from missing or invalid screens", () => {
  assert.match(review.sonar({sonar:pings}).detail,/0\.967 .*15500–22000 Hz .*1\.225 s/);
  const extended={...pings,peak_hz:17700,waveform_match:.98,context_windows:3,span_s:125};
  assert.match(review.sonar({sonar:extended}).detail,/Peak 17700 Hz .*Waveform match 0\.980 .*3 windows .*125 s/);
  assert.match(review.sonar({sonar:{...pings,status:"possible"}}).summary,/Possible pings/);
  assert.match(review.sonar({sonar:{...pings,status:"none",score:0}}).summary,/No ping flag .*0\.000/);
  for(const sonar of [null,undefined,{...pings,status:"unavailable"},{...pings,version:"v0"}]){
    const result=review.sonar({sonar});
    assert.equal(result.alert,false);
    assert.equal(result.compact,"Sonar check unavailable");
  }
  assert.doesNotMatch(review.sonar({sonar:{...pings,score:1.1,period_s:-1}}).detail,/score|Interval/);
});

require("../replay_focus.js");
const focus = globalThis.ReplayFocus;
test("coda jump uses the first accepted triplet, including a zero start", () => {
  const clip = {duration_s:6, codas:[
    {click_times_s:[3,3.1,3.2]},
    {click_times_s:[.1,1,1.2,1.4], accepted_starts_s:[1]},
    {click_times_s:[.25,.5,.7], multi_whale_overlap:true}
  ]};
  assert.equal(review.firstCodaStart(clip),1);
  clip.codas.push({click_times_s:[0,.14,.3]});
  assert.equal(review.firstCodaStart(clip),0);
  assert.equal(review.firstCodaStart({duration_s:1,codas:[group]}),null);
});
test("acoustic cue window follows the reviewed call offset and rejects a different window", () => {
  const a = {...callClip(), duration_s:12, offset_s:90};
  const b = structuredClone(a);
  const hit = review.detection(a);
  assert.equal(focus.windowStart(a,hit),null);
  a.whale_calls.verification.blue.offset_s = 3;
  b.whale_calls.verification.blue.offset_s = 6;
  assert.equal(focus.windowStart(a,hit),3);
  assert.equal(review.sameDetection(a,b),false);
  b.whale_calls.verification.blue.offset_s = 7;
  assert.equal(focus.windowStart(b,hit),null);
  b.whale_calls.humpback_extension = {offset_s:6};
  assert.equal(focus.windowStart(b,{version:"humpback-1"}),6);
});
test("fast track sample rate and duration must match the physical clock", () => {
  const audio = require("../boot_s09.json").infrasound.audio_10x_wav_b64;
  assert.equal(focus.lowSamples(audio,6).length,2400);
  assert.equal(focus.lowSamples(audio,5),null);
  assert.equal(focus.lowSamples(audio.substring(0,6000),6),null);
  assert.equal(focus.lowSamples("bad",6),null);
  const changed = Buffer.from(audio,"base64");
  changed.writeUInt32LE(8000,24);
  assert.equal(focus.lowSamples(changed.toString("base64"),6),null);
});
