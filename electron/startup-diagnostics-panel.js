(function (root) {
  "use strict";

  const startupModes = {
    warm: "复用已打开客户端",
    cold: "冷启动",
    restart: "重启客户端",
    "existing-no-cdp": "已有客户端待重启"
  };

  function startupMedian(values) {
    const times = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
    if (!times.length) return "—";
    const middle = Math.floor(times.length / 2);
    const ms = times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2;
    return `${(ms / 1000).toFixed(2)} 秒（${times.length} 次）`;
  }

  /**
   * Initialize the startup latency diagnostics & comparison panel controller.
   */
  root.createStartupDiagnosticsPanel = function createStartupDiagnosticsPanel({
    field,
    run,
    setStartupStatus,
    computeStartupTimelineSegments,
    maintenance
  }) {
    let startupRecords = [];
    const historySelect = field("startup-history");
    const historyFilter = field("startup-history-filter");

    function renderStartupComparison() {
      field("startup-comparison").hidden = !startupRecords.length;
      field("startup-comparison-body").replaceChildren(...["cold", "warm"].map((mode) => {
        const records = startupRecords.filter((record) => record.mode === mode && record.outcome === "completed" && !record.issue);
        const row = document.createElement("tr");
        const name = document.createElement("th");
        name.scope = "row";
        name.textContent = mode === "cold" ? "冷启动" : "复用启动";
        row.append(name);
        for (const values of [
          records.map((record) => Number.isFinite(record.skinMs) ? record.skinMs : null),
          records.map((record) => record.totalMs)
        ]) {
          const cell = document.createElement("td");
          cell.textContent = startupMedian(values);
          row.append(cell);
        }
        return row;
      }));
    }

    function renderStartupDiagnostics(data) {
      if (!data || !Number.isFinite(data.startedAt)) {
        field("startup-diagnostic-status").textContent = startupRecords.length ? "没有符合筛选条件的启动记录。" : "暂无启动记录。";
        for (const id of ["startup-diagnostic-issue", "retry-skin", "retry-launch", "startup-kpi", "startup-timeline", "startup-diagnostic-times"]) {
          field(id).hidden = true;
        }
        return;
      }
      const formatMs = (value) => Number.isFinite(value) ? (value / 1000).toFixed(2) + " 秒" : "";
      const mode = startupModes[data.mode] || "启动";
      const outcome = { completed: "已完成", failed: "未完成", "kept-current": "保留现有会话" }[data.outcome];
      const time = new Date(data.startedAt).toLocaleString("zh-CN", { hour12: false });
      field("startup-diagnostic-status").textContent = `${time} · ${mode}${outcome ? " · " + outcome : ""}`;
      const issue = {
        connection: "客户端连接未就绪。确认客户端可打开后重试启动。",
        interface: "已连接，工作区渲染等待超时。可以检查客户端后重试启动。",
        skin: "皮肤应用未完整完成。可以重新应用已保存的外观。",
        handoff: "连接交接未确认，可以检查客户端后重试启动。",
        "existing-client": "已保留正在运行的客户端。退出该客户端后可重试启动。"
      }[data.issue];
      const issueText = field("startup-diagnostic-issue");
      issueText.textContent = [issue, data.videoFallback && "自定义视频不可用，本次已回退到内置动画。"].filter(Boolean).join(" ");
      issueText.hidden = !issueText.textContent;
      field("retry-skin").hidden = data.issue !== "skin";
      field("retry-launch").hidden = !data.issue || data.issue === "skin";
      field("diagnostic-client").textContent = formatMs(data.clientReadyMs) ||
        ({ timeout: "连接超时", "hydration-timeout": "界面就绪超时" }[data.clientState] || "未就绪");
      const skinTime = Number.isFinite(data.skinAtMs) ? formatMs(data.skinAtMs) + " 就绪" : formatMs(data.skinMs);
      const skinLabel = { disabled: "皮肤已关闭", partial: "部分窗口成功", failed: "应用失败" }[data.skinState];
      field("diagnostic-skin").textContent = [skinTime, skinLabel].filter(Boolean).join(" · ") || "未应用";
      field("diagnostic-total").textContent = formatMs(data.totalMs) || "—";
      field("kpi-client").textContent = field("diagnostic-client").textContent;
      field("kpi-skin").textContent = formatMs(data.skinMs) || skinLabel || "—";
      field("kpi-total").textContent = field("diagnostic-total").textContent;
      field("startup-kpi").hidden = false;

      const timelineWrap = field("startup-timeline");
      const timelineBar = field("startup-timeline-bar");
      const timelineLegend = field("startup-timeline-legend");
      if (timelineWrap && timelineBar && timelineLegend) {
        const activeSegments = computeStartupTimelineSegments(data);
        if (activeSegments.length) {
          timelineBar.replaceChildren(...activeSegments.map((seg) => {
            const el = document.createElement("div");
            el.className = `tl-seg ${seg.cls}`;
            el.style.flexGrow = String(Math.max(1, Math.round(seg.ms)));
            el.title = `${seg.label}：${formatMs(seg.ms)}`;
            return el;
          }));
          timelineLegend.replaceChildren(...activeSegments.map((seg) => {
            const item = document.createElement("span");
            item.className = "tl-legend-item";
            const dot = document.createElement("i");
            dot.className = `tl-legend-dot ${seg.cls}`;
            const label = document.createElement("span");
            label.textContent = `${seg.label} ${formatMs(seg.ms)}`;
            item.append(dot, label);
            return item;
          }));
          timelineWrap.hidden = false;
        } else {
          timelineWrap.hidden = true;
        }
      }
      field("startup-diagnostic-times").hidden = false;
    }

    function renderHistoryOptions(previous = "") {
      const filter = historyFilter.value;
      const filtered = startupRecords.filter(({ mode }) => filter === "all" ||
        (filter === "other" ? !["cold", "warm"].includes(mode) : mode === filter));
      historySelect.replaceChildren(...filtered.map((record) => {
        const option = document.createElement("option");
        option.value = String(record.startedAt);
        const time = new Date(record.startedAt).toLocaleString("zh-CN", { hour12: false });
        option.textContent = `${time} · ${startupModes[record.mode] || "启动"}`;
        return option;
      }));
      if (filtered.some((item) => String(item.startedAt) === previous)) historySelect.value = previous;
      const hasRecords = filtered.length > 0;
      field("startup-history-label").hidden = !hasRecords;
      field("export-startup-record").hidden = !hasRecords;
      field("export-startup-history").hidden = !startupRecords.length;
      renderStartupDiagnostics(filtered.find((record) => String(record.startedAt) === historySelect.value));
    }

    function setStartupHistory(records) {
      const previous = historySelect.value;
      const followLatest = !previous || historySelect.selectedIndex === 0;
      startupRecords = Array.isArray(records) ? records : records ? [records] : [];
      renderStartupComparison();
      renderHistoryOptions(followLatest ? "" : previous);
    }

    historyFilter.addEventListener("change", () => renderHistoryOptions(historySelect.value));
    historySelect.addEventListener("change", () => {
      renderStartupDiagnostics(startupRecords.find((record) => String(record.startedAt) === historySelect.value));
    });
    field("export-startup-record").addEventListener("click", run(async () => {
      if (historySelect.value && await maintenance("diagnostics", Number(historySelect.value))) {
        setStartupStatus("已导出所选启动记录。");
      }
    }));
    field("export-startup-history").addEventListener("click", run(async () => {
      if (await maintenance("diagnostics-history")) {
        setStartupStatus(`已导出最近 ${startupRecords.length} 次启动记录。`);
      }
    }));

    return {
      setStartupHistory,
      renderStartupDiagnostics
    };
  };
})(globalThis);
