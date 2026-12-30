"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function createConfigStore({ configPath, defaultConfig, onSave }) {
  const backupPath = configPath + ".last-good";
  let recovery = "";
  let cachedParsed = null;
  let cachedSignature = "";

  function statSignature(file) {
    try {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat ? `${stat.mtimeMs}:${stat.size}` : "missing";
    } catch {
      return "error";
    }
  }

  function readConfigFile(file) {
    try {
      const value = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!value || typeof value !== "object" || Array.isArray(value) ||
          ["audio", "skin"].some((key) => value[key] != null &&
            (typeof value[key] !== "object" || Array.isArray(value[key])))) {
        return { invalid: true };
      }
      return { value };
    } catch (error) {
      return { invalid: error.code !== "ENOENT" };
    }
  }

  function writeConfigFile(file, value) {
    const staged = file + "." + crypto.randomUUID() + ".tmp";
    try {
      fs.writeFileSync(staged, JSON.stringify(value, null, 2), { encoding: "utf8", flag: "wx" });
      fs.renameSync(staged, file);
    } catch (error) {
      try { fs.unlinkSync(staged); } catch {}
      throw error;
    }
  }

  function mergeWithDefaults(parsed) {
    const src = parsed || {};
    return {
      ...defaultConfig,
      ...src,
      audio: { ...defaultConfig.audio, ...(src.audio || {}) },
      skin: { ...defaultConfig.skin, ...(src.skin || {}) }
    };
  }

  function load() {
    const sig = statSignature(configPath);
    if (cachedParsed !== null && sig === cachedSignature) {
      return mergeWithDefaults(cachedParsed);
    }
    const primary = readConfigFile(configPath);
    const fallback = primary.value ? null : readConfigFile(backupPath).value;
    if (fallback) recovery = "backup";
    else if (primary.invalid) recovery = "defaults";
    cachedParsed = primary.value || fallback || {};
    cachedSignature = sig;
    return mergeWithDefaults(cachedParsed);
  }

  function save(partial = {}) {
    const current = load();
    const next = {
      ...current,
      ...partial,
      audio: { ...current.audio, ...(partial.audio || {}) },
      skin: { ...current.skin, ...(partial.skin || {}) }
    };
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const primary = readConfigFile(configPath);
    if (primary.invalid) {
      fs.copyFileSync(configPath, configPath + "." + crypto.randomUUID() + ".damaged", fs.constants.COPYFILE_EXCL);
    }
    if (primary.value || !readConfigFile(backupPath).value) {
      writeConfigFile(backupPath, primary.value || next);
    }
    writeConfigFile(configPath, next);
    cachedParsed = next;
    cachedSignature = statSignature(configPath);
    if (typeof onSave === "function") onSave(mergeWithDefaults(next));
    return mergeWithDefaults(next);
  }

  function getRecovery() {
    return recovery;
  }

  function invalidate() {
    cachedParsed = null;
    cachedSignature = "";
  }

  return { load, save, getRecovery, invalidate };
}

module.exports = { createConfigStore };
