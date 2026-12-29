const a=require('miniprogram-automator');const sl=ms=>new Promise(r=>setTimeout(r,ms))
let pass=0,fail=0;const check=(n,ok,d)=>{ok?pass++:fail++;console.log((ok?'  PASS  ':'  FAIL  ')+n+(ok?'':'  >> '+String(JSON.stringify(d)).slice(0,400)))}
a.connect({wsEndpoint:'ws://127.0.0.1:9420'}).then(async mp=>{
const ev=(f,...x)=>mp.evaluate(f,...x)
const pd=()=>ev(function(){const p=getCurrentPages();return p[p.length-1].data})
const call=(m,arg)=>ev(function(m,a){const p=getCurrentPages();p[p.length-1][m](a);return true},m,arg===undefined?{}:arg)
const wait=async(fn,ms)=>{const t=Date.now();let d;while(Date.now()-t<ms){d=await pd();if(fn(d))return d;await sl(500)}return d}
await mp.reLaunch('/pages/home/home');await sl(800)
const chk=await ev(function(){return new Promise(r=>wx.cloud.callFunction({name:'transcribe',data:{action:'check'},success:x=>r(x.result),fail:e=>r(e.errMsg)}))})
console.log('  云函数自检:',JSON.stringify({configured:chk.configured,hasAiKey:chk.hasAiKey}))
const id=await ev(function(){const fs=wx.getFileSystemManager();const f=fs.readdirSync(wx.env.USER_DATA_PATH).filter(x=>/^fr_imp\d+\.mp4$/.test(x));const l=wx.getStorageSync('fr_lessons');l[0].src=wx.env.USER_DATA_PATH+'/'+f[0];wx.setStorageSync('fr_lessons',l);
  // 去掉 3 句译文，测一键翻译
  const k='fr_lines_'+l[0].id;const L=wx.getStorageSync(k);[5,6,7].forEach(i=>L[i].zh='');wx.setStorageSync(k,L);return l[0].id})
await mp.navigateTo('/pages/player/player?id='+id);await sl(2500)
let d=await pd();check('准备：3 句没有译文',[5,6,7].every(i=>!d.lines[i].zh))
await call('openEdit');d=await pd();check('编辑页显示翻译按钮',d.ed.noZh===true)
await mp.mockWxMethod('showModal',function(o){getApp().__modal=o.content;return {confirm:true}})
await call('trAll');d=await wait(x=>!x.trBusy,90000)
const modal=await ev(function(){return getApp().__modal||''});await mp.restoreWxMethod('showModal');console.log('  提示:',modal)
console.log('  译文:',[5,6,7].map(i=>d.lines[i].en+' → '+d.lines[i].zh).join(' | '))
if(chk.hasAiKey){check('一键翻译：3 句都有中文了',[5,6,7].every(i=>/[\u4e00-\u9fa5]/.test(d.lines[i].zh)))
const saved=await ev(function(id){return wx.getStorageSync('fr_lines_'+id)[6].zh},id);check('译文存进本地',/[\u4e00-\u9fa5]/.test(saved))
check('翻译完按钮消失',d.ed.noZh===false)}
else check('额度用完又没 AI_KEY：弹出说明，不卡住',/额度|AI_KEY/.test(modal)&&!d.trBusy,modal)
await call('closeSub')
await call('setCur',3);await call('openExp');d=await pd();check('讲解面板打开，没对话时有「AI 讲解这句话」',d.sheet==='exp'&&d.exp.log.length===0)
await call('expStart');d=await pd();check('点了显示「AI 正在想」',d.exp.busy===true)
d=await wait(x=>!x.exp.busy,70000)
console.log('  讲解结果:',d.exp.err||((d.exp.log[1]||{}).html||'').slice(0,300))
if(chk.hasAiKey){check('AI 讲解回来了',d.exp.log.length===2&&!d.exp.err,d.exp)}
else check('没配 AI_KEY 时：给出明白的提示，不卡住',/AI_KEY/.test(d.exp.err)&&!d.exp.busy,d.exp)
await mp.screenshot({path:require('path').join(require('os').tmpdir(),'fr-ai.png')})
if(chk.hasAiKey){await call('expInput',{detail:{value:'tracking 在这里什么意思？'}});await call('expAsk');d=await wait(x=>!x.exp.busy,70000)
console.log('  追问回答:',((d.exp.log[3]||{}).html||d.exp.err).slice(0,200))
check('追问也有回答（4 条对话）',d.exp.log.length===4&&!d.exp.err,d.exp)
await mp.screenshot({path:require('path').join(require('os').tmpdir(),'跟读-AI讲解截图.png')})}
await call('closeSheet')
await call('openWord','want');await sl(300);await call('wordAi');d=await wait(x=>x.word&&!x.word.aiBusy,70000)
console.log('  AI 释义:',(d.word.ai||'').slice(0,200))
check('AI 释义有回应（结果或提示）',!!d.word.ai)
console.log(`\n${pass} 通过, ${fail} 失败`);mp.disconnect()})
