"use strict";

// Construct a new report from numeric measurements and known states only.
function healthReport(version, state, overlay, history, memory) {
  const ms = n => Number.isFinite(n) && n >= 0 && n < 86400000 ? Math.round(n) : null;
  const events = overlay.recentEvents.slice(0,15);
  const playback = events.filter(e=>Array.isArray(e.timing) && e.timing.length===5)
    .map(({timing:t,outcome})=>({
      startMs:ms(t[0]), stalls:ms(t[1]), bufferMs:ms(t[2]),
      longestTickMs:ms(t[3]), handoffMs:ms(t[4]), failed:outcome==="failed"
    }));
  const launches = history.slice(0,10).map(item=>({
    clientMs:ms(item.clientReadyMs), skinMs:ms(item.skinMs),
    totalMs:ms(item.totalMs), failed:item.outcome==="failed"
  }));
  return {
    version, safeMode:!!state.safeMode, connected:!!state.connected,
    skin:!!state.skin, paused:!!state.paused,
    player:!overlay.exeAvailable?"missing":overlay.daemonRunning?"running":"idle",
    fallback:!!overlay.videoFallbackNotice,
    memoryMiB: Number.isFinite(memory)&&memory>0?Math.round(memory/1024):null,
    recentFailures:events.filter(e=>e.outcome==="failed").length,
    events:events.length, playback, launches
  };
}
module.exports=healthReport;
