const fs=require("node:fs"),assert=require("node:assert/strict"),path=require("node:path"),crypto=require("node:crypto");
const {createUpdateController,isAllowedReleaseDownloadUrl}=require("../electron/updater");
async function verify() {
 assert(isAllowedReleaseDownloadUrl("https://github.com/test/test/releases/download/v2/demo.exe","test/test"));
 assert(isAllowedReleaseDownloadUrl("https://objects.githubusercontent.com/github-production-release-asset/123","test/test"));
 assert(isAllowedReleaseDownloadUrl("https://release-assets.githubusercontent.com/some/asset.exe","test/test"));
 assert(!isAllowedReleaseDownloadUrl("http://objects.githubusercontent.com/some/asset.exe","test/test"));
 assert(!isAllowedReleaseDownloadUrl("https://evil.example.com/demo.exe","test/test"));
 assert(!isAllowedReleaseDownloadUrl("https://github.com/other/repo/releases/download/v2/demo.exe","test/test"));
 const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"starveil-update-"));
 const file=path.join(dir,"fixture.exe");
 const url="https://github.com/test/test/releases/download/v2/demo.exe";
 let opened=0;
 const updater=createUpdateController({channel:"test/test",app:{getPath:()=>dir,quit(){}},dialog:{showSaveDialog:async()=>({filePath:file})},shell:{openPath:async()=>{opened++;return ""},showItemInFolder(){}},getFileMtimeMs:()=>1,stopBootOverlayDaemon(){},fetchImpl:async()=>new Response("test")});
 const config={lastUpdateCheck:{result:{downloadUrl:url,downloadSha256:crypto.createHash("sha256").update("test").digest("hex")}}};
 try {
   assert(!(await updater.downloadUpdate(null,{url:url+"other"},config)).ok);
   assert((await updater.downloadUpdate(null,{url},config)).canRunInstaller);
   fs.writeFileSync(file,"edit");
   assert(!(await updater.runInstaller()).ok);
   assert.equal(opened,0);
   fs.writeFileSync(file,"test");
   await Promise.all([updater.runInstaller(),updater.runInstaller()]);
   assert.equal(opened,1);
   assert(!(await updater.runInstaller()).ok);
   console.log("PASS simulated installer integrity and duplicate launch");
 } finally {if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(dir)}
}
verify().catch(e=>{console.error(e);process.exitCode=1});
