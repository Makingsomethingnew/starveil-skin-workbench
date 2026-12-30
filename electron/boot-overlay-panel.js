(function (root) {
  "use strict";

  function deriveOverlayAppList(cfg, explicitAllApps) {
    if (Array.isArray(explicitAllApps) && explicitAllApps.length) return explicitAllApps;
    const builtinMeta = [
      { id: "codex", label: "Codex / ChatGPT", processLabel: "chatgpt / codex", defaultWelcome: "Welcome to GPT World" },
      { id: "gemini", label: "Gemini (Antigravity)", processLabel: "antigravity", defaultWelcome: "Welcome to Gemini World" },
      { id: "deepseek", label: "DeepSeek Harness", processLabel: "deepseekharness", defaultWelcome: "Welcome to DeepSeek World" },
      { id: "claude", label: "Claude", processLabel: "claude", defaultWelcome: "Welcome to Claude World" }
    ];
    const builtins = builtinMeta.map((meta) => {
      const ov = cfg.appSettings?.[meta.id] || {};
      return {
        id: meta.id,
        label: meta.label,
        processLabel: meta.processLabel,
        isCustom: false,
        enabled: Boolean(cfg.apps?.[meta.id]),
        videoMode: ov.videoMode || "global",
        videoPath: ov.videoPath || "",
        videoName: ov.videoName || "",
        welcomeText: ov.welcomeText !== undefined ? ov.welcomeText : meta.defaultWelcome,
        backdrop:ov.backdrop,backdropOpacity:ov.backdropOpacity,
        speed: ov.speed || 0,
        volume: typeof ov.volume === "number" ? ov.volume : null
      };
    });
    const customs = (Array.isArray(cfg.customApps) ? cfg.customApps : []).map((item) => ({
      ...item,
      isCustom: true,
      processLabel: (item.processName || "") + ".exe"
    }));
    return [...builtins, ...customs];
  }

  function summarizeOverlayAppBadges(appItem, cfg) {
    const badges = [];
    if (appItem.videoMode === "original") badges.push("动画 1");
    else if (appItem.videoMode === "alternate") badges.push("动画 2");
    else if (appItem.videoMode === "custom") badges.push(appItem.videoName ? `专属：${appItem.videoName}` : "专属视频");

    if (cfg.welcomeTitleEnabled !== false && appItem.welcomeText) {
      badges.push("欢迎语");
    }
    if (typeof appItem.volume === "number") {
      badges.push(appItem.volume === 0 ? "独立静音" : `音量 ${appItem.volume}%`);
    }
    return badges;
  }

  /**
   * Initialize the multi-app native boot overlay configuration and event-log panel controller.
   */
  root.createBootOverlayPanel = function createBootOverlayPanel({
    field,
    run,
    syncRangeProgress,
    setStartupStatus,
    summarizeOverlayEvents,
    bootOverlayApi
  }) {
    let lastBootOverlayState = null;
    const expandedOverlayApps = new Set();

    function initQuietHoursSelects() {
      for (const id of ["boot-overlay-quiet-start", "boot-overlay-quiet-end"]) {
        const select = field(id);
        if (!select || select.options.length > 0) continue;
        for (let h = 0; h < 24; h++) {
          const opt = document.createElement("option");
          opt.value = String(h);
          opt.textContent = String(h).padStart(2, "0") + ":00";
          select.append(opt);
        }
      }
    }
    initQuietHoursSelects();

    async function refreshBootOverlay() {
      const state = await bootOverlayApi("get");
      if (state) renderBootOverlayState(state);
      return state;
    }

    async function updateBootOverlay(patch, statusText) {
      try {
        const next = await bootOverlayApi("set", patch);
        if (next) renderBootOverlayState(next);
        if (statusText) setStartupStatus(statusText);
      } catch {
        await refreshBootOverlay().catch(() => {});
        setStartupStatus("保存贴窗守护设置失败。");
      }
    }

    function inspectPreviewOutcomeFeedback(state, appItem, requestedAt) {
      const latest = Array.isArray(state?.recentEvents)
        ? state.recentEvents.find((ev) => ev.appId === appItem.id && Number(ev.ts) >= requestedAt - 1500)
        : null;
      if (!latest) return;
      if (latest.outcome === "preview_minimized") {
        setStartupStatus(`「${appItem.label}」窗口当前已最小化，请先还原窗口后再点「贴窗预览」。`);
      } else if (latest.outcome === "preview_not_running") {
        setStartupStatus(`未检测到正在运行的「${appItem.label}」可见窗口，请先打开对应软件再预览。`);
      } else if (latest.outcome === "preview_no_video") {
        setStartupStatus(`「${appItem.label}」绑定的开屏视频不可用，请重新选择或还原内置视频。`);
      }
    }

    function renderBootOverlayApps(state) {
      const container = field("boot-overlay-apps");
      if (!container || !state?.config) return;
      const cfg = state.config;
      const appList = deriveOverlayAppList(cfg, state.allApps);
      container.replaceChildren(...appList.map((appItem) => {
        const card = document.createElement("div");
        card.className = "boot-overlay-app-card";

        const row = document.createElement("div");
        row.className = "boot-overlay-app-row";

        const main = document.createElement("div");
        main.className = "boot-overlay-app-main";

        const toggleLabel = document.createElement("label");
        toggleLabel.className = "checkbox-label switch-label";
        const toggle = document.createElement("input");
        toggle.type = "checkbox";
        toggle.checked = Boolean(appItem.enabled);
        toggle.addEventListener("change", () => {
          if (appItem.isCustom) {
            void updateBootOverlay({ appPatch: { id: appItem.id, patch: { enabled: toggle.checked } } }, "已更新自定义应用监听设置。");
          } else {
            void updateBootOverlay({ apps: { [appItem.id]: toggle.checked } }, "已更新目标应用监听设置。");
          }
        });
        toggleLabel.append(toggle, " ", appItem.label);
        main.append(toggleLabel);

        const meta = document.createElement("div");
        meta.className = "boot-overlay-app-meta";
        const procSpan = document.createElement("span");
        procSpan.textContent = appItem.isCustom ? `进程 ${appItem.processLabel}` : appItem.processLabel;
        meta.append(procSpan);
        for (const badgeText of summarizeOverlayAppBadges(appItem, cfg)) {
          const badge = document.createElement("span");
          badge.className = "boot-overlay-app-badge";
          badge.textContent = badgeText;
          meta.append(badge);
        }
        main.append(meta);

        const actions = document.createElement("div");
        actions.className = "boot-overlay-app-actions";

        const expanded = expandedOverlayApps.has(appItem.id);
        const configBtn = document.createElement("button");
        configBtn.type = "button";
        configBtn.className = "boot-overlay-config-btn ghost";
        configBtn.textContent = "自定义";
        configBtn.setAttribute("aria-expanded", String(expanded));

        const previewBtn = document.createElement("button");
        previewBtn.type = "button";
        previewBtn.className = "boot-overlay-preview-btn";
        previewBtn.textContent = "贴窗预览";
        previewBtn.addEventListener("click", run(async () => {
          const requestedAt = Date.now();
          const res = await bootOverlayApi("preview", appItem.id);
          if (!res || res.error) {
            setStartupStatus(res?.error || "贴窗预览失败。");
            return;
          }
          renderBootOverlayState(res);
          setStartupStatus(`已向「${res.appLabel || appItem.label}」发送贴窗预览请求…`);
          setTimeout(() => {
            void refreshBootOverlay()
              .then((latestState) => inspectPreviewOutcomeFeedback(latestState, appItem, requestedAt))
              .catch(() => {});
          }, 700);
        }));

        actions.append(configBtn, previewBtn);

        if (appItem.isCustom) {
          const removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "boot-overlay-remove-btn ghost";
          removeBtn.textContent = "移除";
          removeBtn.addEventListener("click", run(async () => {
            expandedOverlayApps.delete(appItem.id);
            const res = await bootOverlayApi("remove-custom-app", appItem.id);
            if (res) renderBootOverlayState(res);
            setStartupStatus(`已移除自定义监听应用「${appItem.label}」。`);
          }));
          actions.append(removeBtn);
        }

        row.append(main, actions);

        const drawer = document.createElement("div");
        drawer.className = "boot-overlay-app-drawer";
        drawer.hidden = !expanded;

        configBtn.addEventListener("click", () => {
          const nextExpanded = drawer.hidden;
          drawer.hidden = !nextExpanded;
          configBtn.setAttribute("aria-expanded", String(nextExpanded));
          if (nextExpanded) expandedOverlayApps.add(appItem.id);
          else expandedOverlayApps.delete(appItem.id);
        });

        const videoField = document.createElement("div");
        videoField.className = "boot-overlay-app-field";
        const videoFieldLabel = document.createElement("span");
        videoFieldLabel.textContent = "专属开屏视频";
        const videoRow = document.createElement("div");
        videoRow.className = "boot-overlay-app-video-row";
        const videoSelect = document.createElement("select");
        videoSelect.setAttribute("aria-label", `${appItem.label} 专属开屏视频`);
        const videoOpts = [
          ["global", "跟随全局默认视频"],
          ["original", "内置动画 1"],
          ["alternate", "内置动画 2"]
        ];
        if (appItem.videoMode === "custom" && appItem.videoPath) {
          videoOpts.push(["custom", `专属：${appItem.videoName || "自定义视频"}`]);
        }
        for (const [val, text] of videoOpts) {
          const opt = document.createElement("option");
          opt.value = val;
          opt.textContent = text;
          videoSelect.append(opt);
        }
        videoSelect.value = appItem.videoMode || "global";
        videoSelect.addEventListener("change", () => {
          if (videoSelect.value === "custom") return;
          void updateBootOverlay(
            { appPatch: { id: appItem.id, patch: { videoMode: videoSelect.value } } },
            `已更新「${appItem.label}」开屏视频。`
          );
        });
        const pickAppVideoBtn = document.createElement("button");
        pickAppVideoBtn.type = "button";
        pickAppVideoBtn.textContent = "选本地视频";
        pickAppVideoBtn.addEventListener("click", run(async () => {
          const res = await bootOverlayApi("pick-app-video", appItem.id);
          if (!res) return;
          if (res.error) {
            setStartupStatus(res.error);
            return;
          }
          renderBootOverlayState(res);
          setStartupStatus(`已为「${appItem.label}」设置专属开屏视频。`);
        }));
        videoRow.append(videoSelect, pickAppVideoBtn);
        videoField.append(videoFieldLabel, videoRow);

        const welcomeField = document.createElement("label");
        welcomeField.className = "boot-overlay-app-field";
        welcomeField.textContent = "开屏动态欢迎语（留空则不显示）";
        const welcomeInput = document.createElement("input");
        welcomeInput.type = "text";
        welcomeInput.maxLength = 64;
        welcomeInput.placeholder = "例如 Welcome to GPT World";
        welcomeInput.value = appItem.welcomeText || "";
        const saveWelcome = () => {
          const clean = welcomeInput.value.replace(/[\r\n\0]+/g, " ").trim();
          if (clean !== (appItem.welcomeText || "")) {
            void updateBootOverlay(
              { appPatch: { id: appItem.id, patch: { welcomeText: clean } } },
              `已保存「${appItem.label}」欢迎语。`
            );
          }
        };
        welcomeInput.addEventListener("change", saveWelcome);
        welcomeField.append(welcomeInput);

        const volField = document.createElement("div");
        volField.className = "boot-overlay-app-vol-row";
        const volOverrideLabel = document.createElement("label");
        volOverrideLabel.className = "checkbox-label switch-label";
        const volOverrideCb = document.createElement("input");
        volOverrideCb.type = "checkbox";
        const hasCustomVol = typeof appItem.volume === "number";
        volOverrideCb.checked = hasCustomVol;
        volOverrideLabel.append(volOverrideCb, " 为此应用单独覆盖音量");

        const volSliderWrap = document.createElement("div");
        volSliderWrap.className = "boot-overlay-app-vol-slider";
        volSliderWrap.hidden = !hasCustomVol;
        const volValSpan = document.createElement("output");
        const initVol = hasCustomVol ? appItem.volume : (cfg.volume ?? 85);
        volValSpan.textContent = initVol + "%";
        const volLabelRow = document.createElement("div");
        volLabelRow.className = "boot-overlay-video-head";
        const volTitle = document.createElement("span");
        volTitle.textContent = "应用独立音量";
        volLabelRow.append(volTitle, volValSpan);
        const appVolSlider = document.createElement("input");
        appVolSlider.type = "range";
        appVolSlider.min = "0";
        appVolSlider.max = "100";
        appVolSlider.value = String(initVol);
        syncRangeProgress(appVolSlider);
        appVolSlider.addEventListener("input", () => {
          volValSpan.textContent = appVolSlider.value + "%";
          syncRangeProgress(appVolSlider);
        });
        appVolSlider.addEventListener("change", () => {
          void updateBootOverlay(
            { appPatch: { id: appItem.id, patch: { volume: Number(appVolSlider.value) } } },
            `已设置「${appItem.label}」独立音量为 ${appVolSlider.value}%。`
          );
        });
        volOverrideCb.addEventListener("change", () => {
          if (volOverrideCb.checked) {
            const nextVol = Number(appVolSlider.value);
            volSliderWrap.hidden = false;
            syncRangeProgress(appVolSlider);
            void updateBootOverlay(
              { appPatch: { id: appItem.id, patch: { volume: nextVol } } },
              `已为「${appItem.label}」启用独立音量。`
            );
          } else {
            volSliderWrap.hidden = true;
            void updateBootOverlay(
              { appPatch: { id: appItem.id, patch: { volume: null } } },
              `「${appItem.label}」已恢复跟随全局音量。`
            );
          }
        });
        volSliderWrap.append(volLabelRow, appVolSlider);
        volField.append(volOverrideLabel, volSliderWrap);

        const speedField = document.createElement("label");
        speedField.className = "boot-overlay-app-field";
        const speedSelect = document.createElement("select");
        for (const value of [0, 50, 75, 100, 125, 150, 175, 200]) {
          speedSelect.add(new Option(value ? value / 100 + "×" : "跟随全局", String(value)));
        }
        speedSelect.value = String(appItem.speed || 0);
        speedSelect.onchange = () => updateBootOverlay({appPatch:{id:appItem.id,patch:{speed:Number(speedSelect.value)}}}, "已保存应用播放速度。");
        speedField.append("播放速度",speedSelect);
        function selectFor(key,label,choices,fallback) {
          const el=document.createElement("label"), input=document.createElement("select");
          el.className="boot-overlay-app-field";
          for(const [id,text] of choices) input.add(new Option(text,String(id)));
          input.value=String(appItem[key] || fallback);
          input.onchange=()=>updateBootOverlay({appPatch:{id:appItem.id,patch:{[key]:key==="backdrop"?input.value:Number(input.value)}}},"已更新此应用的动态背景。");
          el.append(label,input);return el;
        }
        drawer.append(videoField,welcomeField,volField,speedField,
          selectFor("backdrop","播完后的动态背景",[["global","跟随全局"],["off","关闭"],["vignette","中心暗角"],["dark-veil","柔光遮罩"],["uniform","均匀叠加"]],"global"),
          selectFor("backdropOpacity","动态背景不透明度",[[0,"跟随全局"],...[5,10,15,20,25,30,35,40].map(v=>[v,v+"%"])],0));
        card.append(row, drawer);
        return card;
      }));
    }

    function renderOverlayEvents(state) {
      const listEl = field("overlay-events-list");
      const emptyEl = field("overlay-events-empty");
      const summaryEl = field("overlay-events-summary");
      if (!listEl || !emptyEl) return;
      const events = Array.isArray(state?.recentEvents) ? state.recentEvents : [];
      emptyEl.hidden = events.length > 0;
      if (summaryEl) {
        if (events.length > 0) {
          const stats = summarizeOverlayEvents(events);
          field("overlay-stat-total").textContent = `${stats.total} 次`;
          field("overlay-stat-outcomes").textContent = `${stats.completed} / ${stats.skipped}`;
          field("overlay-stat-avg").textContent = stats.avgDurationMs ? `${(stats.avgDurationMs / 1000).toFixed(1)}s` : "—";
          field("overlay-stat-failed").textContent = `${stats.failed} 次`;
          const failedCard = field("overlay-stat-failed-card");
          if (failedCard) {
            if (stats.failed > 0) failedCard.dataset.warn = "true";
            else delete failedCard.dataset.warn;
          }
          summaryEl.hidden = false;
        } else {
          summaryEl.hidden = true;
        }
      }
      const appLabels = new Map((state?.allApps || []).map((item) => [item.id, item.label]));
      const outcomeNames = {
        completed: "完整播完",
        skipped: "手动跳过",
        ambient: "转入氛围背景",
        failed: "播放失败",
        preview_minimized: "窗口已最小化",
        preview_not_running: "未检测到运行窗口",
        preview_no_video: "视频素材不可用"
      };
      listEl.replaceChildren(...events.map((ev) => {
        const li = document.createElement("li");
        li.className = "overlay-event-item";

        const main = document.createElement("div");
        main.className = "overlay-event-main";
        const appTitle = document.createElement("strong");
        appTitle.textContent = appLabels.get(ev.appId) || ev.appId;
        const outcomeBadge = document.createElement("span");
        outcomeBadge.className = "overlay-event-badge";
        outcomeBadge.textContent = outcomeNames[ev.outcome] || ev.outcome;
        const videoSpan = document.createElement("span");
        videoSpan.textContent = ev.video || (ev.outcome.startsWith("preview_") ? "预览请求" : "默认视频");
        main.append(appTitle, outcomeBadge, videoSpan);

        const meta = document.createElement("span");
        meta.className = "overlay-event-meta tabular-nums";
        const timeStr = ev.ts ? new Date(ev.ts).toLocaleTimeString("zh-CN", { hour12: false }) : "—";
        const durStr = ev.durationMs > 0 ? `${(ev.durationMs / 1000).toFixed(1)}s` : "—";
        meta.textContent = `${timeStr} · ${durStr}${ev.muted ? " · 静音" : ""}`;
        if (ev.timing) {
          const [first,stalls,buffer,tick,hold]=ev.timing;
          meta.textContent += first < 0 ? " · 未起播" : " · 起播 "+first+" ms · 停顿 "+stalls+" 次";
          meta.title="缓冲约 "+buffer+" ms · 最大调度间隔 "+tick+" ms · 交接等待 "+hold+" ms。停顿按媒体时钟连续 250 ms 未前进统计，不代表丢帧数。";
        }

        li.append(main, meta);
        return li;
      }));
    }

    function renderBootOverlayState(state) {
      if (!state) return;
      const merged = { ...(lastBootOverlayState || {}), ...state };
      if (state.config && !state.allApps) {
        merged.allApps = deriveOverlayAppList(state.config);
      }
      lastBootOverlayState = merged;
      const cfg = merged.config;
      if (!cfg) return;

      field("boot-overlay-enabled").checked = cfg.enabled !== false;
      const welcomeEnabled = cfg.welcomeTitleEnabled !== false;
      field("boot-overlay-welcome-enabled").checked = welcomeEnabled;
      field("boot-overlay-welcome-group").hidden = !welcomeEnabled;
      field("boot-overlay-welcome-position").value = cfg.welcomePosition || "top";
      field("boot-overlay-fit-mode").value = cfg.fitMode || "smart";
      field("smart-finish").value=cfg.smartFinish?"smart":"full";
      field("boot-cooldown").value=String(cfg.cooldownSec||0);
      field("boot-overlay-random-video").checked = cfg.randomVideoEnabled === true;
      field("boot-overlay-max-duration").value = String(cfg.maxDurationSec ?? 0);
      field("boot-overlay-click-skip").checked = cfg.clickToSkip !== false;
      field("boot-overlay-progress-bar").checked = cfg.progressBar === true;
      field("boot-overlay-skip-fullscreen").checked = cfg.skipFullscreen !== false;
      field("boot-overlay-mute-meeting").checked = cfg.muteOnMeeting === true;

      const qh = cfg.quietHours || { enabled: false, startHour: 23, endHour: 7 };
      field("boot-overlay-quiet-enabled").checked = qh.enabled === true;
      field("boot-overlay-quiet-group").hidden = qh.enabled !== true;
      field("boot-overlay-quiet-start").value = String(qh.startHour ?? 23);
      field("boot-overlay-quiet-end").value = String(qh.endHour ?? 7);

      field("boot-overlay-keep-ambient").checked = cfg.keepAmbientBackground === true;
      field("boot-overlay-ambient-group").hidden = cfg.keepAmbientBackground !== true;
      field("boot-overlay-ambient-style").value = cfg.ambientStyle || "vignette";
      field("boot-overlay-ambient-skip-codex").checked = cfg.ambientSkipCodex !== false;

      const opInput = field("boot-overlay-ambient-opacity");
      const opVal = String(cfg.ambientOpacity ?? 12);
      opInput.value = opVal;
      field("boot-overlay-ambient-opacity-value").textContent = opVal + "%";
      syncRangeProgress(opInput);

      const volInput = field("boot-overlay-volume");
      const volVal = String(cfg.volume ?? 85);
      volInput.value = volVal;
      field("boot-overlay-volume-value").textContent = volVal + "%";
      syncRangeProgress(volInput);

      renderBootOverlayApps(merged);
      renderOverlayEvents(merged);

      const hint = field("boot-overlay-hint");
      if (hint) {
        if (merged.exeAvailable === false) {
          hint.dataset.status = "warn";
          hint.textContent = "未找到原生贴窗程序 StarveilBootOverlay.exe，请先执行构建。";
        } else if (merged.videoFallbackNotice) {
          hint.dataset.status = "warn";
          hint.textContent = merged.videoFallbackNotice;
        } else if (merged.daemonCrashNotice) {
          hint.dataset.status = "warn";
          hint.textContent = merged.daemonCrashNotice;
        } else {
          delete hint.dataset.status;
          const quietTip = merged.quietActiveNow ? " · 当前处于夜间静音时段" : "";
          const mutedTip = cfg.muted === true ? " · 已临时静音（可在托盘恢复）" : "";
          if (merged.daemonRunning) {
            hint.textContent = `贴窗守护运行中 · 直接打开已勾选软件即可自动播放开机动画${quietTip}${mutedTip}`;
          } else if (!cfg.enabled) {
            hint.textContent = `后台无感贴窗已暂停${mutedTip} · 仍可点击右侧「贴窗预览」临时测试`;
          } else {
            hint.textContent = `请至少勾选一个目标应用以开启后台无感贴窗监听。${mutedTip}`;
          }
        }
      }
    }

    field("boot-overlay-enabled")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      void updateBootOverlay({ enabled: checked }, checked ? "已开启无感贴窗开机动画守护。" : "已暂停无感贴窗开机动画守护。");
    });
    field("boot-overlay-welcome-enabled")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      field("boot-overlay-welcome-group").hidden = !checked;
      void updateBootOverlay({ welcomeTitleEnabled: checked }, checked ? "已开启开屏原生动态欢迎语。" : "已关闭开屏动态欢迎语。");
    });
    field("boot-overlay-welcome-position")?.addEventListener("change", (event) => {
      void updateBootOverlay({ welcomePosition: event.currentTarget.value }, "已更新原生动态欢迎语位置。");
    });
    field("boot-overlay-fit-mode")?.addEventListener("change", (event) => {
      void updateBootOverlay({ fitMode: event.currentTarget.value }, "已更新开屏视频画面适配策略。");
    });
    field("smart-finish").onchange=e=>void updateBootOverlay({smartFinish:e.target.value==="smart"},"已保存动画时长设置。");
    field("boot-cooldown").onchange=e=>void updateBootOverlay({cooldownSec:Number(e.target.value)},"已保存启动冷却时间。");
    field("boot-overlay-random-video")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      void updateBootOverlay({ randomVideoEnabled: checked }, checked ? "已开启随机轮播开屏视频。" : "已关闭随机轮播，固定使用所选默认视频。");
    });
    field("boot-overlay-max-duration")?.addEventListener("change", (event) => {
      const sec = Number(event.currentTarget.value);
      void updateBootOverlay({ maxDurationSec: sec }, sec > 0 ? `开屏将在播放 ${sec} 秒后自动平滑淡出。` : "已切换为完整播放开屏视频。");
    });
    field("boot-overlay-click-skip")?.addEventListener("change", (event) => {
      void updateBootOverlay({ clickToSkip: event.currentTarget.checked }, "已保存开屏点击/Esc跳过设置。");
    });
    field("boot-overlay-progress-bar")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      void updateBootOverlay({ progressBar: checked }, checked ? "已开启开屏底部进度条指示。" : "已关闭开屏底部进度条。");
    });
    field("boot-overlay-skip-fullscreen")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      void updateBootOverlay({ skipFullscreen: checked }, checked ? "已开启全屏游戏/演示模式自动免打扰。" : "已关闭全屏免打扰。");
    });
    field("boot-overlay-mute-meeting")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      void updateBootOverlay({ muteOnMeeting: checked }, checked ? "已开启会议/录屏软件运行时自动静音开屏。" : "已关闭会议/录屏自动静音。");
    });
    field("boot-overlay-quiet-enabled")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      field("boot-overlay-quiet-group").hidden = !checked;
      void updateBootOverlay({ quietHours: { enabled: checked } }, checked ? "已启用夜间自动静音时段。" : "已关闭夜间自动静音时段。");
    });
    field("boot-overlay-quiet-start")?.addEventListener("change", (event) => {
      void updateBootOverlay({ quietHours: { startHour: Number(event.currentTarget.value) } }, "已更新夜间静音开始时间。");
    });
    field("boot-overlay-quiet-end")?.addEventListener("change", (event) => {
      void updateBootOverlay({ quietHours: { endHour: Number(event.currentTarget.value) } }, "已更新夜间静音结束时间。");
    });
    field("boot-overlay-keep-ambient")?.addEventListener("change", (event) => {
      const checked = event.currentTarget.checked;
      field("boot-overlay-ambient-group").hidden = !checked;
      void updateBootOverlay(
        { keepAmbientBackground: checked },
        checked ? "播完后将保留低透明度点击穿透动态背景。" : "播完后将平滑淡出并释放浮层内存。"
      );
    });
    field("boot-overlay-ambient-style")?.addEventListener("change", (event) => {
      void updateBootOverlay({ ambientStyle: event.currentTarget.value }, "已切换背景可读性遮罩模式。");
    });
    field("boot-overlay-ambient-skip-codex")?.addEventListener("change", (event) => {
      void updateBootOverlay({ ambientSkipCodex: event.currentTarget.checked }, "已保存 Codex 背景浮层策略。");
    });
    field("boot-overlay-ambient-opacity")?.addEventListener("input", () => {
      const slider = field("boot-overlay-ambient-opacity");
      field("boot-overlay-ambient-opacity-value").textContent = slider.value + "%";
      syncRangeProgress(slider);
    });
    field("boot-overlay-ambient-opacity")?.addEventListener("change", () => {
      void updateBootOverlay({ ambientOpacity: Number(field("boot-overlay-ambient-opacity").value) }, "已调整背景浮层透明度。");
    });
    field("boot-overlay-volume")?.addEventListener("input", () => {
      const slider = field("boot-overlay-volume");
      field("boot-overlay-volume-value").textContent = slider.value + "%";
      syncRangeProgress(slider);
    });
    field("boot-overlay-volume")?.addEventListener("change", () => {
      void updateBootOverlay({ volume: Number(field("boot-overlay-volume").value) }, "已调整全局贴窗开屏音量。");
    });
    field("boot-overlay-add-custom")?.addEventListener("click", run(async () => {
      const procInput = field("boot-overlay-custom-proc");
      const labelInput = field("boot-overlay-custom-label");
      const res = await bootOverlayApi("add-custom-app", {
        processName: procInput.value,
        label: labelInput.value
      });
      if (!res || res.error) {
        setStartupStatus(res?.error || "无法添加自定义进程。");
        return;
      }
      procInput.value = "";
      labelInput.value = "";
      renderBootOverlayState(res);
      setStartupStatus("已添加到无感贴窗监听列表。");
    }));
    field("boot-overlay-custom-proc")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        field("boot-overlay-add-custom")?.click();
      }
    });
    field("boot-overlay-pick-exe")?.addEventListener("click", run(async () => {
      const res = await bootOverlayApi("pick-custom-app");
      if (!res) return;
      if (res.error) {
        setStartupStatus(res.error);
        return;
      }
      renderBootOverlayState(res);
      setStartupStatus("已通过 EXE 添加到无感贴窗监听列表。");
    }));
    field("overlay-events-refresh")?.addEventListener("click", run(async () => {
      await refreshBootOverlay();
      setStartupStatus("已刷新无感贴窗近期触发记录。");
    }));
    field("overlay-events-clear")?.addEventListener("click", run(async () => {
      const res = await bootOverlayApi("clear-events");
      if (res) renderBootOverlayState(res);
      setStartupStatus("已清空无感贴窗触发记录。");
    }));

    return {
      renderBootOverlayState,
      refreshBootOverlay,
      updateBootOverlay
    };
  };
})(globalThis);
