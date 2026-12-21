// With Playwright installed and python3 -m http.server 38492 --bind 127.0.0.1
// running in the app directory, run node tests/browser.cjs. No live API calls.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const sample = require(process.env.EVIDENCE_CLIP || "../boot_s09.json");
const preset = "orcasound_lab_live", utc = "2026-12-21T17:30:24Z";
const sampleId = preset + "_20261221T173024Z_0";
const fakeLegacy = {
  ...sample, preset, mode: "LIVE", is_live:true, n_channels: 1, is_3d:false, array_geometry:null,
  localization_mode:"omnidirectional", station_name:"Orcasound Lab", offset_s:0, utc_timestamp:utc,
  max_p_coda_present:.15, clicks:[{t:1.772,p:.5},{t:4.775,p:.5}], codas:[],
  coda_starts:[.75,2.8,4.25,5.95].map(t=>({t,p:.82})), detection_review:null,
  sample_id:sampleId, dataset_sample_id:sampleId, replayed_sample:true, click_threshold:.45, coda_threshold:.20,
  interpretation:{headline:"Sperm Whale Social Coda"}, vessel_check:{status:"vessel_likely"}
};
const row = {id:"example", preset, is_live:true, timestamp_utc:utc, n_clicks:2, n_codas:4, offset_s:0,
  headline:"Sperm Whale Social Coda", confidence_score:.97, max_p_click:.93, max_p_coda:.15};
const review = {status:"candidate", coda_candidate:true, click_score:.8, coda_presence:.77, start_peak:.68, model_score:.91};
const qualified = {...row, sample_id:sampleId, n_clicks:3, n_codas:1, detection_review:review};
const times = [1.772,1.973,2.212];
const candidate = {...fakeLegacy, vessel_check:{status:"clear"}, is_vessel:false, clicks:times.map(t=>({t,p:.8})), detection_review:review,
  codas:[{start_s:times[0],end_s:times[2],click_times_s:times,n_clicks:3,icis_ms:[201,239]}]};
(async () => {
  const browser = await chromium.launch({headless:true, args:["--disable-webgl"], executablePath:process.env.CHROME_PATH || undefined});
  const errors = [];
  try {
    const page = await browser.newPage({viewport:{width:1350,height:872}});
    page.setDefaultTimeout(15000);
    page.on("pageerror", e=>{errors.push(e.message);console.warn(e.stack?.slice(0,400))});
    let latest=row, replay=process.env.EVIDENCE_CLIP ? sample : fakeLegacy, replayCount=0;
    await page.route("**/*", async route=>{
      const u = new URL(route.request().url());
      if (process.env.TRACE) console.warn(u.pathname);
      const cors = {"access-control-allow-origin":"*"};
      if (process.env.LOCAL_MODEL && u.hostname==="huggingface.co") {
        return route.fulfill({path:process.env.LOCAL_MODEL,headers:cors});
      }
      if (process.env.LOCAL_CDN && u.hostname==="cdn.jsdelivr.net") {
        return route.fulfill({headers:cors,path:process.env.LOCAL_CDN+"/"+u.pathname.split("/").pop()});
      }
      if (u.hostname==="127.0.0.1" || u.hostname==="cdn.jsdelivr.net") return route.continue();
      if (!u.hostname.endsWith("modal.run")) return route.abort();
      const send = json=>route.fulfill({json, headers:{"access-control-allow-origin":"*"}});
      if (u.pathname==="/feed") return send({items:[row]});
      if (u.pathname==="/latest_whale") return send({ok:true,latest_clean_live:latest});
      if (u.pathname.startsWith("/dataset/replay/")) {
        replayCount++;
        assert.equal(u.pathname,"/dataset/replay/"+sampleId);
        return send(replay);
      }
      if (u.pathname==="/corroborate") return send({ok:true,attribution:"unverified_tonal_match",summary:"Whale corridor!"});
      if (u.pathname==="/dataset") return send({});
      return send({...fakeLegacy,replayed_sample:false});
    });
    const text = id => page.locator("#"+id).textContent();
    const click = sel => page.locator(sel).first().evaluate(el=>el.click());
    page.on("console", msg=>{if (msg.type()==="error" && !msg.text().includes("Failed to load")) console.warn(msg.text().slice(0,200))});
    await page.goto("http://127.0.0.1:38492/?preset="+preset,{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>document.querySelector("#decoderSummary").textContent.includes("4 proposed starts"));
    assert.equal(await text("stCodas"),"0");
    assert.equal(await text("stClicks"),"2");
    assert.match(await text("colChipSignal"), /2 clicks/);
    assert.doesNotMatch(await text("colChipSignal"), /whale/i);
    assert.equal(await text("decoderHeadline"),"Unverified impulses");
    assert.equal(await text("decoderConfidencePill"),"Species unverified");
    assert.equal(await text("corroborateBadge"),"SHARED TONE");
    assert.doesNotMatch(await text("feedList"),/Sperm Whale Social/);
    assert.equal(await page.locator("#prCurveCanvas").count(),0);
    await click("#listenLatestBtn");
    await page.waitForTimeout(250);
    assert.equal(replayCount,0);
    assert.match(await text("latestWhaleHeadline"), /No saved whale candidate/);
    await click('[data-conf="50"]');
    assert.equal(await page.locator(".eop-feed-row").count(),0);
    await click('[data-conf="0"]');
    await click(".eop-replay-btn");
    await page.waitForFunction(()=>document.getElementById("columnScopeBadge").textContent.includes("REPLAY"));
    assert.equal(replayCount,1);
    assert.equal(await text("stCodas"),"0");
    assert.equal(await page.locator("#corroborateCard").getAttribute("hidden"), "");
    await page.waitForTimeout(600);
    latest=qualified;
    replay=candidate;
    await click("#listenLatestBtn");
    await page.waitForFunction(()=>document.getElementById("stCodas").textContent==="1");
    assert.equal(await text("decoderHeadline"),"Coda candidate");
    assert.equal(replayCount,2);
    if (process.env.LOCAL_MODEL) {
      const result = await page.evaluate(async data=>{
        const review = await window.EarOnnxEngine.rescoreLoadedAudio(data.audio_wav_b64, data);
        return {engine:review.inference_engine, clicks:review.clicks.length, starts:review.coda_starts.length,
          rhythms:review.codas.length, presence:review.max_p_coda_present, inherited:!!review.detection_review};
      }, {...sample,detection_review:review});
      assert.equal(result.engine,"onnx_browser");
      assert.equal(result.inherited,false);
      assert.ok(result.rhythms <= result.clicks / 3);
      if (process.env.EVIDENCE_CLIP) assert.equal(result.rhythms,0);
      console.log("ONNX",result);
    }
    assert.deepEqual(errors,[]);
    console.log("PASS legacy 2 picks / 4 starts, species, tonal match, score slider, exact replay, reviewed candidate");
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
