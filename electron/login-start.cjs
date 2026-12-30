"use strict";
const path=require("path");
const fs=require("fs");
module.exports=function loginStart(shell,folder,exe){
  const link=path.join(folder,"星幕皮肤工作台.lnk");
  function read(){
    const stat=fs.lstatSync(link,{throwIfNoEntry:false});
    if(!stat)return false;
    if(!stat.isFile())throw Error("启动项不是普通快捷方式");
    const info=shell.readShortcutLink(link);
    if(!/^星幕皮肤工作台(?:-\d+\.\d+\.\d+-win-(?:x64|arm64))?\.exe$/i.test(path.basename(info.target)) ||
        info.args.trim()!=="--tray")throw Error("存在同名的其他启动项");
    return true;
  }
  function set(enabled){
    const exists=read();
    if(enabled){
      if(!fs.statSync(exe).isFile())throw Error("无法定位星幕程序");
      fs.mkdirSync(folder,{recursive:true});
      if(!shell.writeShortcutLink(link,exists?"replace":"create",{target:exe,cwd:path.dirname(exe),args:"--tray"}))
        throw Error("无法写入启动项");
    }else if(exists)fs.unlinkSync(link);
    if(read()!==enabled)throw Error("启动项校验失败");
  }
  return {read,set};
};
