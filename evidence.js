/* Display policy shared by the live detector, saved samples and the local preview.
 * Keep the API's original payload intact. A start is a proposal, never a decoded group.
 */
(function (root) {
  "use strict";

  function score(value) {
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  }
  function format(value) {
    return score(value) === null ? "—" : value.toFixed(3);
  }
  function peak(picks) {
    return (picks || []).reduce(function (best, pick) {
      return pick && score(pick.p) !== null && (best === null || pick.p > best) ? pick.p : best;
    }, null);
  }
  function scores(item) {
    var review = item.detection_review;
    if (review) {
      return {click: score(review.click_score), presence: score(review.coda_presence),
        start: score(review.start_peak), model: score(review.model_score)};
    }
    // Legacy replays reconstruct a ribbon from event times. Its peaks are placeholders.
    return {
      click: item.replayed_sample ? null : score(item.max_p_click) ?? peak(item.clicks),
      presence: score(item.max_p_coda_present) ?? score(item.max_p_coda),
      start: item.replayed_sample ? null : peak(item.coda_starts), model: null
    };
  }
  function vessel(item) {
    var status = item.vessel_status || (item.vessel_check && item.vessel_check.status);
    var r = item.detection_review;
    if ((r && (r.vessel_flag || r.status === "vessel_review")) || item.is_vessel ||
        item.human_label === "vessel" || status === "vessel_likely" || status === "vessel_possible") {
      return "Vessel flagged";
    }
    return (status === "clear" || (r && r.vessel_flag === false && r.status !== "legacy"))
      ? "No vessel flag" : "Vessel unknown";
  }

  function validGroup(group) {
    if (!group || group.multi_whale_overlap) return false;
    var times = group.click_times_s || (group.clicks || []).map(function (c) { return c.t; });
    if (!Array.isArray(times) || times.length < 3) return false;
    // The server may validate a triplet inside a longer group with echoes.
    // Keep the group if any accepted start has two valid successive gaps.
    var starts = group.accepted_starts_s;
    function validGap(dt) { return dt >= 0.012 - 1e-8 && dt <= 0.650 + 1e-8; }
    return times.some(function (t, i) {
      if (i + 2 >= times.length || !times.slice(i, i + 3).every(Number.isFinite) || t < 0) return false;
      if (starts !== undefined && (!Array.isArray(starts) ||
          !starts.some(function (s) { return Number.isFinite(s) && Math.abs(s - t) <= 0.0001; }))) return false;
      return validGap(times[i + 1] - t) && validGap(times[i + 2] - times[i + 1]);
    });
  }

  // The local ONNX preview has no server-side second stage. Show only aligned
  // runs of three or more picks and never promote them to reviewed candidates.
  function localGroups(clicks, starts, presence) {
    if (score(presence) === null || presence < 0.5) return [];
    var picks = (clicks || []).filter(function (c) {
      return c && Number.isFinite(c.t) && c.t >= 0 && score(c.p) >= 0.45;
    }).sort(function (a, b) { return a.t - b.t; });
    var groups = [], used = new Set();
    (starts || []).filter(function (s) {
      return s && Number.isFinite(s.t) && s.t >= 0 && score(s.p) >= 0.5;
    }).sort(function (a, b) { return a.t - b.t; }).forEach(function (s) {
      var first = picks.find(function (p) { return !used.has(p) && Math.abs(p.t - s.t) <= 0.04500001; });
      if (!first) return;
      var run = [first], gaps = [];
      for (var i = picks.indexOf(first) + 1; i < picks.length; i++) {
        var c = picks[i], dt = c.t - run[run.length - 1].t;
        if (dt > 0.65000001) break;
        if (used.has(c) || c.cluster_id !== first.cluster_id || dt < 0.012 - 1e-8) continue;
        run.push(c);
        gaps.push(dt * 1000);
      }
      if (run.length < 3) return;
      run.forEach(function (p) { used.add(p); });
      groups.push({start_s: first.t, end_s: run[run.length - 1].t, n_clicks: run.length,
        click_times_s: run.map(function (p) { return p.t; }), clicks: run,
        icis_ms: gaps, p_coda_start: s.p, cluster_id: first.cluster_id});
    });
    return groups;
  }
  function isCandidate(item) {
    var r = item && item.detection_review;
    return Boolean(r && r.status === "candidate" && r.coda_candidate === true &&
      item.inference_engine !== "onnx_browser" &&
      (Array.isArray(item.codas) ? item.codas.some(validGroup) : item.n_codas > 0 && item.n_clicks >= 3));
  }
  // Featured audio has a stricter display cutoff than the general review queue.
  function featured(item, minimum) {
    if (!item || !isCandidate(item) || !replayId(item) || item.is_vessel ||
        item.human_label === "false_positive" || vessel(item) === "Vessel flagged") return false;
    var value = scores(item).model;
    return value !== null && value >= Math.max(.90, score(minimum) || 0);
  }
  function headline(item) {
    if (isCandidate(item)) return "Coda candidate";
    if (item.inference_engine === "onnx_browser" && (item.codas || []).length) return "Local rhythm preview";
    var status = (item.detection_review || {}).status;
    if (status === "vessel_review") return item.detection_review.coda_candidate ? "Vessel flag · candidate withheld" : "Vessel flag · no candidate";
    if (status === "other_band") return "Other acoustic signal";
    if (item.n_clicks || (item.clicks || []).length) return "Unverified impulses";
    if (status === "no_detection") return "No candidate in clip";
    return "Unverified audio";
  }
  function interpret(item) {
    var s = scores(item), r = item.detection_review || {};
    var local = item.inference_engine === "onnx_browser";
    var candidate = isCandidate(item);
    var starts = (item.coda_starts || []).length, rhythms = (item.codas || []).length;
    var notes = [
      "Click peak " + format(s.click) + " · Start peak " + format(s.start),
      "Coda presence " + format(s.presence) + " · Review score " + format(s.model),
      vessel(item) + " · Species unverified"
    ];
    if (Array.isArray(r.reasons) && r.reasons.length) notes.push(r.reasons.join(" · ").replace(/_/g, " "));
    return {
      headline: headline(item),
      category: candidate ? "coda_candidate" : (local ? "local_preview" : "unverified"),
      confidence_label: "Species unverified",
      summary: starts + (starts === 1 ? " proposed start · " : " proposed starts · ") +
        rhythms + (local ? " local " : " candidate ") + (rhythms === 1 ? "rhythm. " : "rhythms. ") +
        (candidate ? "Listen to the clip to check the source." :
          local ? "On-device preview only. The second-stage model has not run." :
          r.status === "vessel_review" ? "A vessel flag blocked promotion of this clip. Check the source manually." :
          !r.status || r.status === "legacy" ? "No second-stage review is available for this clip." :
          "This clip did not pass the coda review."),
      evidence_bullets: notes,
      caveat: "Scores are uncalibrated at this station. They do not estimate the chance that a whale is present."
    };
  }
  function prepare(raw) {
    var data = Object.assign({}, raw);
    if (data.inference_engine === "onnx_browser") {
      delete data.detection_review;
      data.codas = localGroups(data.clicks, data.coda_starts, data.max_p_coda_present);
    } else {
      data.codas = isCandidate(data) && Array.isArray(data.codas) ? data.codas.filter(validGroup) : [];
    }
    if (data.replayed_sample) {
      data.source_label = (data.is_live ? "Saved clip · " : "Archive · ") +
        (data.station_name || data.preset || "") + " · " + (data.is_live ? data.utc_timestamp : data.archive_date || "");
    }
    data.interpretation = interpret(data);
    return data;
  }

  function replayId(item) {
    if (!item || !item.preset || item.is_upload || /^det_seed_/.test(item.id)) return null;
    var id = item.sample_id || item.dataset_sample_id;
    if (id) return /^[a-zA-Z0-9_-]+$/.test(id) ? id : null;
    var utc = item.utc_timestamp || item.timestamp_utc;
    if (!Number.isFinite(Date.parse(utc))) return null;
    return item.preset + "_" + new Date(utc).toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z_" +
      Math.round((item.offset_s || 0) * 10);
  }
  function matchesReplay(item, data) {
    var utc = item.utc_timestamp || item.timestamp_utc;
    return Boolean(data && data.replayed_sample === true && data.audio_wav_b64 && data.ok !== false &&
      data.sample_id && data.sample_id === replayId(item) && data.preset === item.preset &&
      (!utc || Date.parse(data.utc_timestamp) === Date.parse(utc)) &&
      (item.offset_s == null || data.offset_s === item.offset_s));
  }
  root.WhaleReview = {scores: scores, format: format, vessel: vessel, isCandidate: isCandidate,
    headline: headline, interpret: interpret, prepare: prepare, localGroups: localGroups,
    replayId: replayId, matchesReplay: matchesReplay, featured: featured};
})(typeof window === "undefined" ? globalThis : window);
