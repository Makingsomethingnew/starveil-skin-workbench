"use strict";

(() => {
  const VIDEO_MAP = {
    original: "../assets/startup-video.mp4",
    alternate: "../assets/startup-video-alternate.mp4"
  };

  const params = new URLSearchParams(window.location.search);
  const key = params.get("video") === "alternate" ? "alternate" : "original";
  const video = document.getElementById("smoke-video");
  if (!video) return;

  video.src = VIDEO_MAP[key];
  video.muted = params.get("muted") === "1";
  video.play().catch(() => {});

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") window.close();
  });
})();
