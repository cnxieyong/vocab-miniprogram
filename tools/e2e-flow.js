const a=require('miniprogram-automator');const sl=ms=>new Promise(r=>setTimeout(r,ms))
let pass=0,fail=0;const check=(n,ok,d)=>{ok?pass++:fail++;console.log((ok?'  PASS  ':'  FAIL  ')+n+(ok?'':'  >> '+String(JSON.stringify(d)).slice(0,300)))}
a.connect({wsEndpoint:'ws://127.0.0.1:9420'}).then(async mp=>{
const ev=(f,...x)=>mp.evaluate(f,...x)
const pd=()=>ev(function(){const p=getCurrentPages();return p[p.length-1].data})
const call=(m,arg)=>ev(function(m,a){const p=getCurrentPages();p[p.length-1][m](a);return true},m,arg===undefined?{}:arg)
const wait=async(fn,ms)=>{const t=Date.now();let d;while(Date.now()-t<ms){d=await pd();if(fn(d))return d;await sl(250)}return d}
await mp.reLaunch('/pages/home/home');await sl(800)
const id=await ev(function(){const fs=wx.getFileSystemManager();const f=fs.readdirSync(wx.env.USER_DATA_PATH).filter(x=>/^fr_imp\d+\.mp4$/.test(x));const l=wx.getStorageSync('fr_lessons');l[0].src=wx.env.USER_DATA_PATH+'/'+f[0];wx.setStorageSync('fr_lessons',l);const s=wx.getStorageSync('fr_set')||{};Object.assign(s,{loopOne:false,loopAll:false,delay:false,skip:true});wx.setStorageSync('fr_set',s);return l[0].id})
await mp.navigateTo('/pages/player/player?id='+id);await sl(2500)
await ev(function(){const p=getCurrentPages();const g=p[p.length-1];const c=g.ctx;getApp().__seek=[];getApp().__pause=0;const os=c.seek.bind(c),op=c.pause.bind(c);c.seek=function(t){getApp().__seek.push(+t.toFixed(2));return os(t)};c.pause=function(){getApp().__pause++;return op()};return true})
await call('go',1)
const t0=Date.now();let d=await wait(x=>x.cur>=9,45000)
const st=await ev(function(){return {seek:getApp().__seek,pause:getApp().__pause}})
console.log('  从第 2 句放到第 10 句用了',Math.round((Date.now()-t0)/1000),'秒；跳转',JSON.stringify(st.seek),'暂停',st.pause,'次')
check('一路往下放到第 10 句',d.cur>=9&&d.playing,d.cur)
check('中间不再跳转（只在开头跳 1 次）',st.seek.length===1,st.seek)
check('中间不暂停',st.pause===0,st.pause)
await call('toggle');d=await pd();check('点暂停能停',!d.playing)
await sl(1500);d=await pd();check('暂停后不会自己往下走',!d.playing)
// 单句循环：仍然要跳回句首
await ev(function(){getApp().__seek=[];const p=getCurrentPages();const g=p[p.length-1];g.saveSet(Object.assign({},g.data.set,{loopOne:true,rep:2}));return true})
await call('go',4);const tl=[];for(let k=0;k<4;k++){await sl(1000);tl.push(await ev(function(){const p=getCurrentPages();return [p[p.length-1].data.cur,p[p.length-1].vt&&+p[p.length-1].vt.toFixed(1)]}))};console.log('  循环开头:',JSON.stringify(tl));d=await wait(x=>x.cur===5,25000)
const s2=await ev(function(){return getApp().__seek})
check('单句循环：第 5 句放 2 遍再往下',d.cur===5&&s2.length>=2,s2)
await call('stopAll');await ev(function(){const p=getCurrentPages();const g=p[p.length-1];g.saveSet(Object.assign({},g.data.set,{loopOne:false}));return true})
// 停在句尾不多放（只放一句）
await ev(function(){const p=getCurrentPages();const g=p[p.length-1];g.playOnly(6);return true});await sl(200)
d=await wait(x=>!x.playing,10000);const vt=await ev(function(){const p=getCurrentPages();return p[p.length-1].vt})
const t1=d.lines?null:null
const L=await ev(function(){const p=getCurrentPages();const l=p[p.length-1].L[6];return l})
console.log('  只放第 7 句：停在',vt,'句尾',L.t1)
check('只放一句：停在句尾附近（±0.4 秒）',Math.abs(vt-L.t1)<0.4,{vt,t1:L.t1})
console.log(`\n${pass} 通过, ${fail} 失败`);mp.disconnect()})
