"use strict";
const fs=require("node:fs/promises");
const path=require("node:path");
const assert=require("node:assert/strict");
const yauzl=require("yauzl");
const {writeLibraryBackup,readLibraryBackup}=require(process.env.STARVEIL_TEST_BACKUP || "../electron/theme-library-backup");
async function run() {
  const dir=await fs.mkdtemp(path.join(require("node:os").tmpdir(),"starveil-test-"));
  const output=path.join(dir,"library.json");
  const zipOutput=path.join(dir,"library.zip");
  const wallpaper=path.join(dir,"sample.webp");
  const bmpWallpaper=path.join(dir,"sample.bmp");
  const video=path.resolve(__dirname,"../assets/startup-video.mp4");
  const identity=x=>x;
  const preset={id:"sakura"};
  const item={name:"星幕",preset,wallpaper,favorite:true};
  const read=()=>readLibraryBackup(output,identity,identity);
  let ticks=0;
  const timer=setInterval(()=>ticks++,5);
  try {
    for(const size of [1,2,3,196607,196608,196609,12*1024*1024]) {
      const bytes=require("crypto").randomBytes(size);
      await fs.writeFile(wallpaper,bytes);
      const full=size>1000000?{wallpaper,video,compact:true}:null;
      const info=await writeLibraryBackup(output,[item,item,{...item,wallpaper:wallpaper+".png"}],null,identity,full);
      assert.deepEqual(info,{count:3,missing:1});
      const result=await read();
      assert.equal(result.media.length,1);
      assert.ok(bytes.equals(result.media[0].bytes));
      assert.equal(result.entries[1].wallpaper,0);
      if(full) {
        assert.ok(bytes.equals(result.workbench.wallpaper.bytes));
        assert.ok((await fs.readFile(video)).equals(result.workbench.video.bytes));
        assert.equal(result.workbench.preferences.compact,true);
      }
    }

    // Batch 3: v3 ZIP streaming full backup, deduplication, BMP compression & CRC tampering checks
    const zipBytes=require("crypto").randomBytes(2*1024*1024);
    await fs.writeFile(wallpaper,zipBytes);
    const bmp=Buffer.alloc(4096,0x2a);
    bmp.write("BM",0,"ascii");
    await fs.writeFile(bmpWallpaper,bmp);
    const jsonBench=path.join(dir,"bench.json");
    const zipItems=[item,item,{name:"BMP",preset,wallpaper:bmpWallpaper,favorite:false},{...item,wallpaper:wallpaper+".png"}];
    const fullCfg={wallpaper,video,extraFiles:[bmpWallpaper],compact:true};
    await writeLibraryBackup(jsonBench,zipItems,null,identity,fullCfg);
    const zipInfo=await writeLibraryBackup(zipOutput,zipItems,{preset:"frost"},identity,fullCfg);
    assert.deepEqual(zipInfo,{count:4,missing:1});
    const jsonStat=await fs.stat(jsonBench);
    const zipStat=await fs.stat(zipOutput);
    assert.ok(zipStat.size<jsonStat.size,"v3 ZIP backup must avoid Base64 bloat and be smaller than JSON");
    const zipParsed=await readLibraryBackup(zipOutput,identity,identity);
    assert.equal(zipParsed.media.length,2);
    assert.ok(zipBytes.equals(zipParsed.media[0].bytes));
    assert.ok(bmp.equals(zipParsed.media[1].bytes));
    assert.equal(zipParsed.entries[1].wallpaper,0);
    assert.equal(zipParsed.entries[3].missingWallpaper,true);
    assert.deepEqual(zipParsed.opacityPreset,{preset:"frost"});
    assert.ok(zipBytes.equals(zipParsed.workbench.wallpaper.bytes));
    assert.ok((await fs.readFile(video)).equals(zipParsed.workbench.video.bytes));
    assert.ok(bmp.equals(zipParsed.workbench.extras[0].bytes));
    assert.equal(zipParsed.workbench.preferences.compact,true);

    // Standard ZIP compliance check via yauzl
    const yauzlNames=[];
    const z=await yauzl.openPromise(zipOutput,{lazyEntries:true,validateEntrySizes:true});
    try {
      for await(const entry of z.eachEntry()) yauzlNames.push(entry.fileName);
    } finally { z.close(); }
    assert.ok(yauzlNames.includes("manifest.json")&&yauzlNames.includes("media/0.webp")&&yauzlNames.includes("workbench/video.mp4"));

    // Corrupt a payload byte inside the ZIP and ensure CRC-32 verification rejects it
    const tampered=await fs.readFile(zipOutput);
    tampered[60]^=0xff;
    const tamperedZip=path.join(dir,"tampered.zip");
    await fs.writeFile(tamperedZip,tampered);
    await assert.rejects(()=>readLibraryBackup(tamperedZip,identity,identity));
    await fs.unlink(tamperedZip).catch(()=>{});
    await fs.unlink(jsonBench).catch(()=>{});

    await fs.writeFile(output,"broken");
    await assert.rejects(read);
    await assert.rejects(writeLibraryBackup(output,Array(513).fill(item),null,identity,null));
    await assert.rejects(writeLibraryBackup(output,[item],null,identity,{video:wallpaper}));
    assert.equal(await fs.readFile(output,"utf8"),"broken");
    assert.equal((await fs.readdir(dir)).some(n=>n.endsWith(".tmp")),false);
    console.log("PASS backup v1/v2/v3 ZIP, size boundaries, missing, dedup, CRC check, corrupt input. Timer ticks:",ticks);
  } finally {
    clearInterval(timer);
    for(const file of [output,zipOutput,wallpaper,bmpWallpaper]) await fs.unlink(file).catch(()=>{});
    await fs.rmdir(dir);
  }
}
module.exports=run;
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1});
