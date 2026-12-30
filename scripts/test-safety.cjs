"use strict";
const assert=require("node:assert/strict");
const fs=require("fs"),path=require("path");
const {owner,validPublisher,recovery,verifyPort}=require("../electron/client-safety");
const {matchesMediaSignature}=require("../electron/media-manager");

assert(matchesMediaSignature(".png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])));
assert(matchesMediaSignature(".jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0])));
assert(matchesMediaSignature(".webp", Buffer.from("RIFF\x00\x00\x00\x00WEBP", "latin1")));
assert(matchesMediaSignature(".gif", Buffer.from("GIF89a\x01\x00", "latin1")));
assert(matchesMediaSignature(".bmp", Buffer.from("BM\x00\x00", "latin1")));
assert(matchesMediaSignature(".mp4", Buffer.from("\x00\x00\x00\x18ftypmp42", "latin1")));
assert(matchesMediaSignature(".webm", Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f])));
assert(!matchesMediaSignature(".png", Buffer.from("not really a png file")));
assert(!matchesMediaSignature(".mp4", Buffer.from("<html>fake</html>")));
const dir=fs.mkdtempSync(path.join(require("os").tmpdir(),"starveil-test-"));
const row="TCP 127.0.0.1:9229 0.0.0.0:0 LISTENING 12345";
assert.equal(owner(row,9229),12345);
for(const bad of ["",row.replace("127.0.0.1","0.0.0.0"),row+"\n"+row,row.replace("9229","9230")])
  assert.throws(()=>owner(bad,9229),{code:"CLIENT_UNTRUSTED"});
assert(validPublisher('CN="OpenAI OpCo, LLC", O="OpenAI OpCo, LLC"'));
for(const bad of ["","CN=OpenAI Other","CN=Unknown, O=OpenAI"]) assert(!validPublisher(bad));
assert(!recovery(dir).safe);
assert(!recovery(dir).safe);
const recovered=recovery(dir);
assert(recovered.safe);
recovered.state.cleanup=true;
recovered.state.next=true;
recovered.healthy();
assert(recovery(dir).safe);
const normal=recovery(dir);
assert(!normal.safe && normal.state.cleanup);
normal.healthy();
assert(recovery(dir,true).safe);
fs.unlinkSync(path.join(dir,"startup-safety.json"));
fs.rmdirSync(dir);
(async()=>{
  let httpRequests=0;
  const server=require("http").createServer((_,res)=>{httpRequests++;res.end("[]");});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  try {
    const port=server.address().port;
    const cdp=require("../electron/cdp-client");
    await assert.rejects(verifyPort(port),{code:"CLIENT_UNTRUSTED"});
    await assert.rejects(cdp.fetchTargets(port),{code:"CLIENT_UNTRUSTED"});
    assert.equal(httpRequests, 0, "fetchTargets must verifyPort before sending HTTP request");
    cdp.blockConnections();
    await assert.rejects(cdp.fetchTargets(port),/连接已禁用/);
  } finally {server.close();}
  console.log("PASS recovery, safety preference, blocked CDP, pre-verified CDP order, media magic bytes, and publisher checks");
})().catch(err=>{console.error(err);process.exitCode=1});
