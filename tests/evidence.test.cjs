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
