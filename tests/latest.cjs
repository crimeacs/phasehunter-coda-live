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
  let release, requested;
  const gate = new Promise(resolve => { release = resolve; });
  const pending = new Promise(resolve => { requested = resolve; });
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", async route => {
    const u = new URL(route.request().url());
    if (u.origin === site) {
      const file = u.pathname === "/" ? "index.html" : path.basename(u.pathname);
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
    await check({page,ids,streams,banner,loaded,candidate,pending,release});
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
          thresholds:{[species]:.935},review_only:["right"],calibrated:false,candidates:[hit]}};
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
    for (const changed of [callRow("fin"),callRow("blue",.963)]) {
      await run(browser,"reject changed species or score",labUrl,callRow(),async ({loaded,banner}) => {
        await loaded(lab,0);
        await banner.waitFor({state:"visible"});
        assert.match(await banner.innerText(),/different detection or score/);
      }, {replay:changed});
    }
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
