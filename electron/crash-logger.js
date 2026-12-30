"use strict";

const nodeFs = require("fs");
const nodePath = require("path");

/**
 * Redact local user profile paths and control characters before writing crash diagnostics.
 */
function sanitizeLogText(text) {
  return String(text || "")
    .replace(/\0+/g, "")
    .replace(/[A-Za-z]:\\Users\\[^\\/\r\n\s]+/gi, "<USERPROFILE>")
    .replace(/\/(?:Users|home)\/[^/\r\n\s]+/g, "<HOME>");
}

function formatErrorEntry(source, errOrDetail) {
  const stamp = new Date().toISOString();
  let detail = "";
  if (errOrDetail instanceof Error) {
    detail = errOrDetail.stack || `${errOrDetail.name}: ${errOrDetail.message}`;
  } else if (errOrDetail && typeof errOrDetail === "object") {
    try {
      detail = JSON.stringify(errOrDetail);
    } catch {
      detail = String(errOrDetail);
    }
  } else {
    detail = String(errOrDetail || "Unknown error");
  }
  const cleanSource = sanitizeLogText(source || "main").replace(/[\r\n]+/g, " ").trim();
  const cleanDetail = sanitizeLogText(detail).trim().slice(0, 4000);
  return `[${stamp}] [${cleanSource}] ${cleanDetail}\n`;
}

/**
 * Create a rolling sanitized crash log writer with automatic size trimming.
 */
function createCrashLogger({ logPath, maxBytes = 64 * 1024, fs = nodeFs, path = nodePath }) {
  const keepBytes = Math.max(8 * 1024, Math.floor(maxBytes * 0.625));

  function hasLog() {
    try {
      return Boolean(fs.statSync(logPath, { throwIfNoEntry: false })?.isFile());
    } catch {
      return false;
    }
  }

  function record(source, errOrDetail) {
    try {
      const entry = formatErrorEntry(source, errOrDetail);
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      const stat = fs.statSync(logPath, { throwIfNoEntry: false });
      if (stat && stat.size + Buffer.byteLength(entry, "utf8") > maxBytes) {
        const raw = fs.readFileSync(logPath, "utf8");
        const tail = raw.slice(-keepBytes);
        const firstNewline = tail.indexOf("\n");
        const trimmed = firstNewline >= 0 ? tail.slice(firstNewline + 1) : tail;
        fs.writeFileSync(logPath, trimmed + entry, "utf8");
      } else {
        fs.appendFileSync(logPath, entry, "utf8");
      }
      return true;
    } catch {
      return false;
    }
  }

  return {
    logPath,
    hasLog,
    record
  };
}

module.exports = {
  sanitizeLogText,
  createCrashLogger
};
