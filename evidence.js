/* Display policy shared by the live detector, saved samples and the local preview.
 * Keep the API's original payload intact. A start is a proposal, never a decoded group.
 */
(function (root) {
  "use strict";

  function score(value) {
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  }
  function format(value) {
    return score(value) === null ? "—" : value >= .9995 && value < 1 ? (value >= .99995 ? ">0.9999" : value.toFixed(4)) : value.toFixed(3);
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
    var check = item.vessel_check || {};
    if ((r && (r.vessel_flag || r.status === "vessel_review")) || item.is_vessel ||
        item.auto_labeled_vessel || check.auto_labeled_vessel ||
        item.acoustic_vessel_prob >= .45 || check.acoustic_vessel_prob >= .45 ||
        item.human_label === "vessel" || status === "vessel_likely" || status === "vessel_possible") {
      return "Vessel flagged";
    }
    return (status === "clear" || (r && r.vessel_flag === false && r.status !== "legacy"))
      ? "No vessel flag" : "Vessel unknown";
  }

  // Only the server can associate a ping train with a particular detector.
  // A separate band can contain a genuine call in the same recording.
  function blockedBySonar(item, key) {
    var blocked = item && item.sonar && item.sonar.blocked;
    return Array.isArray(blocked) && blocked.includes(key);
  }
  function mergeSonar(primary, fallback) {
    if (!primary || !fallback) return primary || fallback;
    var blocked = [primary, fallback].flatMap(function (s) {
      return Array.isArray(s.blocked) ? s.blocked : [];
    });
    var priority = ["unavailable", "none", "possible", "flagged"];
    var preferred = priority.indexOf(primary.status) >= priority.indexOf(fallback.status) ? primary : fallback;
    return Object.assign({}, preferred,
      {blocked: Array.from(new Set(blocked))});
  }
  function sonar(item) {
    var s = item && item.sonar;
    var valid = s && s.version === "sonar-1" && ["none","possible","flagged"].includes(s.status);
    var status = valid ? s.status : "unavailable";
    var value = valid ? score(s.score) : null;
    var labels = {flagged:"Sonar-like pings", possible:"Possible pings", none:"No ping flag",
      unavailable:"Sonar check unavailable"};
    var label = labels[status];
    var compact = label + (value === null ? "" : " " + format(value));
    var summary = label + (value === null ? "" : " · Interference score " + format(value));
    var details = [summary];
    var alert = status === "possible" || status === "flagged";
    if (alert) {
      var band = s.band_hz;
      if (Array.isArray(band) && band.length === 2 && band.every(Number.isFinite) &&
          band[0] >= 0 && band[1] > band[0]) {
        details.push("Strongest band " + band.join("–") + " Hz");
      }
      if (Number.isFinite(s.peak_hz) && s.peak_hz > 0) details.push("Peak " + s.peak_hz + " Hz");
      if (Number.isInteger(s.repetitions) && s.repetitions > 1) details.push(s.repetitions + " peaks");
      if (Number.isFinite(s.period_s) && s.period_s > 0) details.push("Interval " + s.period_s + " s");
      if (score(s.waveform_match) !== null) details.push("Waveform match " + format(s.waveform_match));
      if (Number.isInteger(s.context_windows) && s.context_windows > 0) {
        details.push(s.context_windows + (s.context_windows === 1 ? " window" : " windows"));
      }
      if (Number.isFinite(s.span_s) && s.span_s > 0) details.push("Time span " + s.span_s + " s");
      if (Array.isArray(s.mask_retained) && s.mask_retained.length) {
        details.push("Call passed both checks with the ping band filtered out");
      }
      details.push("Source unverified");
    }
    var blocked = Object.keys(callNames).concat("coda").filter(function (key) {
      return blockedBySonar(item, key);
    });
    if (blocked.length) details.push("Alerts withheld · " + blocked.join(", "));
    return {compact:compact, summary:summary, detail:details.join(" · "), status:status,
      alert:alert || blocked.length > 0, blocked:blocked};
  }

  function groupStart(group) {
    if (!group || group.multi_whale_overlap) return;
    var times = group.click_times_s || (group.clicks || []).map(function (c) { return c.t; });
    if (!Array.isArray(times) || times.length < 3) return;
    // The server may validate a triplet inside a longer group with echoes.
    // Keep the group if any accepted start has two valid successive gaps.
    var starts = group.accepted_starts_s;
    function validGap(dt) { return dt >= 0.012 - 1e-8 && dt <= 0.650 + 1e-8; }
    return times.find(function (t, i) {
      if (i + 2 >= times.length || !times.slice(i, i + 3).every(Number.isFinite) || t < 0) return false;
      if (starts !== undefined && (!Array.isArray(starts) ||
          !starts.some(function (s) { return Number.isFinite(s) && Math.abs(s - t) <= 0.0001; }))) return false;
      return validGap(times[i + 1] - t) && validGap(times[i + 2] - times[i + 1]);
    });
  }

  function validGroup(group) {
    return Number.isFinite(groupStart(group));
  }
  function firstCodaStart(item) {
    var starts = (item.codas || []).map(groupStart).filter(function (t) {
      return Number.isFinite(t) && t < item.duration_s;
    });
    return starts.length ? Math.min.apply(null, starts) : null;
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
  function excluded(item) {
    return !item || item.duplicate_excluded || item.human_label === "false_positive" ||
      vessel(item) === "Vessel flagged";
  }
  function isCandidate(item) {
    var r = item && item.detection_review;
    return Boolean(r && !excluded(item) && !blockedBySonar(item, "coda") &&
      r.status === "candidate" && r.coda_candidate === true &&
      item.inference_engine !== "onnx_browser" &&
      (Array.isArray(item.codas) ? item.codas.some(validGroup) : item.n_codas > 0 && item.n_clicks >= 3));
  }
  // A call has its own model and cutoffs. Never use click evidence to infer a call.
  var callNames = {blue: "Blue whale", fin: "Fin whale", humpback: "Humpback whale",
    right: "Right whale"};
  function callEvidence(item) {
    var calls = item && item.whale_calls;
    return calls && item.inference_engine !== "onnx_browser" && calls.version === "calls-1" &&
      calls.scores && calls.thresholds && Array.isArray(calls.review_only) ? calls : null;
  }
  function reviewOnly(item, calls, species) {
    return blockedBySonar(item, species) || calls.review_only.includes(species) || (species === "right" &&
      /^(ooi_|orcasound_|mbari_|s08_hiceas|haro)/.test(item.preset || "")) ||
      (species === "blue" && /^(ooi_|orcasound_|mbari_|s08_hiceas|haro)/.test(item.preset || ""));
  }
  function verifiedVote(item, species) {
    var calls = item.whale_calls;
    var check = calls.verification && calls.verification[species];
    var minimums = item.secondary_min || calls.secondary_min;
    var minimum = minimums && minimums[species];
    if (!check || check.passed !== true || score(check.vote) === null ||
        (minimum !== undefined && score(minimum) === null)) return null;
    // The server sends the vote it needs. Records saved before it did use the first release's values.
    return check.vote >= (minimum === undefined ? (species === "fin" ? .65 : .50) : minimum) ? check.vote : null;
  }
  // The dedicated detector has its own vote, score and noise filter.
  function humpbackCandidate(item, calls) {
    var ext = calls.humpback_extension;
    if (calls.humpback_enabled !== true || !ext || ext.version !== "humpback-1" ||
        ext.review !== true || ext.eligible !== true || calls.abstention || excluded(item) ||
        reviewOnly(item, calls, "humpback") || ext.threshold !== .95 ||
        ext.guard_min !== .631414 || score(ext.guard_score) === null || ext.guard_score < ext.guard_min ||
        score(ext.vote) === null || ext.vote < .50 || score(ext.score) === null || ext.score < ext.threshold) {
      return null;
    }
    return {kind: "call", species: "humpback", name: callNames.humpback,
      version: ext.version, threshold: ext.threshold, score: ext.score};
  }
  // Pacific blue whales are found by the shape of the call, not by a network. Its score is a
  // match strength, where 2 or more counts, and is not a share of 1.
  function shapeCandidate(item, calls) {
    var s = calls.blue_shape;
    if (!s || s.version !== "blue-shape-1" || calls.abstention || excluded(item) || blockedBySonar(item, "blue") ||
        !Number.isFinite(s.score) || !Number.isFinite(s.reversed_score) || s.score < 2 || s.score <= s.reversed_score) return null;
    return {kind: "call", species: "blue", name: callNames.blue, version: s.version, threshold: 2, score: s.score};
  }
  function hitScore(hit, value) {
    value = value === undefined ? hit.score : value;
    return hit.version === "blue-shape-1" ? value.toFixed(1) : format(value);
  }
  function callNotes(item) {
    var calls = callEvidence(item);
    if (!calls) return [];
    var notes = Object.keys(callNames).filter(function (key) {
      return score(calls.scores[key]) !== null;
    }).sort(function (a, b) {
      return calls.scores[b] - calls.scores[a];
    }).map(function (key) {
      var limit = score(calls.thresholds[key]);
      var vote = verifiedVote(item, key);
      var result = vote !== null ? " · verifier " + format(vote) :
        calls.scores[key] >= limit ? " · verification withheld" : "";
      return callNames[key] + " " + format(calls.scores[key]) +
        (reviewOnly(item, calls, key) || limit === null || limit < .90
          ? " · review only" : " · cutoff " + format(limit) + result);
    });
    var ext = calls.humpback_extension;
    if (ext && ext.version === "humpback-1" && ext.review === true && score(ext.score) !== null) {
      notes.push("Humpback detector " + format(ext.score) + (humpbackCandidate(item, calls)
        ? " · cutoff " + format(ext.threshold) + " · verifier " + format(ext.vote) +
          " · noise filter " + format(ext.guard_score) : " · review only"));
    }
    var shape = shapeCandidate(item, calls);
    if (shape) notes.push("Blue whale call shape " + hitScore(shape) + " · cutoff " + hitScore(shape, shape.threshold));
    return notes;
  }
  function detection(item) {
    if (excluded(item) || item.inference_engine === "onnx_browser") return null;
    var calls = callEvidence(item), best = null;
    if (calls && !calls.abstention && Array.isArray(calls.candidates)) {
      calls.candidates.forEach(function (c) {
        if (!c || c.kind !== "call" || c.version !== calls.version ||
            typeof c.species !== "string" || !Object.hasOwn(callNames, c.species) ||
            c.name !== callNames[c.species] || reviewOnly(item, calls, c.species) ||
            verifiedVote(item, c.species) === null ||
            score(c.score) === null || c.score !== calls.scores[c.species] ||
            score(c.threshold) === null || c.threshold !== calls.thresholds[c.species] ||
            c.threshold < .90 || c.score < c.threshold) return;
        if (!best || c.score > best.score) best = c;
      });
    }
    // Calls and coda review scores are on different scales. Match server ordering.
    if (best) return best;
    var extra = calls && (shapeCandidate(item, calls) || humpbackCandidate(item, calls));
    if (extra) return extra;
    return isCandidate(item) ? {kind: "coda", score: scores(item).model} : null;
  }
  function featured(item, minimum) {
    var hit = detection(item);
    return Boolean(hit && replayId(item) && hit.score >= Math.max(.90, score(minimum) || 0));
  }
  function sameDetection(a, b) {
    var first = detection(a), next = detection(b);
    if (!first || !next || first.kind !== next.kind || first.species !== next.species ||
        first.score !== next.score || first.version !== next.version || first.threshold !== next.threshold) return false;
    if (first.version === "humpback-1") {
      var x = a.whale_calls.humpback_extension, y = b.whale_calls.humpback_extension;
      return x.vote === y.vote && x.offset_s === y.offset_s && x.guard_score === y.guard_score;
    }
    if (first.kind !== "call" || first.version === "blue-shape-1") return true;
    var left = a.whale_calls.verification[first.species];
    var right = b.whale_calls.verification[first.species];
    return left.vote === right.vote && (left.offset_s == null || left.offset_s === right.offset_s);
  }
  function recordingUtc(item) {
    if (!item || !Number.isFinite(Date.parse(item.recording_utc))) return "";
    return new Date(item.recording_utc).toISOString().slice(0, 19).replace("T", " ") + " UTC";
  }
  function headline(item) {
    var hit = detection(item);
    if (hit) return hit.kind === "call" ? hit.name + " call candidate" : "Coda candidate";
    if (item.human_label === "false_positive") return "Labeled false positive";
    if (item.duplicate_excluded) return "Recording excluded from candidates";
    if (sonar(item).blocked.length) return "Possible interference · alerts withheld";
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
    var hit = detection(item);
    var call = hit && hit.kind === "call", candidate = hit && hit.kind === "coda";
    var starts = (item.coda_starts || []).length, rhythms = (item.codas || []).length;
    var screen = sonar(item);
    var notes = [screen.detail].concat(callNotes(item), [
      "Click peak " + format(s.click) + " · Start peak " + format(s.start),
      "Coda presence " + format(s.presence) + " · Review score " + format(s.model),
      vessel(item) + " · Species unverified"
    ]);
    if (Array.isArray(r.reasons) && r.reasons.length) notes.push("Coda review · " + r.reasons.join(" · ").replace(/_/g, " "));
    return {
      headline: headline(item),
      category: call ? "call_candidate" : candidate ? "coda_candidate" : (local ? "local_preview" : "unverified"),
      confidence_label: "Species unverified",
      summary: !hit && screen.blocked.length ? "Possible ping interference limits alerts in this clip. Listen to check the source." :
        call ? "Call score " + hitScore(hit) + " meets the " + hitScore(hit, hit.threshold) +
        " cutoff. Listen to check the species." : starts + (starts === 1 ? " proposed start · " : " proposed starts · ") +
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
      delete data.whale_calls;
      delete data.sonar;
      data.codas = localGroups(data.clicks, data.coda_starts, data.max_p_coda_present);
    } else {
      data.codas = isCandidate(data) && Array.isArray(data.codas) ? data.codas.filter(validGroup) : [];
    }
    if (data.replayed_sample) {
      data.source_label = (data.is_live ? "Saved clip · " : "Archive · ") +
        (data.station_name || data.preset || "") + " · " + (recordingUtc(data) || (data.is_live ? data.utc_timestamp : data.archive_date || ""));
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
      (!item.recording_utc || !data.recording_utc || Date.parse(data.recording_utc) === Date.parse(item.recording_utc)) &&
      (item.offset_s == null || data.offset_s === item.offset_s));
  }
  root.WhaleReview = {firstCodaStart: firstCodaStart, scores: scores, format: format, vessel: vessel, sonar: sonar,
    blockedBySonar: blockedBySonar, mergeSonar: mergeSonar, isCandidate: isCandidate,
    headline: headline, interpret: interpret, prepare: prepare, localGroups: localGroups,
    excluded: excluded, detection: detection, sameDetection: sameDetection, callNotes: callNotes, recordingUtc: recordingUtc,
    replayId: replayId, matchesReplay: matchesReplay, featured: featured, hitScore: hitScore};
})(typeof window === "undefined" ? globalThis : window);
