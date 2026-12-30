"use strict";
const {app}=require("electron"), fs=require("fs"),path=require("path"),assert=require("assert/strict");
const data=fs.mkdtempSync(path.join(app.getPath("temp"),"starveil-safe-"));
app.setPath("userData",data);
app.setPath("appData",data);
app.getLoginItemSettings=()=>({openAtLogin:false});
app.setLoginItemSettings=()=>{throw Error("No registry changes in tests");};
process.env.PORTABLE_EXECUTABLE_FILE=path.join(data,"星幕皮肤工作台-1.1.0-win-x64.exe");
fs.writeFileSync(process.env.PORTABLE_EXECUTABLE_FILE,"test");
// Electron launched with a test script otherwise uses the dev config path inside the read-only ASAR.
Object.defineProperty(app,"isPackaged",{value:true});
process.argv.push("--safe-mode","--launch");
setTimeout(()=>app.exit(2),18000);
app.on("browser-window-created",(_,win)=>{
  win.hide();
  win.on("show",()=>win.hide());
  win.webContents.once("did-finish-load",async()=>{
    try {
      const run=async s=>{
        try{return await win.webContents.executeJavaScript(s);}
        catch(err){throw new Error("Renderer check failed at "+s.slice(0,80),{cause:err});}
      };
      const state=await run("window.themePreview.safety()");
      assert(state.safeMode);
      assert.equal((await run("window.themePreview.launchPreferences('autoStartTray',true)")).autoStartTray,true);
      const shortcut=path.join(data,"Microsoft","Windows","Start Menu","Programs","Startup","星幕皮肤工作台.lnk");
      const login=require("electron").shell.readShortcutLink(shortcut);
      assert.equal(login.args,"--tray");
      assert.equal(login.target,process.env.PORTABLE_EXECUTABLE_FILE);
      assert.equal((await run("window.themePreview.launchPreferences('autoStartTray',false)")).autoStartTray,false);
      assert(!fs.existsSync(shortcut));
      console.log("PASS isolated login shortcut");
      const report=await run("window.themePreview.maintenance('health')");
      assert(report.safeMode && Array.isArray(report.playback));
      await run("document.getElementById('health-refresh').click()");
      for(let i=0;i<60;i++){
        if(await run("!!document.querySelector('#health-grid dd')"))break;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      assert.equal(await run("document.querySelectorAll('#health-grid dd').length"),14);
      assert.equal(await run("document.querySelector('#health-grid dd').textContent"),"安全模式");
      assert.deepEqual(report.resources,[true,true]);
      assert.equal(typeof report.pressure,"boolean");
      assert.equal((await run("window.themePreview.performanceMode('auto')")).mode,"auto");
      await run("window.themePreview.bootOverlay('set',{smartFinish:true})");
      assert.equal((await run("window.themePreview.bootOverlay('get')")).config.smartFinish,true);
      const out=path.join(data,"health.json");
      require("electron").dialog.showSaveDialog=async()=>({filePath:out,canceled:false});
      assert(await run("window.themePreview.maintenance('export-health')"));
      const json=fs.readFileSync(out,"utf8");
      assert(JSON.parse(json).safeMode && !json.includes("Users"));
      console.log("PASS health display and isolated JSON export");
      const sample=path.join(data,"warm.png");
      const png=await run("(()=>{const c=document.createElement('canvas');c.width=c.height=48;const ctx=c.getContext('2d');ctx.fillStyle='#ee4422';ctx.fillRect(0,0,48,48);return c.toDataURL().split(',')[1]})()");
      fs.writeFileSync(sample,Buffer.from(png,"base64"));
      require("electron").dialog.showOpenDialog=async()=>({filePaths:[sample,sample,out],canceled:false});
      const summary=await run("window.themePreview.library('batch-images')");
      console.log(summary);
      assert.deepEqual([summary.added,summary.duplicates,summary.failed,summary.details.length],[1,1,1,2]);
      await run("refreshLibrary()");
      assert(await run("toneOf(libraryEntries[0].accent)==='warm'"));
      const thumb=await run("window.themePreview.library('card-thumb',libraryEntries[0].key)");
      assert(thumb && thumb.endsWith(".jpg"));
      assert.equal(thumb,await run("window.themePreview.library('card-thumb',libraryEntries[0].key)"));
      assert.notEqual(thumb,await run("libraryEntries[0].thumbnail"));
      assert(await run("field('tone-filter').value='cool';visibleLibrary(false).length===0"));
      console.log("PASS batch, duplicate, unsupported file, color and filter");
      assert(await run("librarySelection.add(libraryEntries[0].key);renderLibrary();librarySelection.size===0"));
      assert(await run("field('tone-filter').value='';window.themePreview.library('favorite-many',{keys:[libraryEntries[0].key],favorite:true})"));
      await run("refreshLibrary()");
      assert(await run("field('quick-source').value='favorites';renderQuick();field('quick-themes').textContent.includes('warm')"));
      assert(await run("choose(themes[1]);field('quick-source').value='recent';renderQuick();field('quick-themes').firstElementChild.dataset.quickId===themes[1].id"));
      console.log("PASS recent and favorite shortcuts");
      assert(await run("window.themePreview.library('group',{keys:[libraryEntries[0].key],group:'夜景'})"));
      assert(await run("window.themePreview.library('delete',{keys:[libraryEntries[0].key],confirmed:true})"));
      const bin=await run("window.themePreview.library('trash-list')");
      assert.equal(bin.length,1);
      assert(await run("window.themePreview.library('restore-trash',{batch:"+JSON.stringify(bin[0].batch)+"})"));
      await run("refreshLibrary()");
      assert(await run("libraryEntries[0].favorite && libraryEntries[0].group==='夜景' && !libraryEntries[0].missing"));
      assert.equal((await run("window.themePreview.library('trash-list')")).length,0);
      console.log("PASS group, bin, restore with media and favorite");
      assert(await run("window.themePreview.setBuiltinStartup('original')"));
      await run("window.themePreview.bootOverlay('set',{volume:37,clipStart:450,speed:125})");
      assert(await run("window.themePreview.setBuiltinStartup('alternate')"));
      await run("window.themePreview.bootOverlay('set',{volume:72,clipStart:900,speed:75})");
      for(const [id,volume,start,speed] of [["original",37,450,125],["alternate",72,900,75]]){
        assert(await run("window.themePreview.setBuiltinStartup("+JSON.stringify(id)+")"));
        const {config}=await run("window.themePreview.bootOverlay('get')");
        assert.deepEqual([config.volume,config.clipStart,config.speed],[volume,start,speed]);
      }
      assert.equal(await run("window.themePreview.setBuiltinStartup('../invalid')"),false);
      assert.equal((await run("window.themePreview.launchPreferences('focusDim',true)")).focusDim,true);
      assert.equal((await run("window.themePreview.launchPreferences('globalShortcutsEnabled',true)")).globalShortcutStatus.enabled,false);
      assert.equal((await run("window.themePreview.launchPreferences('focusStrength',52)")).focusStrength,52);
      assert.equal((await run("window.themePreview.launchPreferences('focusSeconds',25)")).focusSeconds,25);
      assert.equal((await run("window.themePreview.bootOverlay('set',{cooldownSec:300})")).config.cooldownSec,300);
      const keys={toggleSkin:"CommandOrControl+Alt+G",randomTheme:"CommandOrControl+Shift+N",picker:"Alt+Shift+J"};
      assert.deepEqual((await run("window.themePreview.launchPreferences('shortcutKeys',"+JSON.stringify(keys)+")")).shortcutKeys,keys);
      assert.equal(await run("window.themePreview.launchPreferences('shortcutKeys',"+JSON.stringify({...keys,picker:keys.toggleSkin})+")"),null);
      await run("window.themePreview.apply({...readDraft(),custom:false,zoom:165})");
      assert.equal(await run("window.themePreview.list().then(data=>data.builtinLooks[selected.id].zoom)"),165);
      console.log("PASS independent clip settings and safe shortcut guard");
      assert.equal((await run("window.themePreview.performanceMode('eco')")).mode,"eco");
      assert.equal(fs.readFileSync(path.join(data,"performance.txt"),"utf8"),"eco");
      await run("window.themePreview.safety('cleanup',true)");
      assert(JSON.parse(fs.readFileSync(path.join(data,"startup-safety.json"),"utf8")).cleanup);
      assert(await run("document.getElementById('launch').disabled"));
      console.log("PASS packaged main safe-mode and real preference IPC");
      app.exit(0);
    } catch(err) {console.error(err);app.exit(1);}
  });
});
require(path.resolve(__dirname,"..",require("../package.json").build.directories.output,"win-unpacked/resources/app.asar/electron/main.js"));
