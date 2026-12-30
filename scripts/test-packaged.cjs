const {app,BrowserWindow,ipcMain}=require("electron");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const base=path.resolve(__dirname,"..",require("../package.json").build.directories.output,"win-unpacked/resources/app.asar");
app.setPath("userData",fs.mkdtempSync(path.join(app.getPath("temp"),"starveil-ui-")));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  process.env.STARVEIL_TEST_BACKUP=path.join(base,"electron/theme-library-backup.js");
  await require("./test-performance")();
  const win=new BrowserWindow({show:false,width:1120,height:760,webPreferences:{offscreen:true,sandbox:true,contextIsolation:true,backgroundThrottling:false,preload:path.join(base,"electron/theme-preview-preload.js")}});
  win.webContents.on("paint",()=>{});
  win.webContents.setAudioMuted(true);
  const exec=s=>win.webContents.executeJavaScript(s);
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const themes=fs.readdirSync(path.join(base,"wallpapers")).map((file,i)=>({id:"test"+i,name:file,label:i?"星夜樱花":"机甲机库",category:"cg",accent:"#aaccee",x:50,wallpaper:pathToFileURL(path.join(base,"wallpapers",file)).href}));
  const thumbnail=pathToFileURL(path.join(base,"assets/startup-video.mp4")).href;
  const library=Array.from({length:48},(_,i)=>({key:String(i),name:"Demo"+i,themeId:"test0",thumbnail,downloaded:i>=24}));
  const preload=fs.readFileSync(path.join(base,"electron/theme-preview-preload.js"),"utf8");
  for(const name of new Set([...preload.matchAll(/ipcRenderer\.invoke\("([^"]+)"/g)].map(m=>m[1])))
    ipcMain.handle(name,()=>({"theme-preview:list":{themes,current:"test0",enabled:true,custom:"",startup:""},"theme-preview:library":library,"theme-preview:materials":[]}[name]??null));
  const suiteData=[];
  const {mergeBootOverlayConfig}=require(path.join(base,"electron/boot-overlay-daemon"));
  let cfg=mergeBootOverlayConfig({},{});
  const studioScenes=require(path.join(base,"electron/studio-scenes"));
  const {clipMedia}=require(path.join(base,"electron/clip-media"));
  let settings=studioScenes.options();
  ipcMain.removeHandler("theme-preview:scene");
  ipcMain.handle("theme-preview:scene",(_,v)=>{
    if(v){assert(studioScenes.valid(v));settings=studioScenes.options(v);}
    return {settings,active:studioScenes.resolve(settings,false)};
  });
  ipcMain.removeHandler("theme-preview:clip-analysis");
  ipcMain.handle("theme-preview:clip-analysis",()=>clipMedia({},path.join(app.getPath("userData"),"config.json"),base,{original:"startup-video.mp4"}));
  ipcMain.removeHandler("theme-preview:profiles");
  ipcMain.removeHandler("theme-preview:boot-overlay");
  ipcMain.handle("theme-preview:profiles",(_,action,arg)=>{
    if(action==="save"){suiteData.push({id:"a",name:arg.name,theme:"test",video:"original"});return true}
    if(action==="apply") return "saved";
    return suiteData;
  });
  ipcMain.handle("theme-preview:boot-overlay",(_,action,payload)=>{
    if(action==="set") cfg=mergeBootOverlayConfig(cfg,payload);
    return {config:cfg};
  });
  win.webContents.on("console-message",(_,level,msg)=>{if(level>=3) console.log(msg.slice(0,200))});
  ipcMain.removeHandler("theme-preview:safety");
  const safety={safeMode:true,cleanup:false,next:false};
  ipcMain.handle("theme-preview:safety",(_,key,value)=>{
    if (key) safety[key]=value;
    return safety;
  });
  await win.loadFile(path.join(base,"electron/theme-preview.html"));
  assert.deepEqual(await exec(`(() => {
    const button=document.querySelector('#focus-preview'), controls=document.querySelector('#appearance-controls');
    return [1,2].map(()=>{button.click();return [button.getAttribute('aria-expanded'),controls.hidden]});
  })()`),[["false",true],["true",false]]);
  await wait(650);
  assert(await exec("initialized"));
  const click=id=>exec("document.getElementById("+JSON.stringify(id)+").click()");
  const until=async(test,ms=3000)=>{
    const end=Date.now()+ms;
    while(Date.now()<end){if(await exec(test))return;await wait(50);}
    assert.fail("renderer timeout "+test);
  };
  await exec("field('tune-divider').dispatchEvent(new KeyboardEvent('keydown',{key:'End'}))");
  assert(await exec("Number(localStorage.getItem('studio.tuneFraction'))>0 && field('appearance-controls').offsetWidth<=470"));
  await exec("field('tune-divider').dispatchEvent(new KeyboardEvent('keydown',{key:'Home'}))");
  assert(await exec("!localStorage.getItem('studio.tuneFraction')"));
  await click("studio-scene-toggle");
  await exec("document.querySelector('#scene-choices input[value=auto]').click();field('scene-from').value=field('scene-to').value");
  await click("confirm-scene");
  assert(await exec("field('studio-scene').open && field('scene-hint').textContent.includes('不同')"));
  for(const id of ["code","immersive","night","eco","daily"]){
    if(id!=="code")await click("studio-scene-toggle");
    await exec("document.querySelector('#scene-choices input[value="+id+"]').click()");
    await click("confirm-scene");
    await until("!field('studio-scene').open && document.body.dataset.scene==='"+id+"'");
    assert.equal(settings.mode,id);
  }
  console.log("PASS scene modes, invalid schedule, resizable pane");
  assert(await exec("document.getElementById('launch').disabled && !document.getElementById('safe-banner').hidden"));
  await click("safe-next");
  await click("clean-exit");
  await wait(150);
  assert(safety.cleanup && safety.next);
  console.log("PASS safety controls and safe-mode banner");
  const previews=JSON.parse(fs.readFileSync(path.join(base,"electron/previews/index.json"),"utf8"));
  for (const file of fs.readdirSync(path.join(base,"wallpapers"))) {
    const entry=previews["wallpapers/"+file];
    assert(entry?.width>0 && entry.height>0 && fs.existsSync(path.join(base,"electron/previews",entry.file)),file);
  }
  for (const width of [760,900,1120]) {
    win.setContentSize(width,width===760?600:740);
    await wait(250);
    assert(await exec(`(()=>{
      const bounds=id=>field(id).getBoundingClientRect();
      const preview=bounds("viewport"), panel=bounds("appearance-controls"), apply=bounds("apply");
      const nav=[...document.querySelectorAll(".app-sidebar button")]
        .map(b=>b.getBoundingClientRect()).filter(r=>r.width).sort((a,b)=>a.left-b.left);
      const cleanRow=nav.every((r,i)=>r.left>=0 && r.right<=innerWidth+1 &&
        r.bottom<=preview.top && (!i || nav[i-1].right<=r.left+1));
      return cleanRow && preview.width>300 && panel.width>200 && preview.right<=panel.left &&
        apply.top>=panel.bottom && apply.left>=panel.left-1 && apply.right<=panel.right+1 &&
        apply.bottom<=innerHeight+1 && !field("missing-materials").offsetWidth &&
        document.documentElement.scrollWidth<=innerWidth+1;
    })()`),"preview layout "+width);
    assert(await exec(`(()=>{
      const head=document.querySelector(".quick-strip-head");
      const visible=[...quickRail.children].filter(card=>{
        const r=card.getBoundingClientRect(), rail=quickRail.getBoundingClientRect();
        return r.left>=rail.left-1 && r.right<=rail.right+1;
      });
      return quickRail.children.length===themes.length && visible.length>=4 &&
        head.scrollWidth<=head.clientWidth+1 && !field("quick-pager").hidden &&
        field("quick-next").getBoundingClientRect().bottom<=quickRail.getBoundingClientRect().top+1 &&
        field("quick-range").textContent==="1–"+visible.length+" / "+themes.length;
    })()`),"full built-in strip and unobstructed paging at "+width);
    assert(await exec(`(()=>{
      const bubble=document.querySelector(".range-bubble");
      for(const id of ["shade","zoom"]){
        const range=field(id), previous=range.value;
        try{
          for(const value of [range.min,(+range.max + +range.min)/2,range.max]){
            range.value=value;
            range.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,button:0}));
            const b=bubble.getBoundingClientRect();
            if(!b.width || bubble.textContent!==range.value+"%" || b.left<0 || b.right>innerWidth)return false;
            for(const target of document.querySelectorAll(".range-heading label,.range-heading .range-actions")){
              const r=target.getBoundingClientRect();
              if(r.width && b.left<r.right && b.right>r.left && b.top<r.bottom && b.bottom>r.top)return false;
            }
            range.dispatchEvent(new PointerEvent("pointercancel",{bubbles:true}));
            if(!bubble.hidden)return false;
          }
        }finally{range.value=previous}
      }
      return true;
    })()`),"slider label placement and cleanup at "+width);
    if(width===760){
      assert(await exec("document.body.classList.contains('rail-small')"));
      await click("rail-toggle");
      assert(await exec("document.body.classList.contains('rail-expanded')"));
      await click("rail-close");
      assert(await exec("document.body.classList.contains('rail-small')"));
    }
  }
  win.setContentSize(1120,760);
  await click("preset-toggle");
  assert(await exec("!field('preset-create').hidden && document.activeElement===field('appearance-preset-name')"));
  await click("preset-toggle");
  assert(await exec("field('preset-create').hidden"));
  console.log("PASS responsive layout, compact rail, preset form and preview files");
  assert(await exec(`(async()=>{
    const original=selected.id, first=quickRail.firstElementChild, last=quickRail.lastElementChild;
    const move=async key=>{
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true}));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    };
    first.focus({preventScroll:true});
    await move("End");
    if (selected.id!==original || document.activeElement!==last ||
        last.getBoundingClientRect().right>quickRail.getBoundingClientRect().right+1 ||
        [...quickRail.children].filter(card=>card.tabIndex===0).length!==1) return false;
    await move("Home");
    first.blur();
    return quickRail.scrollLeft<2 && first.tabIndex===0 && selected.id===original;
  })()`),"keyboard browsing never applies or changes the active wallpaper");
  assert(await exec(`(async()=>{
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const settle=async()=>{
      for(let n=0;n<60 && quickRail.style.scrollSnapType==="none";n++)await frame();
      await frame();await frame();
    };
    const first=quickRail.firstElementChild;
    const size=Number(field("quick-range").textContent.split("–")[1].split("/")[0]);
    const selectedId=selected.id;
    field("quick-next").click();
    field("quick-next").click();
    await settle();
    const start=Math.min(size*2,quickRail.children.length-size);
    const r=quickRail.getBoundingClientRect();
    if(quickRail.children[start].getBoundingClientRect().left<r.left-1 ||
       quickRail.children[start+size-1].getBoundingClientRect().right>r.right+1 ||
       quickRail.style.scrollSnapType || selected.id!==selectedId)return false;
    field("quick-prev").click();
    quickRail.dispatchEvent(new WheelEvent("wheel",{bubbles:true}));
    if(quickRail.style.scrollSnapType)return false;
    first.focus({preventScroll:true});
    first.dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}));
    await settle();
    first.blur();
    return quickRail.scrollLeft<2 && field("quick-prev").disabled && !field("quick-next").disabled;
  })()`),"rapid paging, wheel takeover and keyboard return");
  assert(await exec(`(async()=>{
    await wallpaper.decode();
    const src=currentActiveMediaSrc();
    const palette=paletteForMedia(src);
    if(!src || !palette.colors.length || !Number.isFinite(palette.luminance))return false;
    const first=renderAccentSwatches();
    return paletteForMedia(src)===palette && first===palette.colors[0] &&
      field('accent-swatches').firstElementChild.dataset.hex===first.toUpperCase();
  })()`),"reuse built-in palette and keep swatches in sync");
  assert(await exec(`(()=>{
    const active = () => [...field("preview-scene-tabs").querySelectorAll('[aria-pressed="true"]')];
    const chooseScene = name => document.querySelector('[data-preview-scene="'+name+'"]').click();
    if (!viewport.classList.contains("is-shell-hidden") || active()[0]!==field("toggle-shell") ||
        !document.querySelector(".painter").naturalWidth || field("art-name").textContent!==selected.label) return false;
    field("toggle-shell").click();
    if (active()[0]?.dataset.previewScene!=="home")return false;
    field("toggle-shell").click();
    if (!viewport.classList.contains("is-shell-hidden") || active().length!==1) return false;
    chooseScene("code");
    if (viewport.classList.contains("is-shell-hidden") || active()[0]?.dataset.previewScene!=="code") return false;
    field("toggle-shell").click();
    field("toggle-shell").click();
    if (active()[0]?.dataset.previewScene!=="code") return false;
    active()[0].dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true}));
    if (active().length!==1 || active()[0]?.dataset.previewScene!=="chat" ||
        localStorage.getItem("studio.previewScene")!=="chat") return false;
    chooseScene("home");
    return true;
  })()`),"scene selection exits wallpaper mode and remembers the last scene");
  assert(await exec(`(()=>{
    const before=JSON.stringify([readDraft(),currentDraftKey(),recentIds]);
    if (!quickTrial("test1")?.src || quickTrial("saved:missing")!==null) return false;
    const unchanged=before===JSON.stringify([readDraft(),currentDraftKey(),recentIds]);
    const prev=appliedSkin;
    appliedSkin={id:selected.id,custom:""};
    renderWorkbenchStatus({connected:true,injected:true,enabled:true});
    const selectedCard=quickRail.querySelector('[aria-pressed=true]');
    const shown=selectedCard?.dataset.inUse==="true" &&
      getComputedStyle(selectedCard.querySelector(".quick-check")).display==="none" &&
      field("top-theme").dataset.appearance==="applied";
    appliedSkin=prev;
    renderWorkbenchStatus({connected:false,enabled:true});
    return unchanged && shown && field("top-theme").dataset.appearance==="saved" &&
      field("live-sync-codex").disabled && field("live-sync-wrap").title.length>5;
  })()`),"try-on state and applied marker stay separate");
  for (const result of ["saved","applied","partial","failed"]) {
    ipcMain.removeHandler("theme-preview:apply");
    ipcMain.handle("theme-preview:apply",()=>result);
    await click("apply");
    await wait(100);
    assert.equal(await exec("field('apply').dataset.result||''"),["saved","applied"].includes(result)?result:"");
  }
  await exec("previewApplyState='已保存，下次启动生效';updateCardStates()");
  console.log("PASS applied, saved, partial and failed button feedback");
  await click("favorite-preview");
  await wait(150);
  assert(await exec("builtinStars.has(selected.id) && field('favorite-preview').getAttribute('aria-pressed')==='true'"));
  assert(await exec(`(()=>{
    const switchTo=name=>field("quick-groups").querySelector('[data-source="'+name+'"]').click();
    switchTo("favorites");
    const found=quickRail.querySelector("[aria-pressed=true]")?.dataset.quickId===selected.id &&
      localStorage.getItem("studio.quickSource")==="favorites";
    switchTo("featured");
    return found && quickRail.children.length===themes.length;
  })()`),"favorite group is selectable and remembered");
  await click("favorite-preview");
  await wait(150);
  assert(await exec("!builtinStars.has(selected.id)"));
  await exec("field('quick-groups').querySelector('[data-source=favorites]').click()");
  assert(await exec("field('quick-source').value==='favorites'"));
  await click("appearance-more");
  assert(await exec("field('appearance-menu').matches(':popover-open')"));
  await exec("field('appearance-menu').hidePopover()");
  await click("tab-library");
  assert.equal(await exec("grid.children.length"),33);
  assert.equal(await exec("artStyle.value='科幻';filterBuiltinThemes();[...grid.children].filter(c=>!c.hidden).length"),1);
  await click("reset-gallery");
  await exec("grid.children[3].click()");
  await wait(300);
  assert(await exec("selected.id==='test3' && wallpaper.naturalWidth>0 && !!sampledAccent"));
  assert(await exec("field('quick-source').value==='featured' && quickRail.querySelector('[aria-pressed=true]')?.dataset.quickId==='test3'"),
    "a gallery pick outside favorites reveals the selected built-in card");
  await click("studio-immersive");
  assert(await exec("field('studio-backdrop').getAttribute('src')===wallpaper.getAttribute('src')"));
  await exec("field('zoom').value=175;field('zoom').dispatchEvent(new Event('input'))");
  assert(await exec("readDraft().zoom===175 && wallpaper.style.transform.includes('1.75')"));
  assert(await exec(`(()=>{
    const before=JSON.stringify(readDraft());
    setShellPeek(true);
    const raw=getComputedStyle(wallpaper).transform==="none" && getComputedStyle(wallpaper).filter==="none" &&
      getComputedStyle(wallpaper).objectFit==="contain" && getComputedStyle(viewport.querySelector(".veil")).visibility==="hidden";
    setShellPeek(false);
    field("toggle-split").click();
    const divider=viewport.querySelector(".split-handle");
    const split=!divider.hidden && viewport.classList.contains("is-split");
    divider.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));
    const moved=divider.getAttribute("aria-valuenow")==="51";
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    return raw && split && moved && divider.hidden && !viewport.querySelector(".inspection-media") &&
      before===JSON.stringify(readDraft()) && document.querySelectorAll("#scene-content").length===1;
  })()`),"original image preview, split keyboard controls and cleanup");
  assert(await exec(`(()=>{
    const map=field("xy-map"), crop=field("xy-view").getBoundingClientRect();
    const image=map.getBoundingClientRect();
    const sourceRatio=wallpaper.naturalWidth / wallpaper.naturalHeight;
    return map.classList.contains("has-frame") && field("xy-image").width>1 &&
      Math.abs(image.width / image.height - sourceRatio)<.01 &&
      Math.abs(Math.max(crop.width/image.width,crop.height/image.height) - 1/1.75)<.01 &&
      Math.abs(crop.width / crop.height - viewport.clientWidth/viewport.clientHeight)<.02;
  })()`),"navigator shows visible area after zoom");
  assert(await exec(`(()=>{
    const pad=field("xy-pad"),dot=field("xy-dot"),map=field("xy-map");
    const saved=pad.style.cssText;
    try {
      for (const x of [0,1]) for (const y of [0,1]){
        pad.style.setProperty("--dot-x",x*100+"%");
        pad.style.setProperty("--dot-y",y*100+"%");
        const r=dot.getBoundingClientRect(),b=map.getBoundingClientRect();
        if (Math.abs(r.left+r.width/2-b.left-x*b.width)>1 || Math.abs(r.top+r.height/2-b.top-y*b.height)>1 ||
            document.elementFromPoint(r.left+r.width*(x ? .8 : .2),r.top+r.height*(y ? .8 : .2))!==dot) return false;
      }
      return true;
    } finally {pad.style.cssText=saved}
  })()`),"framing handle stays clickable at all four image corners");
  assert(await exec(`(()=>{
    const key=key=>field("xy-dot").dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true}));
    key("Home"); key("ArrowRight");
    if (field("x").value!=="52" || field("xy-dot").getAttribute("aria-valuenow")!=="52")return false;
    key("Home");
    return field("x").value==="50" && field("y").value==="50";
  })()`),"keyboard framing and recenter");
  console.log("PASS preview scene switching, navigator geometry and keyboard controls");
  await exec("choose(themes[2]);choose(themes[3])");await wait(400);
  assert(await exec("readDraft().zoom===175"));
  await click("auto-frame");
  assert(await exec("field('fit').value==='cover' && +field('x').value<=100 && +field('y').value>=0"));
  await click("studio-immersive");
  assert(await exec("!field('studio-backdrop').hasAttribute('src')"));
  assert(await exec("field('quick-source').value='recent';field('quick-source').onchange();field('quick-themes').querySelector('[aria-pressed=true]')?.dataset.quickId==='test3'"));
  assert(await exec("previewKey=libraryEntries[0].key;rememberSkin('saved:'+previewKey);updateCardStates();field('quick-themes').querySelector('[aria-pressed=true]')?.dataset.quickId==='saved:'+previewKey"));
  await exec("previewKey='';updateCardStates()");
  await click("tab-library");
  assert(await exec("grid.children[3].getAttribute('aria-pressed')==='true'"));
  assert(await exec("(()=>{const observer=new MutationObserver(()=>{});observer.observe(grid,{attributes:true,childList:true,subtree:true});updateCardStates();const n=observer.takeRecords().length;observer.disconnect();return n===0})()"));
  console.log("PASS shortcut selection, tab state and no redundant card writes");
  for(const pane of ["mine","downloaded"]) {
    await click("subtab-"+pane);
    await wait(1200);
    console.log(await exec("JSON.stringify({activePage,hidden:document.hidden,initial:initialized,visible:libraryPanels.map(el=>[el.hidden,el.offsetHeight]),box:document.querySelector('#library-list video')?.getBoundingClientRect(),len:libraryEntries.length})"));
    const loaded=await exec("document.querySelectorAll('#library-list video[src],#downloaded-themes video[src]').length");
    console.log(pane,"loaded",loaded,"of 48");
    assert(loaded>0 && loaded<24);
  }
  await click("subtab-suites");
  assert(await exec("field('library-sort').value='manual';moveBefore('0','23');visibleLibrary(false)[0].key==='0'"));
  await click("subtab-mine");
  assert(await exec(`(()=>{
    const first=field("library-list").querySelector("button.theme");
    first.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",altKey:true,bubbles:true}));
    return visibleLibrary(false)[1].key==="0" && document.activeElement.dataset.libraryKey==="0";
  })()`));
  await exec("libraryEntries.filter(e=>!e.downloaded).forEach(e=>e.thumbnail=themes[0].wallpaper);renderLibrary();document.querySelector('.stage-scroll').scrollTop=0");
  await wait(600);
  const images=await exec("document.querySelectorAll('#library-list img.swatch[src]').length");
  assert(images>0 && images<24,"image window "+images);
  await click("subtab-suites");
  assert.equal(await exec("document.querySelectorAll('#library-list img.swatch[src]').length"),0);
  console.log("PASS image visibility and keyboard sorting");
  await exec("field('suite-name').value='test';field('suite-save').click()");
  await wait(350);
  assert.equal(await exec("field('suite-list').querySelector('strong').textContent"),"test");
  await exec("field('suite-list').querySelector('button').click()");
  await wait(600);
  await click("tab-startup");
  await wait(400);
  assert(await exec(`(()=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const video=rect(".boot-overlay-panel"), client=rect(".launch-options");
    const sound=rect(".startup-audio"), audit=rect(".startup-diagnostics-panel");
    const slider=rect("#boot-overlay-volume");
    return video.right<=client.left && sound.top>=client.bottom && audit.top>=sound.bottom &&
      slider.width>100 && slider.left>=sound.left && slider.right<=sound.right+1 &&
      document.querySelector(".stage-scroll").scrollWidth<=innerWidth+1;
  })()`),"startup settings fit in two columns with accessible volume control");
  assert(await exec(`(async()=>{
    const img=new Image();
    img.src="starlight-letter.svg";
    await img.decode();
    return img.naturalWidth>0;
  })()`),"empty library artwork");
  assert(await exec(`[...document.querySelectorAll(".choice-thumb-video")].every(v=>v.poster.endsWith(".webp") && !v.hasAttribute("src"))`));
  assert(await exec(`Promise.all([...document.querySelectorAll(".choice-thumb-video")].map(async v=>{
    const img=new Image();img.src=v.poster;await img.decode();return img.naturalWidth>0 && img.naturalWidth<=480;
  })).then(s=>s.length===2 && s.every(Boolean))`));
  console.log("PASS static startup posters without idle decoders");
  assert.equal(await exec("document.querySelectorAll('.boot-overlay-app-card').length"),4);
  await click("preview-video");
  await wait(700);
  await exec("previewVideo.play()");
  await wait(1300);
  console.log(await exec("field('frame-meter').textContent"));
  assert(await exec("!field('frame-meter').hidden && motion.paused"));
  await until("field('clip-wave').dataset.ready==='true'",5500);
  await click("frame-next");
  const frame=await exec("previewVideo.currentTime");
  await click("frame-back");
  const delta=frame-(await exec("previewVideo.currentTime"));
  assert(delta>.035&&delta<.05 && await exec("previewVideo.paused"),"source-frame steps at 24 fps");
  await exec("field('trim-in').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true}))");
  await exec("field('trim-out').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',shiftKey:true}))");
  assert(await exec("+field('cut-start').value===.1 && +field('cut-end').value<previewVideo.duration && !field('clip-discard').hidden"));
  await click("close-video");await wait(120);
  await click("preview-video");
  await until("!field('cut-seek').disabled && !field('clip-discard').hidden");
  assert(await exec("+field('cut-start').value===.1 && field('video-info').textContent.includes('草稿')"));
  await click("clip-discard");
  assert(await exec("+field('cut-start').value===0 && !field('cut-end').value && field('clip-discard').hidden"));
  assert(await exec(`(()=>{
    const meter=field("frame-meter"), top=previewVideo.getBoundingClientRect().top;
    meter.hidden=true;
    const stable=Math.abs(previewVideo.getBoundingClientRect().top-top)<1;
    meter.hidden=false;
    return stable && getComputedStyle(videoDialog,"::backdrop").backdropFilter==="none" &&
      field("cut-save").getBoundingClientRect().bottom<=innerHeight;
  })()`),"the frame meter does not move playback or blur the workbench");
  assert(await exec(`(()=>{
    const range=field("cut-seek"), bounds=()=>[field("cut-start").value,field("cut-end").value].join("-");
    const before=bounds();
    if (range.disabled || +range.max!==previewVideo.duration) return false;
    range.value="2.25";
    range.dispatchEvent(new Event("input",{bubbles:true}));
    return previewVideo.paused && Math.abs(previewVideo.currentTime-2.25)<0.01 && before===bounds();
  })()`),"scrubbing pauses on the source frame without editing the clip range");
  await wait(150);
  await click("cut-mark-in");
  assert(await exec("Math.abs(+field('cut-start').value-2.25)<0.01 && field('cut-time').textContent==='2.25 秒'"));
  const seekRect=await exec(`(()=>{
    const r=field("cut-seek").getBoundingClientRect();
    return {x:r.x,y:Math.round(r.y+r.height/2),width:r.width};
  })()`);
  for (const [type,position] of [["mouseDown",0.3],["mouseMove",0.45],["mouseUp",0.7]]) {
    win.webContents.sendInputEvent({type,button:"left",clickCount:1,
      x:Math.round(seekRect.x+seekRect.width*position),y:seekRect.y,
      modifiers:type==="mouseUp"?[]:["leftButtonDown"]});
    await wait(65);
  }
  assert(await exec("Math.abs(previewVideo.currentTime/previewVideo.duration-0.7)<0.01 && +field('cut-start').value===2.25"),
    "dragging from the track commits the release position and preserves marks");
  await exec("field('cut-start').value=1;field('cut-end').value=3;field('cut-speed').value='125';field('cut-play').click()");
  await wait(2100);
  assert(await exec("previewVideo.paused && previewVideo.currentTime>=3 && previewVideo.currentTime<3.4"));
  await click("cut-save");await wait(250);
  assert.equal(cfg.clipStart,1000);assert.equal(cfg.clipEnd,3000);assert.equal(cfg.speed,125);
  assert(await exec("field('clip-discard').hidden && JSON.parse(localStorage.getItem('studio.clipDrafts.v1')).length===0"));
  await click("close-video");
  await wait(150);
  assert(await exec("field('frame-meter').hidden && !previewVideo.hasAttribute('src') && field('cut-seek').disabled && +field('cut-seek').value===0"));
  console.log("PASS suite page, app controls, trim preview and save");
  assert.equal(await exec("document.querySelectorAll('#library-list video[src],#downloaded-themes video[src]').length"),0);
  console.log("PASS packaged renderer with fixture IPC");
  for(const file of ["startup-video.mp4","startup-video-alternate.mp4"]){
    const result=await exec("new Promise(resolve=>{const v=document.createElement('video');v.muted=true;v.src="+JSON.stringify(pathToFileURL(path.join(base,"assets",file)).href)+";document.body.append(v);v.onended=()=>resolve([v.videoWidth,v.videoHeight,v.currentTime]);v.play().catch(()=>resolve([]));setTimeout(()=>resolve([]),23000)})");
    console.log(file,result);
    assert(result[0]===1920&&result[1]===1080&&result[2]>5);
  }
  const gallery=new BrowserWindow({show:false,webPreferences:{preload:path.join(base,"electron/community-gallery-preload.js"),sandbox:true,contextIsolation:true,backgroundThrottling:false}});
  ipcMain.removeHandler("theme-preview:community-list");
  ipcMain.removeHandler("theme-preview:community-download");
  ipcMain.handle("theme-preview:community-list",()=>({items:[{id:"ver_12345678",name:"demo",local:themes[0].wallpaper}],more:false,next:1}));
  await click("tab-library");
  await click("subtab-community");
  await wait(700);
  assert(await exec("field('community-frame').contentDocument.querySelectorAll('.gallery-card:not(.gallery-card--skeleton)').length===1"));
  assert(await exec(`(()=>{
    const frame=field("community-frame").getBoundingClientRect(),stage=document.querySelector(".stage-scroll");
    return frame.height>=240 && frame.bottom<=innerHeight+1 && stage.scrollHeight<=stage.clientHeight+1;
  })()`),"only the gallery content should scroll inside the library");
  await click("subtab-builtin");
  assert(await exec("field('community-pane').hidden"));
  let count=0;
  ipcMain.handle("theme-preview:community-download",()=>{count++;return true});
  await gallery.loadFile(path.join(base,"electron/community-gallery.html"));await wait(400);
  const check=s=>gallery.webContents.executeJavaScript(s);
  assert(await check("pageCache.size===1"));
  assert(await check("loadPage(true).then(()=>galleryItems.length===1 && pageCache.size===1)"));
  await check("refresh.click()");
  await wait(350);
  assert(await check("pageCache.size===1 && galleryItems.length===1"));
  console.log("PASS gallery cache and refresh");
  await check("queueButton('pause').click();queueButton('select').click();queueButton('add').click()");
  assert.equal(count,0);assert(await check("downloads.jobs.size===1"));
  await check("queueButton('pause').click()");await wait(300);assert.equal(count,1);
  assert(await check("galleryItems[0].isSaved()"));
  console.log("PASS community queue IPC fixture");
  const panel=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false,preload:path.join(base,"electron/quick-picker-preload.js")}});
  let picked;
  ipcMain.handle("studio:picker",(_,action,key)=>{
    if(action==="list")return [{id:"one",label:"test",saved:true},{id:"two",label:"test2"}];
    picked=[action,key];return "failed";
  });
  await panel.loadFile(path.join(base,"electron/quick-picker.html"));await wait(400);
  const pick=s=>panel.webContents.executeJavaScript(s);
  assert.equal(await pick("document.querySelector('#fav').click();document.querySelectorAll('main button').length"),1);
  await pick("document.querySelector('main button').click()");await wait(120);
  assert.deepEqual(picked,["saved","one"]);
  const skin=require(path.join(base,"skin/codex-moss-inject.js"));
  // The picker intentionally disallows inline rules. A present style node
  // must not be reported as a successful skin in this case.
  const refused=await pick(skin.buildInjectionScript(":root{--test-only:1}"));
  assert.equal(refused.styleReady,false);
  await pick(skin.buildCleanupScript());
  assert.equal(await pick("document.getElementById('moss-codex-skin-style')"),null);
  const fixture=path.join(app.getPath("userData"),"skin-fixture.html");
  fs.writeFileSync(fixture,"<!doctype html><meta charset=utf-8><title>Test</title><body></body>");
  await panel.loadFile(fixture);
  for(let n=0;n<2;n++) {
    const result=await pick(skin.buildInjectionScript(":root{--test-only:1}",{focusDim:true}));
    assert(result.styleReady);
  }
  assert(await pick("typeof window.__starveilStopDim==='function'"));
  assert(await pick(skin.skinStyleReady));
  await pick("document.getElementById('moss-codex-skin-style').sheet.disabled=true");
  assert.equal(await pick(skin.skinStyleReady),false);
  await pick(skin.buildCleanupScript());
  assert(await pick("!window.__starveilStopDim && !window.__MOSS_SKIN_CLEANUP__ && !document.documentElement.hasAttribute('data-moss-skin')"));
  assert.equal((await pick(skin.buildInjectionScript(""))).styleReady,false);
  await pick(skin.buildCleanupScript());
  assert.equal(await pick(skin.skinStyleReady),false);
  console.log("PASS picker and focus cleanup in isolated fixture");
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
