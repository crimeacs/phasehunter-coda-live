// Run node tests/latest.cjs with Playwright installed. No HTTP server or network required.
// boot_s09 supplies decodable audio and spectrogram data. Event metadata are test fixtures.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const sample = require("../boot_s09.json");
const site = "http://127.0.0.1:38492";
const lab = "orcasound_lab_live";
const archived = "s06_dominica_vertical_4ch";
const utc = "2026-12-21T18:18:59Z";
const review = {
  version: "coda-review-1", status: "candidate", coda_candidate: true,
  click_score: .81, coda_presence: .998, start_peak: .74, model_score: .973,
  vessel_flag: false, station_calibrated: false, species: null
};
function entry(preset) {
  const live = preset === lab;
  return {
    preset, is_live: live, is_vessel: false, human_label: null,
    station_name: live ? "Orcasound Lab" : "Dominica 4-Ch Vertical Array",
    archive_date: live ? null : "2018-04-13", utc_timestamp: utc, age_s: 620,
    sample_id: preset + "_20261221T181859Z_" + (live ? "0" : "60"),
    n_codas: 1, n_clicks: 3, offset_s: live ? 0 : 6, detection_review: review
  };
}
const archive = entry(archived);
const live = entry(lab);
function payload(row, replay) {
  const times = row.n_clicks === 0 ? [] : replay ? [.25, .45, .65] : [1.7, 4.8];
  return {
    ...sample, ...row, mode: row.is_live ? "LIVE" : "ARCHIVE",
    title: row.station_name, source_label: row.station_name,
    replayed_sample: replay, dataset_sample_id: row.sample_id,
    is_3d: false, n_channels: 1, array_geometry: null, localization_mode: "omnidirectional",
    vessel_check: {status: "clear"}, verified_moments: [], whales: [], detections_3d: [],
    clicks: times.map(t => ({t, p:.81})), coda_starts: replay && times.length ? [{t:.25,p:.74}] : [],
    codas: replay && times.length ? [{start_s:.25,end_s:.65,click_times_s:times,n_clicks:3,
      accepted_starts_s:[.25],icis_ms:[200,200]}] : [],
    max_p_coda_present: .998, click_threshold:.45, coda_threshold:.50,
    detection_review: replay ? row.detection_review : {
      ...review,status:"unverified",coda_candidate:false,start_peak:null,model_score:null
    }
  };
}

async function run(browser, name, query, latest, check, options = {}) {
  const page = await browser.newPage({viewport:options.viewport || {width:1350,height:872}});
  page.setDefaultTimeout(10000);
  const errors = [], ids = [], streams = [];
  if (options.watch) await page.addInitScript(() => {
    const original = window.setInterval;
    window.setInterval = (callback, interval, ...args) => {
      if (interval === 60000) window.pollLatest = callback;
      return original(callback, interval, ...args);
    };
  });
  let release, requested;
  const gate = new Promise(resolve => { release = resolve; });
  const pending = new Promise(resolve => { requested = resolve; });
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.origin === site) {
      const file = u.pathname === "/" ? "observatory.html" : path.basename(u.pathname);
      if (!/^[\w.-]+\.(html|css|js|svg|json)$/.test(file)) return route.abort();
      return route.fulfill({path:path.join(__dirname, "..", file)});
    }
    if (!u.hostname.endsWith(".modal.run")) return route.abort();
    const send = json => route.fulfill({json,headers:{"access-control-allow-origin":"*"}});
    if (u.pathname === "/latest_whale") {
      requested();
      if (options.delay) await gate;
      return send({ok:true, latest_candidate:latest, latest_clean_live:null});
    }
    if (u.pathname.startsWith("/dataset/replay/")) {
      ids.push(u.pathname.split("/").pop());
      return send(payload(options.replay || latest || archive, true));
    }
    if (u.pathname === "/feed") return send({ok:true,items:options.feed || []});
    if (u.pathname === "/" || u.pathname === "/detect") {
      const preset = u.searchParams.get("preset");
      const offset_s = Number(u.searchParams.get("offset_s"));
      streams.push({preset,offset_s});
      if (options.station) {
        const mod = options.station(preset,offset_s,streams.length);
        if (mod?.offline) return send({ok:false,offline:true,error:"Station offline"});
        const pcm = Buffer.from(sample.audio_wav_b64,"base64");
        pcm[pcm.length-1] = mod?.marker || streams.length;
        return send(payload({...entry(preset), preset,offset_s,sample_id:null,
          n_codas:0,n_clicks:2,station_name:preset,is_live:true,audio_wav_b64:pcm.toString("base64"),
          utc_timestamp:new Date(Date.parse(utc)+streams.length*6000).toISOString(),...mod},false));
      }
      return send(payload({...entry(preset), preset, offset_s, sample_id:null,
        n_codas:0,n_clicks:2,station_name:preset},false));
    }
    return send({ok:true});
  });
  try {
    await page.goto(site+"/"+query,{waitUntil:"domcontentloaded"});
    const banner = page.locator("#latestWhaleBanner");
    const loaded = async (preset, n) => {
      await page.waitForFunction(([p,c]) =>
        document.querySelector("#preset").value === p &&
        document.querySelector("#stCodas").textContent === String(c) &&
        document.querySelector("#player").src.startsWith("data:audio/"), [preset,n]);
    };
    const candidate = async item => {
      await loaded(item.preset,1);
      await banner.waitFor({state:"visible"});
      assert.deepEqual(ids,[item.sample_id]);
      assert.equal(await page.locator("#playBtn").getAttribute("aria-pressed"),"false");
      const label = await banner.innerText();
      assert.match(label,item.is_live ? /Orcasound Lab/i : /Dominica/i);
      assert.match(label,/0?\.973|97\.3|0?\.97\b/);
      if (!item.is_live) {
        assert.match(label,/archiv/i);
        assert.match(label,/2018/);
        assert.doesNotMatch(label,/\d+\s*(min|sec|hr|s)\s+ago/i);
      }
    };
    await check({page,ids,streams,banner,loaded,candidate,pending,release,update:item=>{latest=item;}});
    assert.deepEqual(errors,[]);
    console.log("PASS",name);
  } catch (err) {
    console.error("FAIL",name,{ids,streams,errors,banner:await page.locator("#latestWhaleBanner").textContent()});
    throw err;
  } finally {
    release();
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({headless:true,args:["--disable-webgl","--mute-audio"],
    executablePath:process.env.CHROME_PATH || undefined});
  try {
    await run(browser, "root loads exact archive silently and plays on click", "", archive,
      async ({page,candidate,ids}) => {
        await candidate(archive);
        await page.locator("#latestBannerPlayBtn").click();
        await page.locator('#playBtn[aria-pressed="true"]').waitFor();
        assert.ok(ids.every(id => id === archive.sample_id));
      });
    const labUrl = "?preset="+lab;
    function callRow(species="blue", score=.964) {
      const name = species[0].toUpperCase() + species.slice(1) + " whale";
      const hit = {kind:"call",name,species,version:"calls-1",score,threshold:.935};
      return {...archive,n_clicks:0,n_codas:0,recording_utc:"2018-04-13T00:08:12Z",
        detection_review:{status:"legacy",model_score:null,coda_candidate:false},
        whale_calls:{version:"calls-1",scores:{[species]:score,right:.999},
          thresholds:{[species]:.935},review_only:["right"],calibrated:false,
          verification:{[species]:{passed:true,vote:.72}},candidates:[hit]}};
    }
    for (const [species,query,viewport] of [["blue",labUrl,{width:390,height:844}],["humpback","",undefined]]) {
      const call = callRow(species);
      await run(browser, "zero-click "+species+" across stations", query, call,
        async ({page,loaded,banner,ids}) => {
          await loaded(call.preset,0);
          await banner.waitFor({state:"visible"});
          assert.deepEqual(ids,[call.sample_id]);
          const text = await banner.innerText();
          assert.match(text,new RegExp(species+" whale call candidate","i"));
          assert.match(text,/0[.]964/);
          assert.match(text,/0[.]935/);
          assert.match(text,/2018-04-13 00:08:12 UTC/);
          assert.doesNotMatch(text,/confirmed|coda/i);
          assert.match(await page.locator("#decoderBullets").textContent(),/Right whale 0[.]999 · review only/);
          assert.match(await page.locator("#feedList").textContent(),/Call 0[.]964/);
          const box = await banner.boundingBox();
          const view = page.viewportSize();
          assert.ok(box.x>=0 && box.y>=0 && box.x+box.width<=view.width+1 && box.y+box.height<=view.height);
          await page.locator("#latestBannerPlayBtn").click();
          await page.locator('#playBtn[aria-pressed="true"]').waitFor();
        }, {viewport,feed:[{...call,id:"saved",timestamp_utc:utc}]});
    }
    // A strong 22 Hz pulse and two later, weaker times. The save time, recording
    // clock, source offset and acoustic cue must remain distinct.
    const wave = Buffer.from(sample.infrasound.audio_10x_wav_b64, "base64");
    const at = wave.indexOf("data") + 8;
    for (let i=at; i<wave.length; i+=2) {
      const t = (i-at)/800;
      wave.writeInt16LE(Math.round(25000*Math.sin(2*Math.PI*22*t)*Math.exp(-100*(t-3.4)**2)), i);
    }
    const focused = {...callRow("fin",.999), preset:"ooi_slope_live", is_live:true,
      sample_id:"ooi_slope_live_20261221T053457Z_60",station_name:"OOI Oregon Slope Base",
      recording_utc:"2026-12-21T05:30:00Z", lat:44.5152,lon:-125.3895,
      infrasound:{pulse_times_s:[5.42,3.4,5.79],audio_10x_wav_b64:wave.toString("base64")}};
    const pinned = "?preset="+focused.preset+"&sample="+focused.sample_id;
    for (const viewport of [{width:1350,height:872},{width:390,height:740}]) {
      await run(browser,"same recording, instrument, band and playhead at "+viewport.width,
        viewport.width===390?pinned:labUrl,focused,async ({page,banner,ids,streams}) => {
          await banner.waitFor({state:"visible"});
          assert.equal(await page.locator("#preset").inputValue(),focused.preset);
          assert.match(await page.locator("#focusStation").textContent(),/Oregon Slope Base .*HYDBBA102 .*10–40 Hz/);
          assert.match(await page.locator("#focusClock").textContent(),/05:30:03.4 UTC/);
          assert.match(await page.locator("#jumpCaption").textContent(),/pulse peak ≈ 3.4 s/);
          const cue = "03.40 / 06.00 s";
          const plot=page.locator("#plot"), code=page.locator("#timecode");
          assert.equal(await code.textContent(),cue);
          assert.equal(await plot.getAttribute("aria-label"),await page.locator("#latestSpectrum").getAttribute("aria-label"));
          const frame=await plot.boundingBox();
          assert.ok(frame.y>=0 && frame.y+frame.height<=viewport.height);
          const marker=page.locator('.eom-marker.is-active[data-station="ooi_slope_live"]');
          assert.ok(await marker.isVisible());
          const m=await marker.boundingBox(), card=await banner.boundingBox();
          assert.ok(m.x>=card.x+card.width || m.y>=card.y+card.height || m.y+m.height<=card.y);
          await plot.click({position:{x:100,y:80}});
          assert.notEqual(await code.textContent(),cue);
          await page.locator("#toggleFull").click();
          assert.match(await plot.getAttribute("aria-label"),/ribbon/);
          await page.locator("#latestJump").click();
          assert.equal(await code.textContent(),cue);
          assert.match(await plot.getAttribute("aria-label"),/10 to 40 Hz/);
          await page.locator("#latestFastBtn").click();
          await page.waitForFunction(t=>document.querySelector("#timecode").textContent!==t,cue);
          await page.locator("#latestFastBtn").click();
          assert.equal(await code.textContent(),cue);
          await page.locator("#latestBannerPlayBtn").click();
          await page.locator('#playBtn[aria-pressed="true"]').waitFor();
          await page.locator("#latestBannerPlayBtn").click();
          await page.locator("#jumpDetection").click();
          assert.equal(await code.textContent(),cue);
          assert.deepEqual(ids,[focused.sample_id]);
          assert.deepEqual(streams,[]);
          await page.locator("#goLiveBtn").click();
          await page.waitForFunction(()=>!location.search.includes("sample=") && document.getElementById("focusBar").hidden);
          assert.match(await plot.getAttribute("aria-label"),/ribbon/);
        }, {viewport});
    }
    await run(browser, "accelerated OBS preview uses the source clock",labUrl,
      {...focused,preset:"ooi_axial_obs_live",sample_id:"obs_0",station_name:"OBS",
        audio_time_compression_x:10,audio_wav_b64:wave.toString("base64")},
      async ({page,banner})=>{
        await banner.waitFor({state:"visible"});
        assert.equal(await page.locator("#timecode").textContent(),"03.40 / 06.00 s");
        assert.ok(await page.locator("#latestFastBtn").isHidden());
        await page.locator("#plot").click({position:{x:700,y:80}});
        assert.match(await page.locator("#timecode").textContent(),/^03\.0\d /);
      });
    await run(browser, "a pinned recording never changes instruments on mismatch",pinned,archive,
      async ({page,ids,streams})=>{
        await page.waitForFunction(()=>document.getElementById("status").innerText.includes("did not match"));
        assert.deepEqual(ids,[focused.sample_id]);
        assert.deepEqual(streams,[]);
        assert.ok(await page.locator("#focusBar").isHidden());
      });
    await run(browser, "library replay closes the drawer on the selected saved detection",labUrl,null,
      async ({page,loaded,ids})=>{
        await loaded(lab,0);
        await page.locator("#drawerToggleBtn").click();
        await page.locator(".eop-replay-btn").first().click();
        await page.locator("#latestJump").waitFor({state:"visible"});
        assert.equal(await page.locator("#inspectorDrawer").getAttribute("aria-hidden"),"true");
        assert.match(await page.locator("#latestWhaleEyebrowText").innerText(),/SAVED DETECTION/);
        assert.deepEqual(ids,[focused.sample_id]);
        assert.equal(await page.locator("#preset").inputValue(),focused.preset);
      },{replay:focused, feed:[{...focused,id:"saved",timestamp_utc:utc}]});
    const sonar = {version:"sonar-1",status:"flagged",score:.984,band_hz:[15500,22000],
      period_s:1.225,repetitions:5,span_s:4.9,blocked:["coda"]};
    const mixed = {...callRow("fin"),sonar};
    const blocked = {...mixed,sonar:{...sonar,blocked:["fin"]}};
    await run(browser,"sonar-like pings alongside a distinct call on mobile",labUrl,mixed,
      async ({page,loaded,banner}) => {
        await loaded(mixed.preset,0);
        await banner.waitFor({state:"visible"});
        assert.match(await banner.innerText(),/Fin whale call candidate/);
        assert.match(await banner.innerText(),/Call score 0\.964/);
        assert.match(await page.locator("#latestSonar").innerText(),/Sonar-like pings .*0\.984/);
        assert.match(await page.locator("#sonarStatus").getAttribute("aria-label"),/1\.225 s/);
        assert.match(await page.locator("#latestSonar .ping-timing").innerText(),/5 peaks .*1\.225 s apart .*Coda alerts withheld/);
        for(const selector of ["#latestWhaleBanner","#sonarStatus","#sphereResetBtn"]){
          const box=await page.locator(selector).boundingBox();
          assert.ok(box.x>=0 && box.x+box.width<=390,selector);
        }
        await page.locator("#latestSonar").click();
        await page.locator("#decoderBullets").waitFor({state:"visible"});
        assert.match(await page.locator("#decoderBullets").textContent(),/15500–22000 Hz .*1\.225 s/);
        await page.locator('[data-tab="detections"]').click();
        await page.locator('[data-filter="pings"]').click();
        assert.match(await page.locator("#feedList").innerText(),/alerts withheld/);
        await page.locator('[data-filter="codas"]').click();
        assert.doesNotMatch(await page.locator("#feedList").innerText(),/alerts withheld/);
      }, {viewport:{width:390,height:844},feed:[{...blocked,id:"other",sample_id:"other_0",timestamp_utc:utc}]});
    await run(browser,"blocked latest does not request playback or hide live interference",labUrl,blocked,
      async ({page,loaded,ids})=>{
        await loaded(lab,0);
        assert.deepEqual(ids,[]);
        assert.match(await page.locator("#sonarStatus").innerText(),/Possible pings 0\.653/);
        assert.ok(await page.locator("#latestSonar").isHidden());
      }, {station:()=>({sonar:{...sonar,status:"possible",score:.653,blocked:[]}})});
    await run(browser,"a veto on a replay blocks promotion even with a stale index",labUrl,mixed,
      async ({page,loaded,ids,banner})=>{
        await loaded(lab,0);
        assert.deepEqual(ids,[mixed.sample_id]);
        assert.match(await banner.innerText(),/different detection or score/);
        assert.equal(await page.locator("#sonarStatus").innerText(),"Sonar check unavailable");
      }, {replay:blocked});
    for (const changed of [callRow("fin"),callRow("blue",.963)]) {
      await run(browser,"reject changed species or score",labUrl,callRow(),async ({loaded,banner}) => {
        await loaded(lab,0);
        await banner.waitFor({state:"visible"});
        assert.match(await banner.innerText(),/different detection or score/);
      }, {replay:changed});
    }
    await run(browser,"newer station replay offered without changing the current clip",labUrl,archive,
      async ({page,candidate,update,ids,banner}) => {
        await candidate(archive);
        const button = page.locator("#listenLatestBtn");
        await page.evaluate(()=>window.pollLatest());
        assert.doesNotMatch(await button.textContent(),/NEW CANDIDATE/);
        update({...live,duplicate_excluded:true});
        await page.evaluate(()=>window.pollLatest());
        assert.doesNotMatch(await button.textContent(),/NEW CANDIDATE/);
        await page.locator("#latestBannerPlayBtn").click();
        await page.locator('#playBtn[aria-pressed="true"]').waitFor();
        update(live);
        await page.evaluate(()=>window.pollLatest());
        assert.match(await button.textContent(),/NEW CANDIDATE/);
        assert.match(await banner.innerText(),/Dominica/);
        assert.equal(await page.locator("#playBtn").getAttribute("aria-pressed"),"true");
        assert.deepEqual(ids,[archive.sample_id]);
        await button.click();
        await page.locator("#latestWhaleSub").filter({hasText:"Orcasound Lab"}).waitFor();
        assert.deepEqual(ids,[archive.sample_id,live.sample_id]);
        assert.doesNotMatch(await button.textContent(),/NEW CANDIDATE/);
      }, {watch:true});
    await run(browser,"manual live advance follows server offsets and backs off on duplicate audio",
      labUrl+"&live=1",null, async ({page,loaded,streams}) => {
        await loaded(lab,0);
        const button = page.locator("#stepBtn");
        await button.click();
        await page.waitForFunction(()=>document.querySelector("#offset").value==="6" && !document.querySelector("#runBtn").disabled);
        await button.click();
        await page.waitForFunction(()=>document.querySelector("#offset").value==="12" && !document.querySelector("#runBtn").disabled);
        assert.deepEqual(streams.filter(s=>s.preset===lab).map(s=>s.offset_s),[0,6,6,12]);
      }, {station:(p,off,n)=>({marker:n===2?1:n,next_offset_s:off+6})});
    await run(browser,"live radio follows returned offset and wrap including zero",
      "?preset=ooi_slope_live&live=1",null, async ({page,loaded,streams}) => {
        await loaded("ooi_slope_live",0);
        const next = off => page.waitForResponse(r=>{
          const u=new URL(r.url());
          return u.searchParams.get("preset")==="ooi_slope_live" && u.searchParams.get("offset_s")===String(off);
        });
        const requested = next(12);
        await page.locator("#radioBtn").click();
        await requested;
        const wrapped = next(0);
        await page.locator("#stepBtn").click();
        await wrapped;
        await page.locator("#radioBtn").click();
        assert.deepEqual(streams.filter(s=>s.preset==="ooi_slope_live").slice(0,3).map(s=>s.offset_s),[0,12,0]);
      }, {station:(p,off)=>({next_offset_s:off===0?12:0})});
    await run(browser,"no qualified replay falls back from an offline station to an available source",
      "?preset=orcasound_bush_point_live",null,async ({loaded,streams,ids}) => {
        await loaded(lab,0);
        assert.deepEqual(ids,[]);
        assert.deepEqual(streams.slice(0,2).map(s=>s.preset),["orcasound_bush_point_live",lab]);
      }, {station:p=>({offline:p!==lab})});
    await run(browser,"Go live tries all six stations before reporting none available",labUrl,archive,
      async ({page,loaded,streams,candidate}) => {
        await candidate(archive);
        await page.locator("#goLiveBtn").click();
        await loaded("ooi_axial_obs_live",0);
        assert.ok(streams.some(s=>s.preset==="ooi_slope_live"));
        assert.equal(new Set(streams.map(s=>s.preset)).size,6);
      }, {station:p=>p==="ooi_axial_obs_live"?{next_offset_s:30}:{offline:true}});
    for (const button of ["latestBannerArchiveBtn","goLiveBtn"]) {
      await run(browser, "Lab opens archive, "+button+" returns to current Lab", labUrl, archive,
        async ({page,candidate,loaded,streams}) => {
          await candidate(archive);
          await page.locator("#"+button).click();
          await loaded(lab,0);
          assert.ok(streams.some(s => s.preset === lab));
        });
    }
    await run(browser, "live-source replay",labUrl,live,
      async ({candidate}) => candidate(live));
    for (const opt of ["live=1","radio=1"]) {
      await run(browser,"explicit "+opt+" bypasses saved replay",labUrl+"&"+opt,archive,
        async ({loaded,ids}) => { await loaded(lab,0); assert.deepEqual(ids,[]); });
    }
    await run(browser,"explicit archive offset","?preset=mbari_2022_whales&offset=12",archive,
      async ({loaded,ids,streams}) => {
        await loaded("mbari_2022_whales",0);
        assert.ok(streams.some(s => s.preset === "mbari_2022_whales" && s.offset_s === 12));
        assert.deepEqual(ids,[]);
      });
    await run(browser,"no eligible candidate",labUrl,null,async ({loaded,ids}) => {
      await loaded(lab,0);
      assert.deepEqual(ids,[]);
    });
    await run(browser,"mismatched recording cannot replace the Lab stream",labUrl,archive,
      async ({loaded,ids}) => {
        await loaded(lab,0);
        assert.deepEqual(ids,[archive.sample_id]);
      }, {replay:{...archive,sample_id:archive.sample_id+"_wrong"}});
    await run(browser,"a delayed latest lookup cannot undo station navigation",labUrl,archive,
      async ({page,loaded,pending,release,ids}) => {
        const response = page.waitForResponse(r=>new URL(r.url()).pathname==="/latest_whale");
        await Promise.race([pending,response]);
        await page.locator('[data-theater="monterey"]').click();
        await loaded("mbari_2022_whales",0);
        release();
        await (await response).finished();
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        assert.deepEqual(ids,[]);
        assert.equal(await page.locator("#preset").inputValue(),"mbari_2022_whales");
      }, {delay:true});
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
