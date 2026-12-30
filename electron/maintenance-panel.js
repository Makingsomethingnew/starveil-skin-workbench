(function (root) {
  "use strict";

  /**
   * Initialize the maintenance, health checkup, diagnostics, and release update dialog controller.
   */
  root.createMaintenancePanel = function createMaintenancePanel({
    field,
    run,
    formatMediaSize,
    showPage,
    renderBootOverlayState,
    themePreview
  }) {
    let cachedUpdateResult = null;
    let latestDownloadAsset = null;

    const maintenanceDialog = field("maintenance-dialog");
    const maintenanceState = field("maintenance-state");

    function renderUpdateResult(result) {
      const notesBox = field("release-notes-box");
      if (notesBox) {
        notesBox.hidden = true;
        notesBox.open = false;
      }
      field("open-release").hidden = false;
      latestDownloadAsset = result?.downloadUrl
        ? { url: result.downloadUrl, name: result.downloadName, size: result.downloadSize }
        : null;
      const downloadBtn = field("download-update");
      if (downloadBtn) {
        const canDownload = Boolean(result?.state === "available" && latestDownloadAsset);
        downloadBtn.hidden = !canDownload;
        if (canDownload) {
          const sizeLabel = latestDownloadAsset.size ? `（${formatMediaSize(latestDownloadAsset.size)}）` : "";
          downloadBtn.textContent = `下载新版 ${result.version || ""}${sizeLabel}`.trim();
        }
      }
      if (field("run-update-installer")) field("run-update-installer").hidden = true;
      maintenanceState.textContent = {
        missing: "仓库暂无公开的正式发行版。",
        network: "无法连接发布仓库，请稍后重试。",
        limited: "GitHub 暂时限制查询次数，请稍后重试。",
        current: "当前版本已是最新。",
        available: `发现新版本 ${result?.version || ""}。可直接下载或打开发行页。`
      }[result?.state] || "暂时无法检查更新。";
      if (field("update-badge")) {
        field("update-badge").hidden = result?.state !== "available";
      }
      if (notesBox && result?.notes && (result.state === "available" || result.state === "current")) {
        field("release-notes-summary").textContent = result.version ? `${result.version} 更新内容` : "查看更新内容";
        field("release-notes-body").textContent = result.notes;
        notesBox.open = result.state === "available";
        notesBox.hidden = false;
      }
    }

    async function checkUpdateSilently() {
      try {
        const result = await themePreview.maintenance("check-silent");
        if (result?.state === "available" || result?.state === "current") {
          cachedUpdateResult = result;
          if (field("update-badge")) field("update-badge").hidden = result.state !== "available";
        }
      } catch {}
    }

    themePreview.onUpdateDownloadProgress?.((progress) => {
      if (!progress || !maintenanceDialog.open) return;
      const pct = Number.isFinite(progress.percent) ? `${progress.percent}%` : "";
      const bytes = progress.received
        ? progress.total
          ? `（${formatMediaSize(progress.received)} / ${formatMediaSize(progress.total)}）`
          : `（${formatMediaSize(progress.received)}）`
        : "";
      maintenanceState.textContent = `正在下载新版安装包… ${pct}${bytes}`.trim();
    });

    async function refreshHealth() {
      const grid = field("health-grid");
      const tip = field("health-advice");
      grid.replaceChildren();
      tip.textContent = "正在读取本机状态…";
      try {
        const h = await themePreview.maintenance("health");
        const ms = (n) => Number.isFinite(n) ? n + " ms" : "暂无数据";
        const latest = h.playback[0];
        const launch = h.launches[0];
        const rows = [
          ["连接", h.safeMode ? "安全模式" : h.paused ? "换肤已暂停" : h.skin ? "已换肤" : h.connected ? "已连接" : "未连接"],
          ["贴窗播放器", ({ missing: "组件缺失", running: "运行中", idle: "未运行" })[h.player]],
          ["内置启动视频", h.resources.every(Boolean) ? "文件齐全" : "存在缺失或空文件"],
          ["供电状态", h.onBattery ? "电池供电" : "外接电源"],
          ["内存保护", h.pressure ? "已降低资源占用" : "未触发"],
          ["私有内存", h.privateMiB ? h.privateMiB + " MiB" : "暂无数据"],
          ["工作集总计", h.memoryMiB === null ? "暂无数据" : "约 " + h.memoryMiB + " MiB"],
          ["最近启动耗时", ms(launch?.totalMs)],
          ["客户端就绪", ms(launch?.clientMs)],
          ["换肤耗时", ms(launch?.skinMs)],
          ["最近起播", ms(latest?.startMs)],
          ["交接等待", ms(latest?.handoffMs)],
          ["播放停顿", latest ? latest.stalls + " 次" : "暂无数据"],
          ["缓冲时间", ms(latest?.bufferMs)]
        ];
        for (const [label, value] of rows) {
          const group = document.createElement("div");
          const dt = document.createElement("dt");
          const dd = document.createElement("dd");
          dt.textContent = label;
          dd.textContent = value;
          group.append(dt, dd);
          grid.append(group);
        }
        tip.textContent = h.safeMode ? "安全模式已暂停连接。"
          : h.paused ? "请重新应用皮肤，若仍失败可启用安全模式。"
          : h.player === "missing" ? "贴窗组件缺失，请重新获取完整程序。"
          : h.fallback ? "启动素材不可用，已切换备用素材。"
          : latest?.failed ? "最近一次记录的播放失败，请检查视频文件。"
          : latest?.stalls > 0 ? "检测到停顿，可尝试本地 1080p H.264 视频。"
          : !latest ? "尚无播放计时记录。可在启动设置中进行贴窗预览。"
          : "最近 " + h.events + " 条贴窗记录中有 " + h.recentFailures + " 次播放失败。";
      } catch {
        tip.textContent = "无法读取诊断数据，请刷新重试。";
      }
    }

    async function applyHealthFix(fixAction) {
      if (!fixAction) return;
      if (fixAction === "pick-client") {
        const picked = await themePreview.desktopClient("manual");
        if (picked?.path) {
          field("desktop-client-path").textContent = "手动指定 · " + picked.path;
          field("desktop-auto").hidden = false;
        } else if (picked?.error) {
          field("health-advice").textContent = picked.error;
        }
        await runHealthDiagnose();
        return;
      }
      if (fixAction === "clear-safe-next") {
        const saved = await themePreview.safety("next", false);
        if (field("safe-next") && saved) field("safe-next").checked = Boolean(saved.next);
        await runHealthDiagnose();
        return;
      }
      if (fixAction === "retry-skin") {
        await themePreview.retrySkin();
        await runHealthDiagnose();
        return;
      }
      if (fixAction === "launch-client") {
        if (maintenanceDialog.open) maintenanceDialog.close();
        await themePreview.launch();
        return;
      }
      if (fixAction === "goto-launch" || fixAction === "goto-overlay") {
        if (maintenanceDialog.open) maintenanceDialog.close();
        showPage("startup");
        return;
      }
      if (fixAction === "restart-overlay") {
        const ov = await themePreview.maintenance("restart-overlay");
        if (ov) renderBootOverlayState(ov);
        await runHealthDiagnose();
        return;
      }
      if (fixAction === "enable-overlay") {
        const ov = await themePreview.bootOverlay("set", { enabled: true });
        if (ov) renderBootOverlayState(ov);
        await runHealthDiagnose();
        return;
      }
      if (fixAction === "set-balanced") {
        const state = await themePreview.performanceMode("balanced");
        if (state && field("perf-mode")) {
          field("perf-mode").value = state.mode;
          document.body.classList.toggle("eco-mode", Boolean(state.eco));
          if (field("perf-note")) field("perf-note").textContent = "已保存，完全退出并重开工作台后切换解码设置。";
        }
        await runHealthDiagnose();
      }
    }

    async function runHealthDiagnose() {
      const btn = field("health-diagnose");
      const list = field("health-checks");
      const tip = field("health-advice");
      if (!btn || !list) return;
      btn.disabled = true;
      const prevText = btn.textContent;
      btn.textContent = "正在体检…";
      tip.textContent = "正在逐项检查客户端、签名、调试端口与贴窗守护…";
      try {
        const result = await themePreview.maintenance("diagnose");
        if (!result || !Array.isArray(result.items)) throw new Error("Diagnose failed");
        const statusLabels = { ok: "正常", warn: "注意", fail: "异常" };
        list.replaceChildren(...result.items.map((item) => {
          const li = document.createElement("li");
          li.className = "health-check-item";
          const main = document.createElement("div");
          main.className = "health-check-main";
          const head = document.createElement("div");
          head.className = "health-check-head";
          const title = document.createElement("strong");
          title.textContent = item.label;
          const badge = document.createElement("span");
          badge.className = "health-check-badge";
          badge.dataset.status = item.status || "warn";
          badge.textContent = statusLabels[item.status] || "注意";
          head.append(title, badge);
          const detail = document.createElement("p");
          detail.className = "health-check-detail";
          detail.textContent = item.detail || "";
          main.append(head, detail);
          li.append(main);
          if (item.fixAction) {
            const fixBtn = document.createElement("button");
            fixBtn.type = "button";
            fixBtn.className = "health-check-fix";
            fixBtn.textContent = item.fixLabel || "快捷处理";
            fixBtn.addEventListener("click", run(() => applyHealthFix(item.fixAction)));
            li.append(fixBtn);
          }
          return li;
        }));
        list.hidden = false;
        const { ok = 0, warn = 0, fail = 0 } = result.summary || {};
        const parts = [ok + " 项正常"];
        if (warn) parts.push(warn + " 项需关注");
        if (fail) parts.push(fail + " 项异常");
        tip.textContent = "体检完成：" + parts.join(" · ");
      } catch {
        tip.textContent = "运行体检失败，请稍后重试。";
      } finally {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    }

    field("health-diagnose")?.addEventListener("click", run(runHealthDiagnose));
    field("health-refresh").addEventListener("click", run(refreshHealth));
    field("health-export").addEventListener("click", run(async () => {
      field("health-advice").textContent = await themePreview.maintenance("export-health") ? "已保存脱敏报告。" : "未保存报告。";
    }));
    field("maintenance-open").addEventListener("click", run(async () => {
      if (field("health-checks")) {
        field("health-checks").hidden = true;
        field("health-checks").replaceChildren();
      }
      void refreshHealth();
      const info = await themePreview.maintenance("info");
      if (!info) throw new Error("Maintenance unavailable");
      field("maintenance-version").textContent = `星幕皮肤工作台 ${info.version}`;
      field("maintenance-path").textContent = info.folder;
      field("export-diagnostics").hidden = !info.hasDiagnostics;
      if (field("open-crash-log")) field("open-crash-log").hidden = !info.hasCrashLog;
      field("open-release").hidden = false;
      latestDownloadAsset = null;
      if (field("download-update")) field("download-update").hidden = true;
      if (field("run-update-installer")) field("run-update-installer").hidden = true;
      maintenanceState.textContent = "";
      const notesBox = field("release-notes-box");
      if (notesBox) {
        notesBox.hidden = true;
        notesBox.open = false;
      }
      if (field("release-notes-body")) field("release-notes-body").textContent = "";
      if (cachedUpdateResult?.state === "available") renderUpdateResult(cachedUpdateResult);
      if (!maintenanceDialog.open) maintenanceDialog.showModal();
    }));
    field("data-folder").addEventListener("click", run(async () => {
      if (!await themePreview.maintenance("folder")) maintenanceState.textContent = "无法打开数据目录。";
    }));
    field("export-diagnostics").addEventListener("click", run(async () => {
      maintenanceState.textContent = await themePreview.maintenance("diagnostics") ? "已导出诊断。" : "未导出诊断。";
    }));
    field("open-crash-log")?.addEventListener("click", run(async () => {
      const res = await themePreview.maintenance("crash-log");
      if (!res?.ok) {
        maintenanceState.textContent = res?.empty ? "暂无异常错误日志。" : `无法打开错误日志：${res?.error || "未知错误"}`;
        return;
      }
      maintenanceState.textContent = "已在默认编辑器打开脱敏错误日志。";
    }));
    field("download-update")?.addEventListener("click", run(async () => {
      if (!latestDownloadAsset) return;
      if (field("run-update-installer")) field("run-update-installer").hidden = true;
      maintenanceState.textContent = "正在连接 GitHub 下载新版安装包…";
      const res = await themePreview.maintenance("download-update", latestDownloadAsset);
      if (res?.canceled) {
        maintenanceState.textContent = "已取消下载。";
        return;
      }
      if (res?.ok) {
        const hashTip = res.actualSha256 ? ` · SHA-256 ${res.actualSha256.slice(0, 12)}…` : "";
        maintenanceState.textContent = res.verifiedSha256
          ? `新版安装包已下载并通过 SHA-256 校验${hashTip}。`
          : `新版安装包已下载完成${hashTip}（未提供官方哈希，已打开下载目录，请手动核验后安装）。`;
        if (field("run-update-installer")) field("run-update-installer").hidden = !res.canRunInstaller;
        return;
      }
      maintenanceState.textContent = res?.error || "下载新版失败，可点击「打开发行页」前往浏览器下载。";
    }));
    field("run-update-installer")?.addEventListener("click", run(async () => {
      const res = await themePreview.maintenance("run-installer");
      if (!res?.ok) {
        maintenanceState.textContent = res?.error || "无法启动安装程序，请在下载目录手动打开。";
        return;
      }
      maintenanceState.textContent = "已启动安装程序，工作台即将自动退出以配合覆盖安装…";
    }));
    field("open-release").addEventListener("click", run(() => themePreview.maintenance("release")));
    field("check-update").addEventListener("click", run(async () => {
      maintenanceState.textContent = "正在检查更新…";
      const notesBox = field("release-notes-box");
      if (notesBox) notesBox.hidden = true;
      try {
        const result = await themePreview.maintenance("check");
        if (result?.state === "available" || result?.state === "current") cachedUpdateResult = result;
        renderUpdateResult(result);
      } catch {
        maintenanceState.textContent = "无法连接发布仓库，请稍后重试。";
      }
    }));

    return {
      checkUpdateSilently,
      refreshHealth,
      runHealthDiagnose
    };
  };
})(globalThis);
